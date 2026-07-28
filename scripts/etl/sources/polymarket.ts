/**
 * Polymarket, from the two free public endpoints.
 *
 *   Gamma  https://gamma-api.polymarket.com/markets
 *          Market metadata: question, category, volume, liquidity, dates, and
 *          for a closed market the settled `outcomePrices`, which is how we
 *          recover the label. No key, no auth, generous limits.
 *
 *   CLOB   https://clob.polymarket.com/prices-history
 *          The actual price time series for one outcome token, which is the
 *          part that makes backtesting possible at all. `fidelity=1440` asks
 *          for daily points; `interval=max` asks for the whole life of the
 *          market. No key, no auth.
 *
 * WHAT THIS SOURCE CANNOT GIVE YOU
 * ────────────────────────────────
 * `prices-history` returns `{t, p}` and nothing else: mid only. There is no
 * historical order book on any free Polymarket endpoint — Gamma's `spread`,
 * `bestBid` and `bestAsk` are *current* values, a single snapshot taken when
 * we crawled, not a series.
 *
 * The tempting move is to stamp today's spread across every historical bar so
 * the backtester has a bid and an ask to cross. That would be a fabricated
 * series wearing the costume of a real one: it would look like data in the
 * charts, it would flow into `spread` as a feature, and it would set the fill
 * prices that decide whether a strategy is profitable. So this adapter reports
 * mid and volume, leaves bid/ask/depth/OI `undefined`, and the backtester
 * charges Polymarket fills using the explicit, user-set spread assumption in
 * the cost model — which the report labels as an assumption rather than
 * presenting it as measured.
 */

import { Http, mapLimit } from "../http.js";
import type { FetchParams, Observation, SourceContract, SourceResult } from "../types.js";

const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";

interface GammaMarket {
  id: string;
  question?: string;
  slug?: string;
  conditionId?: string;
  /** JSON-encoded array of strings, e.g. '["Yes","No"]'. */
  outcomes?: string;
  /** JSON-encoded array of decimal strings, e.g. '["1","0"]'. */
  outcomePrices?: string;
  /** JSON-encoded array of CLOB token ids; index 0 is the YES token. */
  clobTokenIds?: string;
  volumeNum?: number;
  liquidityNum?: number;
  volume?: string;
  liquidity?: string;
  startDate?: string;
  endDate?: string;
  closed?: boolean;
  active?: boolean;
  category?: string;
  events?: { title?: string; category?: string }[];
}

interface PricePoint {
  t: number;
  p: number;
}

/** Gamma encodes several fields as JSON inside a string. */
function parseJsonField<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

const num = (...vals: (number | string | undefined)[]): number => {
  for (const v of vals) {
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isFinite(n)) return n;
  }
  return 0;
};

/**
 * Polymarket has no single canonical category field. `market.category` is
 * often absent; the parent event usually carries one. Normalised to lower
 * snake case so it lines up with the other sources.
 */
function categoryOf(m: GammaMarket): string {
  const raw = m.category ?? m.events?.[0]?.category ?? "";
  const c = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return c === "" ? "other" : c;
}

/**
 * The settled label. A closed Polymarket binary pays 1 / 0, so `outcomePrices`
 * lands on the corners. Anything that did not converge is a market that was
 * voided, split, or is still winding down — returning null drops it from the
 * training set rather than guessing a label for it.
 */
function resolutionOf(m: GammaMarket): boolean | null {
  if (!m.closed) return null;
  const prices = parseJsonField<string[]>(m.outcomePrices);
  if (!prices || prices.length < 2) return null;
  const yes = Number(prices[0]);
  if (!Number.isFinite(yes)) return null;
  if (yes >= 0.99) return true;
  if (yes <= 0.01) return false;
  return null;
}

/** A short, stable, human-readable ticker; Gamma slugs are long and noisy. */
function tickerOf(m: GammaMarket): string {
  const slug = (m.slug ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, "-");
  const trimmed = slug.replace(/^-+|-+$/g, "").slice(0, 28).replace(/-+$/, "");
  return trimmed || `PM-${m.id}`;
}

