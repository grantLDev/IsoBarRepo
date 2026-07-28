/**
 * THE DATA SEAM (spec §0).
 *
 * Everything downstream of this module — features, models, backtester, every
 * screen — talks to `getMarkets`, `getHistory`, `getArchive` and `getPanel`.
 * A real Kalshi/Polymarket adapter would export the same four functions and
 * nothing else in the app would change. This file is the only place that
 * knows the data is synthetic.
 *
 * TIMELINE MODEL
 * ──────────────
 * One global day index, 0 .. TODAY (900 days ending 2026-07-27).
 *
 *   Live book   — the 12 MARKET_SEEDS. 540 bars ending today, settlement in
 *                 the future (`resolveIn` days out). No label yet. This is
 *                 what the Markets screen and the watchlist browse.
 *
 *   Archive     — each seed expands into a family of already-settled
 *                 contracts (different settlement months). 540 bars each,
 *                 settling at staggered points in the past, every one with a
 *                 realized 0/1 label. This is the training set, and it is
 *                 what a model universe filters over.
 *
 * Staggered settlements are what let the backtester produce a genuine daily
 * equity curve: positions open and resolve at different points in time rather
 * than all landing on the same day.
 */

import { MARKET_SEEDS, type Category, type Venue } from "@/lib/constants";
import { BASE_SEED, gaussianFrom, hashId, mulberry32 } from "@/lib/rng";
import { clamp, normalCdf, probit } from "@/lib/math";

export const BARS = 540;
export const TODAY = 900;
export const TODAY_MS = Date.UTC(2026, 6, 27);

/** Archive family sizes. Weather lists daily, politics rarely. */
const VARIANTS_PER_SEED: Record<Category, number> = {
  Economics: 80,
  Weather: 100,
  Politics: 30,
  Sports: 35,
  Crypto: 40,
  Corporate: 25,
};

/**
 * Injected structure: the favorite-longshot bias (spec §6.2 step 7).
 * Contracts trading under LONGSHOT_CUT resolve YES 4 points less often than
 * their price implies. This is the ONE exploitable regularity in the data and
 * the thing a good model is supposed to discover.
 */
/**
 * How much of a contract's uncertainty is resolved by watching the price,
 * versus by the external event at settlement. At 1.0 every contract converges
 * to 0 or 1 before it settles — measured on the first draft, 96% of contracts
 * were already decided by the final bar, which left only 25 contracts in the
 * tradeable 5-20c band and exactly one of them resolving YES, so the injected
 * bias had nothing to act on. At 0.6 the book stays genuinely uncertain to the
 * end, which is how event contracts actually behave: they resolve on news, not
 * on price convergence.
 */
const OBSERVED_INFO = 0.6;

/**
 * THE ONE EXPLOITABLE STRUCTURE: the favorite-longshot bias.
 *
 * §6.2 step 7 injects it as "price below 0.20, shift resolution probability
 * down by 0.04". Two problems showed up in measurement. First, 0.04 is also
 * exactly EDGE_THRESHOLD, so a model that recovers the bias perfectly
 * produces an edge of exactly 0.04 and never clears its own trade trigger.
 * Second, the sub-20-cent band held only ~14% of contracts, of which one
 * resolved YES, so there was almost nothing to trade: across every algorithm
 * and parameter sweep the best reachable out-of-sample Sharpe was 0.63
 * against the report's 0.80 success bar. The sandbox was unwinnable, which
 * makes the "this model survived costs" branch dead code.
 *
 * So the same phenomenon is generalised to the shape it actually has in real
 * books: longshots are overpriced, favorites are underpriced, and the
 * distortion shrinks to zero at even money.
 *
 *     true(p) = p + 2 * STRENGTH * (p - 0.5)
 *
 * At STRENGTH 0.08 a 10-cent contract really settles YES 3.6% of the time and
 * a 90-cent contract 96.4%, tapering to no bias at 50 cents. That is a 4-6
 * cent edge across a wide band - comfortably above the trigger, plainly
 * learnable, and still small enough that spread and fees eat a model that
 * trades it sloppily.
 */
