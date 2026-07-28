/** Scoring (spec §6.7). Everything here is computed, nothing is asserted. */

import { clamp } from "@/lib/math";

export interface CalibrationBin {
  pred: number;
  actual: number;
  count: number;
}

export interface ScoreSet {
  brier: number;
  logLoss: number;
  accuracy: number;
  n: number;
}

export function brier(p: ArrayLike<number>, y: ArrayLike<number>, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = p[i] - y[i];
    s += d * d;
  }
  return n > 0 ? s / n : 0;
}

export function logLoss(p: ArrayLike<number>, y: ArrayLike<number>, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const q = clamp(p[i], 1e-9, 1 - 1e-9);
    s += y[i] * Math.log(q) + (1 - y[i]) * Math.log(1 - q);
  }
  return n > 0 ? -s / n : 0;
}

export function scoreSet(p: ArrayLike<number>, y: ArrayLike<number>, n: number): ScoreSet {
  let correct = 0;
  for (let i = 0; i < n; i++) if ((p[i] >= 0.5 ? 1 : 0) === y[i]) correct++;
  return {
    brier: brier(p, y, n),
    logLoss: logLoss(p, y, n),
    accuracy: n > 0 ? correct / n : 0,
    n,
  };
}

/** 10 equal-width bins on predicted probability. */
export function calibrationBins(
  p: ArrayLike<number>,
  y: ArrayLike<number>,
  n: number,
  bins = 10,
): CalibrationBin[] {
  const sumP = new Float64Array(bins);
  const sumY = new Float64Array(bins);
  const cnt = new Int32Array(bins);

  for (let i = 0; i < n; i++) {
    const b = clamp(Math.floor(p[i] * bins), 0, bins - 1);
    sumP[b] += p[i];
    sumY[b] += y[i];
    cnt[b] += 1;
  }

  const out: CalibrationBin[] = [];
  for (let b = 0; b < bins; b++) {
    if (cnt[b] === 0) continue;
    out.push({ pred: sumP[b] / cnt[b], actual: sumY[b] / cnt[b], count: cnt[b] });
  }
  return out;
}

/** Annualised from daily returns. */
export function sharpe(dailyReturns: number[]): number {
  const n = dailyReturns.length;
  if (n < 3) return 0;
  const m = dailyReturns.reduce((a, b) => a + b, 0) / n;
  let v = 0;
  for (const r of dailyReturns) v += (r - m) * (r - m);
  const sd = Math.sqrt(v / (n - 1));
  if (sd < 1e-12) return 0;
  return (m / sd) * Math.sqrt(252);
}

/** Most negative peak-to-trough move, as a fraction. */
export function maxDrawdown(equity: number[]): number {
  let peak = -Infinity;
  let worst = 0;
  for (const e of equity) {
    if (e > peak) peak = e;
    const dd = e / peak - 1;
    if (dd < worst) worst = dd;
  }
  return worst;
}

/** Running drawdown series, as a percent, for the report's bar overlay. */
export function drawdownSeries(equity: number[]): number[] {
  let peak = -Infinity;
  return equity.map((e) => {
    if (e > peak) peak = e;
    return (e / peak - 1) * 100;
  });
}