/**
 * Collapse the raw price series to one point per UTC day.
 *
 * `prices-history` at `fidelity=1440` is *approximately* daily but not exactly
 * — points drift, days are occasionally missing, and near the end of a market
 * they can bunch up. Taking the last observation of each UTC day gives a
 * well-defined daily close and makes every contract in the dataset share one
 * calendar, which the walk-forward splitter depends on.
 */
function toDailyBars(history: PricePoint[]): Observation[] {
  const byDay = new Map<string, PricePoint>();
  for (const pt of history) {
    if (!Number.isFinite(pt.t) || !Number.isFinite(pt.p)) continue;
    if (pt.p < 0 || pt.p > 1) continue;
    const date = new Date(pt.t * 1000).toISOString().slice(0, 10);
    const prev = byDay.get(date);
    if (!prev || pt.t >= prev.t) byDay.set(date, pt);
  }
  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, pt]) => ({ date, p: pt.p }));
}

async function fetchMarkets(http: Http, p: FetchParams): Promise<GammaMarket[]> {
  const out: GammaMarket[] = [];
  const page = 500;
  // Gamma paginates by offset. Ordering by volume means that if we stop early
  // we stop on the least liquid markets, which are the ones worth losing.
  for (let offset = 0; out.length < p.limit * 3; offset += page) {
    const url =
      `${GAMMA}/markets?closed=true&limit=${page}&offset=${offset}` +
      `&order=volumeNum&ascending=false&end_date_min=${p.since}T00:00:00Z`;
    const batch = await http.json<GammaMarket[]>(url);
    if (!Array.isArray(batch) || batch.length === 0) break;
    out.push(...batch);
    p.log(`  gamma: ${out.length} markets scanned`);
    if (batch.length < page) break;
  }
  return out;
}

export async function fetchPolymarket(p: FetchParams): Promise<SourceResult> {
  const http = new Http({ concurrency: 4 });

  p.log("polymarket: listing markets from Gamma");
  const raw = await fetchMarkets(http, p);

  // Filter before crawling price history — that crawl is one request per
  // market and is by far the expensive half of this job.
  const candidates = raw
    .filter((m) => {
      if (resolutionOf(m) === null) return false;
      if (num(m.volumeNum, m.volume) < p.minVolume) return false;
      const tokens = parseJsonField<string[]>(m.clobTokenIds);
      return !!tokens && tokens.length >= 1 && !!m.endDate;
    })
    .slice(0, p.limit);

  p.log(`polymarket: ${candidates.length} settled markets pass the filters`);
  p.log("polymarket: fetching daily price history (1 request each)");

  const built = await mapLimit(
    candidates,
    4,
    async (m): Promise<SourceContract | null> => {
      const tokens = parseJsonField<string[]>(m.clobTokenIds)!;
      const yesToken = tokens[0];
      try {
        const res = await http.json<{ history?: PricePoint[] }>(
          `${CLOB}/prices-history?market=${yesToken}&interval=max&fidelity=1440`,
        );
        const obs = toDailyBars(res.history ?? []);
        if (obs.length < p.minBars) return null;

        return {
          id: `pm:${m.id}`,
          sourceId: m.id,
          venue: "Polymarket",
          category: categoryOf(m),
          title: (m.question ?? m.slug ?? `Market ${m.id}`).trim(),
          ticker: tickerOf(m),
          liquidity: num(m.liquidityNum, m.liquidity),
          volume: num(m.volumeNum, m.volume),
          resolvesYes: resolutionOf(m),
          settleDate: (m.endDate ?? obs[obs.length - 1].date).slice(0, 10),
          observations: obs,
        };
      } catch (err) {
        // One dead market must not sink a multi-hour crawl.
        p.log(`  skip ${m.id}: ${(err as Error).message}`);
        return null;
      }
    },
    (done, total) => p.log(`  prices: ${done}/${total}`),
  );

  const contracts = built.filter((c): c is SourceContract => c !== null);
  p.log(`polymarket: ${contracts.length} contracts with usable history`);

  return {
    name: "Polymarket (Gamma + CLOB public API)",
    url: "https://docs.polymarket.com/developers/CLOB/timeseries",
    license: "Public API, no key required",
    contracts,
  };
}