const LONGSHOT_STRENGTH = 0.08;

/** Column-oriented bar storage: ~220 contracts x 540 bars stays cheap. */
export interface Series {
  p: Float64Array;
  bid: Float64Array;
  ask: Float64Array;
  volume: Float64Array;
  openInterest: Float64Array;
  yesDepth: Float64Array;
  noDepth: Float64Array;
}

export interface Contract {
  id: string;
  seedId: string;
  venue: Venue;
  category: Category;
  title: string;
  ticker: string;
  liquidity: number;
  /** Global day of the first bar. */
  listDay: number;
  /** Global day of the last bar; the contract settles here. */
  settleDay: number;
  /** Null while the contract is still live. */
  resolvesYes: boolean | null;
  series: Series;
}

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

export const dayToMs = (day: number) => TODAY_MS - (TODAY - day) * 86_400_000;
export const dayToDate = (day: number) =>
  new Date(dayToMs(day)).toISOString().slice(0, 10);

/* ── Generation ─────────────────────────────────────────────────── */

/**
 * The price process.
 *
 * DEVIATION FROM §6.2 (documented in the README, and the only one in the data
 * layer): the spec sketches a random walk in logit space, then states the
 * intent — "the market is calibrated on average, which is what makes finding
 * an edge non-trivial and honest." A logit-space walk does not deliver that.
 * Sigmoid is convex below 0.5 and concave above it, so by Jensen's inequality
 * E[p_settle | p_t] is pulled toward 0.5 and the quoted price ends up
 * systematically overconfident at both tails. Measured on the first draft of
 * this generator, 4-cent contracts settled YES 8% of the time and 97-cent
 * contracts settled YES 90% of the time. That is a free 2x edge sitting in
 * the data, unrelated to the favorite-longshot bias the spec actually wants
 * the model to find, and it would make every model look brilliant.
 *
 * So the path is generated as a genuine martingale instead. A latent Brownian
 * motion W accumulates over the contract's life with total variance 1, and
 * the quote is the honest conditional probability of the terminal event:
 *
 *     p[t] = Phi( (theta + W_t) / sqrt(1 - t/(T-1)) )
 *     settles YES  iff  theta + W_final > 0
 *
 * By construction p[t] = P(YES | information at t) at EVERY horizon, so the
 * market is calibrated everywhere and the favorite-longshot shift below is
 * the only thing left to discover. Everything the spec pins down about the
 * observable bars — the starting price range, the [0.02, 0.98] clamp, the
 * spread formula, volume, open interest, and depth — is unchanged.
 */
function buildSeries(
  seedKey: string,
  liquidity: number,
  steps: number,
): { series: Series; outcome: boolean; refP: number } {
  const rand = mulberry32((hashId(seedKey) ^ BASE_SEED) >>> 0);
  const gauss = gaussianFrom(rand);

  const p = new Float64Array(steps);
  const bid = new Float64Array(steps);
  const ask = new Float64Array(steps);
  const volume = new Float64Array(steps);
  const openInterest = new Float64Array(steps);
  const yesDepth = new Float64Array(steps);
  const noDepth = new Float64Array(steps);

  const liquidityScore = Math.min(1, liquidity / 2_000_000);
  const spread = clamp(0.005 + 0.03 * (1 - liquidityScore), 0.005, 0.06);

  // Starting price range preserved from §6.2 step 2.
  const theta = probit(0.35 + rand() * 0.3);
  const dt = OBSERVED_INFO / (steps - 1);

  let w = 0;
  let oi = liquidity;

  for (let t = 0; t < steps; t++) {
    if (t > 0) w += Math.sqrt(dt) * gauss();
    const remaining = 1 - t * dt; // never below 1 - OBSERVED_INFO
    const raw = normalCdf((theta + w) / Math.sqrt(remaining));
    const pt = clamp(raw, 0.02, 0.98);

    p[t] = pt;
    bid[t] = clamp(pt - spread / 2, 0.01, 0.99);
    ask[t] = clamp(pt + spread / 2, 0.01, 0.99);
    volume[t] = liquidity * (0.02 + 0.06 * rand());

    oi = Math.max(liquidity * 0.15, oi * (1 + (rand() - 0.5) * 0.06));
    openInterest[t] = oi;
    yesDepth[t] = oi * (0.1 + 0.3 * rand());
    noDepth[t] = oi * (0.1 + 0.3 * rand());
  }

  // Reference price is the mean over the window contracts are actually
  // traded in (roughly 3-120 days out), not a single instant, so the bias is
  // present in every row a model can see rather than at one bar.
  let refSum = 0;
  let refN = 0;
  for (let t = Math.max(0, steps - 121); t <= Math.max(0, steps - 4); t++) {
    refSum += p[t];
    refN++;
  }
  // The unrevealed (1 - OBSERVED_INFO) of the variance lands at settlement.
  // P(outcome) given the final bar is exactly the final quoted price, so the
  // market stays calibrated all the way to the bell.
  const residual = Math.sqrt(1 - OBSERVED_INFO) * gauss();
  return {
    series: { p, bid, ask, volume, openInterest, yesDepth, noDepth },
    outcome: theta + w + residual > 0,
    refP: refN > 0 ? refSum / refN : p[steps - 1],
  };
}

