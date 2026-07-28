/**
 * THE DATA SEAM.
 *
 * Everything downstream — features, models, backtester, every screen — talks
 * to `getMarkets`, `getHistory`, `getArchive` and `getPanel`. This file is the
 * only place that knows how the data is stored.
 *
 * It used to be the only place that knew the data was *invented*. It no longer
 * is: the synthetic generator is gone, and these functions read the real
 * Kalshi / Polymarket history that `scripts/etl` writes into `public/data`.
 * `src/data/dataset.ts` does the loading; this file does the querying.
 *
 * WHAT CHANGED WHEN THE DATA BECAME REAL
 * ──────────────────────────────────────
 * The generator produced a rectangle: every contract had exactly 540 bars and
 * every channel was populated. Real venues produce a ragged, holey table, and
 * three assumptions had to come out of the code:
 *
 *   Fixed length. `BARS` is gone. A contract's bar count is `c.bars`, which
 *   ranges from ~30 to several hundred. Anything that looped `t < BARS` would
 *   have read past the end of a short contract into the next one's history,
 *   because the series are views into one shared buffer.
 *
 *   Universal channels. Polymarket publishes no historical order book, so
 *   `spread` and `depth_imb` cannot be computed for those contracts at all.
 *   `availableFeatures()` reports which features the loaded data can actually
 *   support, and the builder disables the rest instead of feeding them zeros.
 *
 *   A tidy category list. Real categories are whatever the venues label
 *   things, so they come from the manifest rather than a constant.
 */

import {
  dayToDate,
  getDataset,
  today,
  type Contract,
  type Series,
} from "@/data/dataset";
import { CHANNEL_LABELS, type Channel } from "@/data/format";

export type { Contract, Series };
export { dayToDate, dayToMs, dateToDay, today } from "@/data/dataset";

/** One bar, materialised on demand for chart and drawer rendering. */
export interface Bar {
  day: number;
  date: string;
  p: number;
  bid: number;
  ask: number;
  volume: number;
  openInterest: number;
  yesDepth: number;
  noDepth: number;
  daysRemaining: number;
}

/* ── Universe: the no-code query ────────────────────────────────── */

/**
 * A saved market query. This is the whole no-code search surface — the Markets
 * explorer and the model builder's universe step both edit one of these, so a
 * query you refine while browsing can be handed straight to a model.
 *
 * Two kinds of filter live here and the distinction matters:
 *
 *   CONTRACT filters decide which contracts are in the universe at all
 *   (venue, category, liquidity, volume, resolution, dates, history length).
 *
 *   ROW filters decide which *bars* of a matched contract become training rows
 *   (days to resolution, price band, stride). A contract can be in the
 *   universe and contribute no rows.
 */
export interface Universe {
  /** Free text over title, ticker and category. */
  query: string;
  /** Empty means "no venue filter", which is not the same as none selected. */
  venues: string[];
  categories: string[];
  /** Training needs labels, so `settled` is the default. */
  status: "settled" | "open" | "all";
  outcome: "all" | "yes" | "no";
  minLiquidity: number;
  maxLiquidity: number | null;
  minVolume: number;
  maxVolume: number | null;
  /** Minimum bars of history. Short contracts cannot fill a rolling window. */
  minBars: number;
  /** ISO date bounds on settlement. */
  settledFrom: string | null;
  settledTo: string | null;

  /* row filters */
  minDays: number;
  maxDays: number;
  /** Only bars quoted inside this price band become rows. */
  minPrice: number;
  maxPrice: number;
  /** Keep every Nth qualifying bar. Higher is faster and more correlated. */
  rowStride: number;
}

export const DEFAULT_UNIVERSE: Universe = {
  query: "",
  venues: [],
  categories: [],
  status: "settled",
  outcome: "all",
  minLiquidity: 0,
  maxLiquidity: null,
  minVolume: 0,
  maxVolume: null,
  minBars: 30,
  settledFrom: null,
  settledTo: null,
  minDays: 1,
  maxDays: 120,
  minPrice: 0.02,
  maxPrice: 0.98,
  rowStride: 3,
};

/* ── Contract-level query ───────────────────────────────────────── */

