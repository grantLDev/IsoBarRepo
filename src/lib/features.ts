/**
 * Feature computation (spec §6.3).
 *
 * Every feature is a pure function of a contract's own series up to bar `t`,
 * plus a context object holding the two cross-sectional quantities
 * (`prior` and `cross_ven`) that cannot be derived from one contract alone.
 *
 * Standardisation happens in models.ts, on the training fold only.
 */

import type { Contract, Panel } from "@/data/provider";
import { getArchive } from "@/data/provider";
import type { Category, FeatureKey, Venue } from "@/lib/constants";
import { mean, std } from "@/lib/math";

export interface SelectedFeature {
  key: FeatureKey;
  params: Record<string, number>;
}

/** Settled-contract history for one category, ordered by settlement day. */
interface PriorTrack {
  settleDays: Int32Array;
  /** cumulative YES count after each settlement */
  cumYes: Int32Array;
}

export interface FeatureContext {
  /** category -> as-of YES rate lookup. */
  prior: Map<string, PriorTrack>;
  /** `category|venue` -> global day -> mean mid price on that venue. */
  venueMean: Map<string, Float64Array>;
  venueCount: Map<string, Int32Array>;
  /** Every venue present in the archive, for the cross-venue leg. */
  venues: string[];
  maxDay: number;
}

const venueKey = (cat: Category, venue: Venue) => `${cat}|${venue}`;

let contextCache: FeatureContext | null = null;

/** Built once over the whole archive; both terms are cross-sectional. */
export function getFeatureContext(): FeatureContext {
  if (contextCache) return contextCache;

  const archive = getArchive();
  let maxDay = 0;
  for (const c of archive) maxDay = Math.max(maxDay, c.settleDay);

  /**
   * `prior` — category base rate, computed AS OF the row's own date.
   *
   * §6.3 specifies leave-one-out over the whole archive. That is a label
   * leak, not an approximation of one: with n contracts in a category and S
   * of them settling YES, a YES contract gets (S-1)/(n-1) and a NO contract
   * gets S/(n-1). Those two values are always different, so the feature is a
   * deterministic, invertible function of the contract's own outcome. A
   * boosted model reads the label straight off it — measured out-of-sample
   * Brier fell to 0.0000 with a Sharpe of 4.84, a perfect predictor. It also
   * looks at contracts that settle after the test fold, which is lookahead on
   * top of the leak.
   *
   * Instead: the YES rate among contracts in the same category that had
   * ALREADY SETTLED on the day of the row. Causal, no lookahead, no leak,
   * and it matches what the library actually promises the user the feature
   * is — "Historical YES rate for contracts in this category."
   */
  const byCat = new Map<Category, { d: number; y: number }[]>();
  for (const c of archive) {
    if (c.resolvesYes === null) continue;
    if (!byCat.has(c.category)) byCat.set(c.category, []);
    byCat.get(c.category)!.push({ d: c.settleDay, y: c.resolvesYes ? 1 : 0 });
  }
  const prior = new Map<string, PriorTrack>();
  for (const [cat, list] of byCat) {
    list.sort((a, b) => a.d - b.d);
    const settleDays = new Int32Array(list.length);
    const cumYes = new Int32Array(list.length);
    let run = 0;
    for (let i = 0; i < list.length; i++) {
      settleDays[i] = list[i].d;
      run += list[i].y;
      cumYes[i] = run;
    }
    prior.set(cat, { settleDays, cumYes });
  }

  // ── cross_ven: mean mid per (category, venue, day) ──
  const venueSum = new Map<string, Float64Array>();
  const venueCount = new Map<string, Int32Array>();
  for (const c of archive) {
    const k = venueKey(c.category, c.venue);
    if (!venueSum.has(k)) {
      venueSum.set(k, new Float64Array(maxDay + 1));
      venueCount.set(k, new Int32Array(maxDay + 1));
    }
    const sum = venueSum.get(k)!;
    const cnt = venueCount.get(k)!;
    for (let t = 0; t < c.series.p.length; t++) {
      const day = c.listDay + t;
      if (day < 0 || day > maxDay) continue;
      sum[day] += c.series.p[t];
      cnt[day] += 1;
    }
  }
  const venueMean = new Map<string, Float64Array>();
  for (const [k, sum] of venueSum) {
    const cnt = venueCount.get(k)!;
    const m = new Float64Array(sum.length);
    for (let i = 0; i < sum.length; i++) m[i] = cnt[i] > 0 ? sum[i] / cnt[i] : NaN;
    venueMean.set(k, m);
  }

  const venues = [...new Set(archive.map((c) => c.venue))];

  contextCache = { prior, venueMean, venueCount, venues, maxDay };
  return contextCache;
}

export function clearFeatureContext() {
  contextCache = null;
}

/**
 * YES rate among same-category contracts that had settled strictly before
 * `day`. Falls back to 0.5 until there is enough settled history to mean
 * anything, so early rows are not fitted against a one-contract sample.
 */
const MIN_PRIOR_HISTORY = 5;