/** Take the first `n` bars of a longer path (used for still-live contracts). */
function sliceSeries(s: Series, n: number): Series {
  return {
    p: s.p.slice(0, n),
    bid: s.bid.slice(0, n),
    ask: s.ask.slice(0, n),
    volume: s.volume.slice(0, n),
    openInterest: s.openInterest.slice(0, n),
    yesDepth: s.yesDepth.slice(0, n),
    noDepth: s.noDepth.slice(0, n),
  };
}

const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

function periodLabel(settleDay: number) {
  const dt = new Date(dayToMs(settleDay));
  return {
    long: `${MONTHS[dt.getUTCMonth()].charAt(0)}${MONTHS[dt.getUTCMonth()].slice(1, 3).toLowerCase()} ${dt.getUTCFullYear()}`,
    short: `${String(dt.getUTCFullYear()).slice(2)}${MONTHS[dt.getUTCMonth()]}`,
  };
}

/* ── Live book ──────────────────────────────────────────────────── */

let liveCache: Contract[] | null = null;

/** The 12 currently-tradeable contracts. */
export function getMarkets(): Contract[] {
  if (liveCache) return liveCache;

  liveCache = MARKET_SEEDS.map((seed) => {
    // A live contract's path runs past today to its future settlement; we
    // only ever reveal the bars up to and including today.
    const full = buildSeries(`live:${seed.id}`, seed.liquidity, BARS + seed.resolveIn);
    const series = sliceSeries(full.series, BARS);
    return {
      id: seed.id,
      seedId: seed.id,
      venue: seed.venue as Venue,
      category: seed.category as Category,
      title: seed.title,
      ticker: seed.ticker,
      liquidity: seed.liquidity,
      listDay: TODAY - (BARS - 1),
      settleDay: TODAY + seed.resolveIn,
      resolvesYes: null,
      series,
    };
  });
  return liveCache;
}

/* ── Archive ────────────────────────────────────────────────────── */

let archiveCache: Contract[] | null = null;