/** Tokenised AND search: every whitespace-separated term must appear. */
function matchesText(c: Contract, needles: string[]): boolean {
  if (needles.length === 0) return true;
  const hay = `${c.title} ${c.ticker} ${c.category} ${c.venue}`.toLowerCase();
  return needles.every((n) => hay.includes(n));
}

export function matchUniverse(u: Universe): Contract[] {
  const { contracts } = getDataset();
  const needles = u.query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  return contracts.filter((c) => {
    if (u.venues.length > 0 && !u.venues.includes(c.venue)) return false;
    if (u.categories.length > 0 && !u.categories.includes(c.category)) return false;

    if (u.status === "settled" && c.resolvesYes === null) return false;
    if (u.status === "open" && c.resolvesYes !== null) return false;

    if (u.outcome === "yes" && c.resolvesYes !== true) return false;
    if (u.outcome === "no" && c.resolvesYes !== false) return false;

    if (c.liquidity < u.minLiquidity) return false;
    if (u.maxLiquidity !== null && c.liquidity > u.maxLiquidity) return false;
    if (c.volume < u.minVolume) return false;
    if (u.maxVolume !== null && c.volume > u.maxVolume) return false;
    if (c.bars < u.minBars) return false;

    if (u.settledFrom && c.settleDate < u.settledFrom) return false;
    if (u.settledTo && c.settleDate > u.settledTo) return false;

    return matchesText(c, needles);
  });
}

/** Currently-open contracts. The live book on the Markets screen. */
export function getMarkets(): Contract[] {
  return getDataset().contracts.filter((c) => c.resolvesYes === null);
}

/** Every settled contract. The training universe. */
export function getArchive(): Contract[] {
  return getDataset().contracts.filter((c) => c.resolvesYes !== null);
}

/** Bars for one contract, open or settled. */
export function getHistory(id: string): Bar[] {
  const c = getDataset().byId.get(id);
  if (!c) return [];

  const s = c.series;
  const bars: Bar[] = new Array(c.bars);
  for (let t = 0; t < c.bars; t++) {
    const day = c.listDay + t;
    bars[t] = {
      day,
      date: dayToDate(day),
      p: s.p[t],
      bid: s.bid[t],
      ask: s.ask[t],
      volume: s.volume[t],
      openInterest: s.openInterest[t],
      yesDepth: s.yesDepth[t],
      noDepth: s.noDepth[t],
      daysRemaining: c.settleDay - day,
    };
  }
  return bars;
}

/* ── The panel ──────────────────────────────────────────────────── */

/** One (contract, day) observation. Features and labels attach here. */
export interface PanelRow {
  ci: number;
  /** Global day index. Walk-forward folds cut on this. */
  day: number;
  /** Bar index inside that contract's own series. */
  t: number;
}

export interface Panel {
  contracts: Contract[];
  rows: PanelRow[];
  minDay: number;
  maxDay: number;
}

export function getPanel(u: Universe): Panel {
  const contracts = matchUniverse(u);
  const rows: PanelRow[] = [];

  const lo = Math.max(0, Math.min(u.minDays, u.maxDays));
  const hi = Math.max(u.minDays, u.maxDays);
  const stride = Math.max(1, Math.round(u.rowStride));
  const loP = Math.min(u.minPrice, u.maxPrice);
  const hiP = Math.max(u.minPrice, u.maxPrice);

  for (let ci = 0; ci < contracts.length; ci++) {
    const c = contracts[ci];
    const p = c.series.p;
    // `c.bars`, not a global constant: series are views into one shared
    // buffer, so overrunning reads the next contract's prices.
    for (let t = 0; t < c.bars; t++) {
      const day = c.listDay + t;
      const remaining = c.settleDay - day;
      if (remaining < lo || remaining > hi) continue;
      if (t % stride !== 0) continue;
      const price = p[t];
      if (price < loP || price > hiP) continue;
      rows.push({ ci, day, t });
    }
  }

  rows.sort((a, b) => a.day - b.day);
  return {
    contracts,
    rows,
    minDay: rows.length ? rows[0].day : 0,
    maxDay: rows.length ? rows[rows.length - 1].day : 0,
  };
}

/* ── What the loaded data can actually support ──────────────────── */