function asOfPrior(ctx: FeatureContext, cat: Category, day: number): number {
  const track = ctx.prior.get(cat);
  if (!track) return 0.5;
  const { settleDays, cumYes } = track;

  // Rightmost index with settleDay < day.
  let lo = 0;
  let hi = settleDays.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (settleDays[mid] < day) lo = mid + 1;
    else hi = mid;
  }
  const n = lo;
  if (n < MIN_PRIOR_HISTORY) return 0.5;
  return cumYes[n - 1] / n;
}

/**
 * Mean mid of the same category across every venue the contract is NOT on.
 *
 * This used to hard-code `Kalshi -> Polymarket`, which was safe only because
 * the generator produced exactly two venues. A real dataset can hold one venue
 * (in which case there is no cross-venue leg at all and the feature is
 * correctly inert) or more than two, so the other side is now every other
 * venue pooled, weighted by how many contracts each contributed that day.
 */
function otherVenueMean(ctx: FeatureContext, c: Contract, day: number): number {
  if (day < 0) return NaN;
  let sum = 0;
  let n = 0;
  for (const venue of ctx.venues) {
    if (venue === c.venue) continue;
    const key = venueKey(c.category, venue);
    const means = ctx.venueMean.get(key);
    const counts = ctx.venueCount.get(key);
    if (!means || !counts || day >= means.length) continue;
    const k = counts[day];
    if (k > 0 && Number.isFinite(means[day])) {
      sum += means[day] * k;
      n += k;
    }
  }
  return n > 0 ? sum / n : NaN;
}

/**
 * One feature value for one (contract, bar). Windows are clipped at the start
 * of the series rather than returning NaN, so no row is silently dropped.
 */
export function computeFeature(
  key: FeatureKey,
  params: Record<string, number>,
  ctx: FeatureContext,
  c: Contract,
  t: number,
): number {
  const s = c.series;
  const p = s.p;

  switch (key) {
    case "mom_1d":
      return t >= 1 ? p[t] - p[t - 1] : 0;

    case "mom_7d":
      return t >= 7 ? p[t] - p[t - 7] : p[t] - p[0];

    case "zscore": {
      const w = Math.max(2, Math.round(params.window ?? 30));
      const from = Math.max(0, t - w + 1);
      const m = mean(p, from, t + 1);
      const sd = std(p, from, t + 1);
      return (p[t] - m) / (sd + 1e-6);
    }

    case "vol_rlz": {
      const w = Math.max(2, Math.round(params.window ?? 20));
      const from = Math.max(1, t - w + 1);
      const n = t - from + 1;
      if (n < 2) return 0;
      const diffs = new Float64Array(n);
      for (let i = 0; i < n; i++) diffs[i] = p[from + i] - p[from + i - 1];
      return std(diffs);
    }

    case "spread":
      return s.ask[t] - s.bid[t];

    case "depth_imb": {
      const y = s.yesDepth[t];
      const n = s.noDepth[t];
      return (y - n) / (y + n + 1e-9);
    }

    case "vol_turn":
      return s.volume[t] / (s.openInterest[t] + 1);

    case "oi_delta":
      return t >= 1
        ? (s.openInterest[t] - s.openInterest[t - 1]) / (s.openInterest[t - 1] + 1)
        : 0;

    case "tte":
      return (c.settleDay - (c.listDay + t)) / 365;

    case "prior":
      return asOfPrior(ctx, c.category, c.listDay + t);

    case "cross_ven": {
      const other = otherVenueMean(ctx, c, c.listDay + t);
      // Single-venue categories have no cross-venue leg. Zero, not NaN.
      return Number.isFinite(other) ? p[t] - other : 0;
    }

    case "fav_long":
      return p[t] - 0.5;

    default:
      return 0;
  }
}

/** Full design matrix for a panel, row-major, `features.length` wide. */
export function buildDesignMatrix(
  panel: Panel,
  features: SelectedFeature[],
): Float64Array {
  const ctx = getFeatureContext();
  const d = features.length;
  const X = new Float64Array(panel.rows.length * d);

  for (let i = 0; i < panel.rows.length; i++) {
    const row = panel.rows[i];
    const c = panel.contracts[row.ci];
    for (let j = 0; j < d; j++) {
      const f = features[j];
      const v = computeFeature(f.key, f.params, ctx, c, row.t);
      X[i * d + j] = Number.isFinite(v) ? v : 0;
    }
  }
  return X;
}

/** 60 sampled points of one feature over one contract, for the sparkline. */
export function previewSeries(
  c: Contract,
  key: FeatureKey,
  params: Record<string, number>,
  points = 60,
): number[] {
  const ctx = getFeatureContext();
  const len = c.series.p.length;
  const start = Math.floor(len * 0.2);
  const step = Math.max(1, Math.floor((len - start) / points));
  const out: number[] = [];
  for (let t = start; t < len && out.length < points; t += step) {
    const v = computeFeature(key, params, ctx, c, t);
    out.push(Number.isFinite(v) ? v : 0);
  }
  return out;
}

/** Column extraction, used by the pairwise-correlation warning. */
export function columnOf(X: Float64Array, d: number, j: number, n: number): number[] {
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = X[i * d + j];
  return out;
}