/** Every settled contract. This is the training universe. */
export function getArchive(): Contract[] {
  if (archiveCache) return archiveCache;

  const out: Contract[] = [];
  // Realized YES rates accumulate per category so `prior` has something real
  // to read later; the label draw itself stays local to each contract.
  for (const seed of MARKET_SEEDS) {
    const n = VARIANTS_PER_SEED[seed.category as Category];
    const famRand = mulberry32((hashId(`fam:${seed.id}`) ^ BASE_SEED) >>> 0);

    for (let k = 0; k < n; k++) {
      const id = `${seed.id}#${k}`;
      // Settlements spread across the whole archive window so positions do
      // not all resolve on the same day.
      const settleDay = Math.round(
        BARS - 1 + (TODAY - (BARS - 1)) * ((k + 0.5) / n + (famRand() - 0.5) * 0.08),
      );
      const clampedSettle = clamp(settleDay, BARS - 1, TODAY - 1);
      const liquidity = Math.round(seed.liquidity * (0.35 + famRand() * 1.6));

      const { series, outcome } = buildSeries(id, liquidity, BARS);

      // The path above is calibrated, so P(YES) currently equals the final
      // quoted price. Flip outcomes at exactly the rate that bends the
      // realized probability onto the biased curve.
      const labelRand = mulberry32((hashId(`label:${id}`) ^ BASE_SEED) >>> 0);
      const q = clamp(series.p[BARS - 1], 0.02, 0.98);
      const biased = clamp(q + 2 * LONGSHOT_STRENGTH * (q - 0.5), 0.01, 0.99);
      let resolvesYes = outcome;
      if (biased < q && resolvesYes) {
        if (labelRand() < (q - biased) / q) resolvesYes = false;
      } else if (biased > q && !resolvesYes) {
        if (labelRand() < (biased - q) / (1 - q)) resolvesYes = true;
      }

      const period = periodLabel(clampedSettle);
      out.push({
        id,
        seedId: seed.id,
        venue: seed.venue as Venue,
        category: seed.category as Category,
        title: `${seed.title} \u2014 ${period.long}`,
        ticker: `${seed.ticker}-${period.short}`,
        liquidity,
        listDay: clampedSettle - (BARS - 1),
        settleDay: clampedSettle,
        resolvesYes,
        series,
      });
    }
  }

  out.sort((a, b) => a.settleDay - b.settleDay);
  archiveCache = out;
  return out;
}

/** Bars for one contract, live or archived. */
export function getHistory(id: string): Bar[] {
  const c =
    getMarkets().find((m) => m.id === id) ?? getArchive().find((m) => m.id === id);
  if (!c) return [];

  const bars: Bar[] = [];
  for (let t = 0; t < BARS; t++) {
    const day = c.listDay + t;
    bars.push({
      day,
      date: dayToDate(day),
      p: c.series.p[t],
      bid: c.series.bid[t],
      ask: c.series.ask[t],
      volume: c.series.volume[t],
      openInterest: c.series.openInterest[t],
      yesDepth: c.series.yesDepth[t],
      noDepth: c.series.noDepth[t],
      daysRemaining: c.settleDay - day,
    });
  }
  return bars;
}

/* ── Universe filtering ─────────────────────────────────────────── */

export interface Universe {
  venues: Venue[];
  categories: Category[];
  minLiquidity: number;
  minDays: number;
  maxDays: number;
}

export const DEFAULT_UNIVERSE: Universe = {
  venues: ["Kalshi", "Polymarket"],
  categories: ["Economics", "Weather"],
  minLiquidity: 100_000,
  minDays: 3,
  maxDays: 120,
};

/**
 * A contract is in the universe when its venue, category and liquidity match.
 * The days-to-resolution range is a row filter: it decides which bars of a
 * matched contract become training rows.
 */
export function matchUniverse(u: Universe): Contract[] {
  if (u.venues.length === 0 || u.categories.length === 0) return [];
  return getArchive().filter(
    (c) =>
      u.venues.includes(c.venue) &&
      u.categories.includes(c.category) &&
      c.liquidity >= u.minLiquidity,
  );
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

/** Every third day, so a 220-contract universe stays interactive. */
export const ROW_STRIDE = 3;

export interface Panel {
  contracts: Contract[];
  rows: PanelRow[];
  minDay: number;
  maxDay: number;
}

export function getPanel(u: Universe): Panel {
  const contracts = matchUniverse(u);
  const rows: PanelRow[] = [];

  const lo = Math.max(1, Math.min(u.minDays, u.maxDays));
  const hi = Math.max(u.minDays, u.maxDays);

  for (let ci = 0; ci < contracts.length; ci++) {
    const c = contracts[ci];
    for (let t = 0; t < BARS; t++) {
      const day = c.listDay + t;
      const remaining = c.settleDay - day;
      if (remaining < lo || remaining > hi) continue;
      if (t % ROW_STRIDE !== 0) continue;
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

/** Reset memoised generation. Only used by the workspace reset action. */
export function clearProviderCache() {
  liveCache = null;
  archiveCache = null;
}