export interface FeatureAvailability {
  ok: boolean;
  /** Why not, in the user's words, when `ok` is false. */
  reason?: string;
}

/**
 * Which channels a feature needs. Everything absent from this map reads only
 * the price series or contract metadata, which every dataset has.
 */
const FEATURE_CHANNELS: Record<string, Channel[]> = {
  spread: ["bid", "ask"],
  depth_imb: ["yesDepth", "noDepth"],
  vol_turn: ["volume", "openInterest"],
  oi_delta: ["openInterest"],
};

/**
 * Whether a feature can be computed from the loaded dataset.
 *
 * This is the guard that replaced silent zero-filling. A feature whose inputs
 * the venues do not publish used to return a constant 0 for every row — a dead
 * column that the scaler would divide by a zero standard deviation and the
 * model would fit noise against. Now it is offered as unavailable, with the
 * missing channel named.
 */
export function featureAvailability(key: string): FeatureAvailability {
  const needed = FEATURE_CHANNELS[key];
  if (!needed) return { ok: true };

  const { channels, manifest } = getDataset();
  const missing = needed.filter((ch) => !channels.has(ch));
  if (missing.length === 0) return { ok: true };

  const names = missing.map((m) => CHANNEL_LABELS[m]).join(" or ");
  return {
    ok: false,
    reason: `No ${names} in this dataset. ${manifest.venues.join(" and ")} ${
      manifest.venues.length > 1 ? "do" : "does"
    } not publish it on the free feed.`,
  };
}

/** Venues in the dataset that publish a real historical bid/ask. */
export function venuesWithBook(): string[] {
  const { venueChannels } = getDataset();
  return [...venueChannels.entries()]
    .filter(([, ch]) => ch.has("bid") && ch.has("ask"))
    .map(([v]) => v);
}

/* ── Universe statistics, for the builder's live readout ────────── */

export interface UniverseStats {
  contracts: number;
  rows: number;
  settled: number;
  yesRate: number | null;
  medianBars: number;
  /** Median quoted spread in probability units, or null with no book. */
  medianSpread: number | null;
  /** Share of matched contracts whose venue publishes a book. */
  bookCoverage: number;
  dateFrom: string;
  dateTo: string;
  categories: { name: string; count: number }[];
  venues: { name: string; count: number }[];
}

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export function universeStats(u: Universe): UniverseStats {
  const panel = getPanel(u);
  const cs = panel.contracts;

  const settled = cs.filter((c) => c.resolvesYes !== null);
  const yes = settled.filter((c) => c.resolvesYes === true).length;

  const spreads: number[] = [];
  for (const c of cs) {
    if (!c.hasBook) continue;
    // Sampled rather than exhaustive: a few points per contract is plenty for
    // a median and keeps this cheap enough to run on every keystroke.
    const step = Math.max(1, Math.floor(c.bars / 8));
    for (let t = 0; t < c.bars; t += step) {
      const d = c.series.ask[t] - c.series.bid[t];
      if (d > 0 && d < 1) spreads.push(d);
    }
  }

  const byCat = new Map<string, number>();
  const byVenue = new Map<string, number>();
  for (const c of cs) {
    byCat.set(c.category, (byCat.get(c.category) ?? 0) + 1);
    byVenue.set(c.venue, (byVenue.get(c.venue) ?? 0) + 1);
  }
  const rank = (m: Map<string, number>) =>
    [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

  return {
    contracts: cs.length,
    rows: panel.rows.length,
    settled: settled.length,
    yesRate: settled.length > 0 ? yes / settled.length : null,
    medianBars: median(cs.map((c) => c.bars)),
    medianSpread: spreads.length > 0 ? median(spreads) : null,
    bookCoverage: cs.length > 0 ? cs.filter((c) => c.hasBook).length / cs.length : 0,
    dateFrom: panel.rows.length ? dayToDate(panel.minDay) : "",
    dateTo: panel.rows.length ? dayToDate(panel.maxDay) : "",
    categories: rank(byCat),
    venues: rank(byVenue),
  };
}

/** Days-to-resolution of the most recent bar, for the live book display. */
export const daysToResolution = (c: Contract) => c.settleDay - today();
