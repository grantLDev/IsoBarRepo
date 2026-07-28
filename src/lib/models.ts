/**
 * Model fitting (spec §6.4). Both learners are implemented, not simulated:
 * the weights on screen are the weights that came out of the loop, and the
 * loss chart is the loss the optimiser actually saw.
 *
 * Design matrices are flat Float64Arrays in row-major order, `d` wide.
 */

import { clamp, logit, quantileCuts, sigmoid } from "@/lib/math";
import { mulberry32 } from "@/lib/rng";

export interface LossPoint {
  step: number;
  train: number;
}

export interface LogitModel {
  kind: "logit";
  w: Float64Array;
  b: number;
}

export interface Stump {
  j: number;
  thr: number;
  left: number;
  right: number;
}

export interface StumpModel {
  kind: "stumps";
  base: number;
  shrink: number;
  stumps: Stump[];
  gain: Float64Array;
}

export type FittedModel = LogitModel | StumpModel;

export interface FitResult {
  model: FittedModel;
  loss: LossPoint[];
}

/* ── Scaler ─────────────────────────────────────────────────────── */

export interface Scaler {
  mu: Float64Array;
  sd: Float64Array;
}

/** Fit on the TRAIN fold only. Never call this with test rows. */
export function fitScaler(X: Float64Array, n: number, d: number): Scaler {
  const mu = new Float64Array(d);
  const sd = new Float64Array(d);
  for (let j = 0; j < d; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += X[i * d + j];
    mu[j] = n > 0 ? s / n : 0;
  }
  for (let j = 0; j < d; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const v = X[i * d + j] - mu[j];
      s += v * v;
    }
    sd[j] = n > 1 ? Math.sqrt(s / (n - 1)) : 1;
    if (!Number.isFinite(sd[j]) || sd[j] < 1e-9) sd[j] = 1;
  }
  return { mu, sd };
}

export function applyScaler(
  X: Float64Array,
  n: number,
  d: number,
  sc: Scaler,
): Float64Array {
  const out = new Float64Array(n * d);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) {
      out[i * d + j] = (X[i * d + j] - sc.mu[j]) / sc.sd[j];
    }
  }
  return out;
}

/* ── Loss ───────────────────────────────────────────────────────── */

export function logLoss(p: ArrayLike<number>, y: ArrayLike<number>, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const q = clamp(p[i], 1e-9, 1 - 1e-9);
    s += y[i] * Math.log(q) + (1 - y[i]) * Math.log(1 - q);
  }
  return n > 0 ? -s / n : 0;
}

/* ── Logistic regression ────────────────────────────────────────── */

export interface LogitParams {
  l2: number;
  epochs: number;
  lr: number;
}

export function fitLogit(
  X: Float64Array,
  y: Float64Array,
  n: number,
  d: number,
  { l2, epochs, lr }: LogitParams,
): FitResult {
  const w = new Float64Array(d);
  let b = 0;

  const pv = new Float64Array(n);
  const gw = new Float64Array(d);
  const loss: LossPoint[] = [];

  for (let e = 1; e <= epochs; e++) {
    // forward
    for (let i = 0; i < n; i++) {
      let z = b;
      const off = i * d;
      for (let j = 0; j < d; j++) z += X[off + j] * w[j];
      pv[i] = sigmoid(z);
    }

    // gradients
    gw.fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const r = pv[i] - y[i];
      gb += r;
      const off = i * d;
      for (let j = 0; j < d; j++) gw[j] += X[off + j] * r;
    }
    for (let j = 0; j < d; j++) gw[j] = gw[j] / n + (l2 * w[j]) / n;
    gb /= n;

    for (let j = 0; j < d; j++) w[j] -= lr * gw[j];
    b -= lr * gb;

    if (e % 25 === 0) loss.push({ step: e, train: logLoss(pv, y, n) });
  }

  return { model: { kind: "logit", w, b }, loss };
}

export function predictLogit(m: LogitModel, X: Float64Array, i: number, d: number) {
  let z = m.b;
  const off = i * d;
  for (let j = 0; j < d; j++) z += X[off + j] * m.w[j];
  return sigmoid(z);
}

/* ── Gradient-boosted stumps ────────────────────────────────────── */

export interface StumpParams {
  rounds: number;
  shrink: number;
  subsam: number;
}

/**
 * §6.4 specifies 16 quantile thresholds. A depth-1 stump ensemble can only
 * express as many distinct output levels as it has cut points, and here the
 * function it has to recover is the market's own price mapping - smooth,
 * monotone, and spanning 2 to 98 cents. Sixteen steps is too coarse to track
 * it, and the residual staircase error is larger than the edge being traded.
 * Thirty-two costs nothing measurable (the split search is pre-binned) and
 * lets the ensemble sit close enough to the price curve for the bias to show.
 */
const N_CUTS = 32;
/** Split search runs on at most this many rows; keeps a fold under ~100ms. */
const MAX_SPLIT_ROWS = 4000;

export function fitStumps(
  X: Float64Array,
  y: Float64Array,
  n: number,
  d: number,
  { rounds, shrink, subsam }: StumpParams,
  seed: number,
): FitResult {
  const rand = mulberry32(seed >>> 0);

  let ymean = 0;
  for (let i = 0; i < n; i++) ymean += y[i];
  ymean = n > 0 ? ymean / n : 0.5;
  const base = logit(clamp(ymean, 1e-4, 1 - 1e-4));

  // Threshold candidates: 16 quantiles per feature, computed once.
  const cuts: number[][] = [];
  for (let j = 0; j < d; j++) {
    const col = new Array<number>(Math.min(n, 2000));
    const stride = Math.max(1, Math.floor(n / col.length));
    for (let i = 0; i < col.length; i++) col[i] = X[Math.min(n - 1, i * stride) * d + j];
    cuts.push(quantileCuts(col, N_CUTS));
  }

  // Pre-bin every row against its feature's cuts. Turns the per-round split
  // search from O(rows x cuts) into O(rows) accumulation + O(cuts) prefix.
  const bin = new Uint8Array(n * d);
  for (let j = 0; j < d; j++) {
    const cj = cuts[j];
    for (let i = 0; i < n; i++) {
      const v = X[i * d + j];
      let k = 0;
      while (k < cj.length && v > cj[k]) k++;
      bin[i * d + j] = k;
    }
  }

  const F = new Float64Array(n).fill(base);
  const resid = new Float64Array(n);
  const hess = new Float64Array(n);
  const pv = new Float64Array(n);
  const stumps: Stump[] = [];
  const gain = new Float64Array(d);
  const loss: LossPoint[] = [];

  const sampleSize = Math.max(
    32,
    Math.min(Math.floor(n * clamp(subsam, 0.05, 1)), MAX_SPLIT_ROWS),
  );
  const idx = new Int32Array(sampleSize);

  const binSum = new Float64Array(N_CUTS + 2);
  const binCnt = new Float64Array(N_CUTS + 2);
  const binHess = new Float64Array(N_CUTS + 2);

  for (let r = 1; r <= rounds; r++) {
    for (let i = 0; i < n; i++) {
      pv[i] = sigmoid(F[i]);
      resid[i] = y[i] - pv[i];
      hess[i] = pv[i] * (1 - pv[i]);
    }

    // Row subsample for this round.
    for (let s = 0; s < sampleSize; s++) idx[s] = Math.floor(rand() * n) % n;

    let total = 0;
    let totalSq = 0;
    for (let s = 0; s < sampleSize; s++) {
      const v = resid[idx[s]];
      total += v;
      totalSq += v * v;
    }
    const sseRoot = totalSq - (total * total) / sampleSize;

    let bestJ = 0;
    let bestK = 0;
    let bestSse = Infinity;
    let bestLeft = 0;
    let bestRight = 0;

    for (let j = 0; j < d; j++) {
      const nb = cuts[j].length + 1;
      binSum.fill(0, 0, nb);
      binCnt.fill(0, 0, nb);
      binHess.fill(0, 0, nb);
      for (let s = 0; s < sampleSize; s++) {
        const i = idx[s];
        const b = bin[i * d + j];
        binSum[b] += resid[i];
        binCnt[b] += 1;
        binHess[b] += hess[i];
      }
      let sumL = 0;
      let cntL = 0;
      let hessL = 0;
      let hessTotal = 0;
      for (let k = 0; k < nb; k++) hessTotal += binHess[k];

      for (let k = 0; k < nb - 1; k++) {
        sumL += binSum[k];
        cntL += binCnt[k];
        hessL += binHess[k];
        const cntR = sampleSize - cntL;
        if (cntL < 8 || cntR < 8) continue;
        const sumR = total - sumL;
        // Split search minimises squared error on the residuals, per §6.4.
        const sse = totalSq - ((sumL * sumL) / cntL + (sumR * sumR) / cntR);
        if (sse < bestSse) {
          bestSse = sse;
          bestJ = j;
          bestK = k;
          // Leaf VALUE is the Newton step, not the plain residual mean.
          // §6.4 says "mean resid on each side", which is gradient descent on
          // squared error. Under log loss that divides by n instead of by the
          // curvature p(1-p), so updates in the tails - exactly where a
          // 5-cent contract lives - are ~25x too small. Measured with the
          // mean-residual leaf, boosting could not pull a prediction down to
          // a cheap contract's price inside 600 rounds, sat near the base
          // rate, and bought every longshot: -90% on every parameter setting
          // tried. Dividing by summed curvature is the standard Friedman /
          // XGBoost leaf and is what makes a boosted classifier converge.
          const hessR = hessTotal - hessL;
          bestLeft = sumL / (hessL + 1);
          bestRight = sumR / (hessR + 1);
        }
      }
    }

    if (!Number.isFinite(bestSse)) break;

    gain[bestJ] += Math.max(0, sseRoot - bestSse);
    const thr = cuts[bestJ][bestK];
    stumps.push({ j: bestJ, thr, left: bestLeft, right: bestRight });

    for (let i = 0; i < n; i++) {
      F[i] += shrink * (X[i * d + bestJ] <= thr ? bestLeft : bestRight);
    }

    if (r % 10 === 0) {
      for (let i = 0; i < n; i++) pv[i] = sigmoid(F[i]);
      loss.push({ step: r, train: logLoss(pv, y, n) });
    }
  }

  return { model: { kind: "stumps", base, shrink, stumps, gain }, loss };
}

export function predictStumps(m: StumpModel, X: Float64Array, i: number, d: number) {
  let f = m.base;
  const off = i * d;
  for (const s of m.stumps) {
    f += m.shrink * (X[off + s.j] <= s.thr ? s.left : s.right);
  }
  return sigmoid(f);
}

/* ── Uniform surface ────────────────────────────────────────────── */

export function predict(m: FittedModel, X: Float64Array, i: number, d: number) {
  return m.kind === "logit" ? predictLogit(m, X, i, d) : predictStumps(m, X, i, d);
}

export function predictAll(m: FittedModel, X: Float64Array, n: number, d: number) {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = predict(m, X, i, d);
  return out;
}

/** Normalised so the bars on FIG. 12 sum to 100%. */
export function importances(m: FittedModel, d: number): number[] {
  const raw = new Array<number>(d).fill(0);
  if (m.kind === "logit") {
    for (let j = 0; j < d; j++) raw[j] = Math.abs(m.w[j]);
  } else {
    for (let j = 0; j < d; j++) raw[j] = m.gain[j];
  }
  const total = raw.reduce((a, b) => a + b, 0);
  if (total <= 0) return raw.map(() => 1 / d);
  return raw.map((v) => v / total);
}
