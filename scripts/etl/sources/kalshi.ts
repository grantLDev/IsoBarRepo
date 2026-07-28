/**
 * Kalshi, from the public read API.
 *
 *   /trade-api/v2/markets
 *       Settled markets with title, open/close times, volume, open interest,
 *       liquidity, and `result` ("yes" | "no") — the label, stated outright
 *       rather than inferred from a settled price.
 *
 *   /trade-api/v2/series/{series}/markets/{ticker}/candlesticks
 *       Daily OHLC for price AND for the yes bid and yes ask, plus volume and
 *       open interest per period.
 *
 * Both are free, unauthenticated read endpoints.
 *
 * WHY KALSHI IS THE RICHER VENUE HERE
 * ───────────────────────────────────
 * Kalshi's candlesticks carry `yes_bid` and `yes_ask` per period, so this is
 * the one free source that gives a genuine *historical* spread. That matters
 * more than it sounds: the whole thesis of this product is that costs kill
 * marginal strategies, and on Kalshi contracts the backtester can cross a real
 * measured book instead of an assumed one. Contracts from this venue are
 * flagged as having real bid/ask, and the report says so.
 *
 * Depth is still absent — the public candlestick endpoint has no resting size,
 * so `yesDepth`/`noDepth` stay `undefined` and depth-based features are
 * disabled rather than fed zeros.
 *
 * UNITS: Kalshi quotes cents (1-99). Everything downstream of this file works
 * in probability units, so prices are divided by 100 exactly once, here.
 */

import { Http, mapLimit } from "../http.js";
import type { FetchParams, Observation, SourceContract, SourceResult } from "../types.js";

const API = "https://api.elections.kalshi.com/trade-api/v2";

interface KalshiMarket {
  ticker: string;
  event_ticker?: string;
  series_ticker?: string;
  title?: string;
  subtitle?: string;
  yes_sub_title?: string;
  status?: string;
  result?: string;
  open_time?: string;
  close_time?: string;
  volume?: number;
  open_interest?: number;
  liquidity?: number;
  category?: string;
}

interface OHLC {
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  mean?: number;
  previous?: number;
}

interface Candle {
  end_period_ts?: number;
  price?: OHLC;
  yes_bid?: OHLC;
  yes_ask?: OHLC;
  volume?: number;
  open_interest?: number;
}

/** Cents to probability, tolerating the nulls Kalshi returns on quiet days. */
function cents(v: number | undefined): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  if (v <= 0 || v >= 100) return undefined;
  return v / 100;
}

/**
 * Kalshi's `liquidity` field is in cents of resting notional and is often 0 on
 * settled markets. Volume is the more reliable size signal, so it stands in
 * when liquidity is missing — the universe filter needs *something* monotone
 * in market size, and a silent 0 would hide every settled contract behind the
 * minimum-liquidity slider.
 */
const sizeOf = (m: KalshiMarket): number => {
  const liq = typeof m.liquidity === "number" ? m.liquidity / 100 : 0;
  return liq > 0 ? liq : (m.volume ?? 0);
};

function categoryOf(m: KalshiMarket): string {
  const raw = (m.category ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (raw) return raw;
  // Kalshi series tickers are strongly typed by subject; the prefix is a
  // better fallback than dumping everything into "other".
  const series = (m.series_ticker ?? m.ticker ?? "").toUpperCase();
  if (/^KX(HIGH|LOW|TEMP|RAIN|SNOW)/.test(series)) return "weather";
  if (/^KX(CPI|FED|NFP|GDP|JOBS|INFL)/.test(series)) return "economics";
  if (/^KX(BTC|ETH|CRYPTO)/.test(series)) return "crypto";
  if (/^KX(NBA|NFL|MLB|NHL|SOCCER|UFC|TENNIS)/.test(series)) return "sports";
  if (/^KX(PRES|SENATE|HOUSE|ELECT|GOV)/.test(series)) return "politics";
  return "other";
}

function resolutionOf(m: KalshiMarket): boolean | null {
  const r = (m.result ?? "").trim().toLowerCase();
  if (r === "yes") return true;
  if (r === "no") return false;
  return null;
}

/** Last candle wins for a UTC day, mirroring the Polymarket daily close. */
function toDailyBars(candles: Candle[]): Observation[] {
  const byDay = new Map<string, Observation & { ts: number }>();

  for (const c of candles) {
    const ts = c.end_period_ts;
    if (typeof ts !== "number" || !Number.isFinite(ts)) continue;

    // `price.close` is absent on days with no trades; the mean, then the
    // midpoint of the quoted book, are the honest fallbacks in that order.
    const bid = cents(c.yes_bid?.close);
    const ask = cents(c.yes_ask?.close);
    const mid = bid !== undefined && ask !== undefined ? (bid + ask) / 2 : undefined;
    const p = cents(c.price?.close) ?? cents(c.price?.mean) ?? mid;
    if (p === undefined) continue;

    const date = new Date(ts * 1000).toISOString().slice(0, 10);
    const prev = byDay.get(date);
    if (prev && prev.ts > ts) continue;

    byDay.set(date, {
      ts,
      date,
      p,
      bid,
      ask,
      volume: typeof c.volume === "number" ? c.volume : undefined,
      openInterest: typeof c.open_interest === "number" ? c.open_interest : undefined,
    });
  }

  return [...byDay.values()]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(({ ts: _ts, ...obs }) => obs);
}

async function fetchMarkets(http: Http, p: FetchParams): Promise<KalshiMarket[]> {
  const out: KalshiMarket[] = [];
  let cursor = "";

  for (;;) {
    const url =
      `${API}/markets?limit=1000&status=settled` +
      `&min_close_ts=${Math.floor(new Date(`${p.since}T00:00:00Z`).getTime() / 1000)}` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
    const res = await http.json<{ markets?: KalshiMarket[]; cursor?: string }>(url);
    const batch = res.markets ?? [];
    out.push(...batch);
    p.log(`  kalshi: ${out.length} markets scanned`);
    // Kalshi echoes the cursor back when there is nothing left; without the
    // equality check this loops forever on the final page.
    if (!res.cursor || res.cursor === cursor || batch.length === 0) break;
    cursor = res.cursor;
    if (out.length >= p.limit * 4) break;
  }
  return out;
}

export async function fetchKalshi(p: FetchParams): Promise<SourceResult> {
  const http = new Http({ concurrency: 4 });

  p.log("kalshi: listing settled markets");
  const raw = await fetchMarkets(http, p);

  const candidates = raw
    .filter(
      (m) =>
        resolutionOf(m) !== null &&
        !!m.series_ticker &&
        !!m.open_time &&
        !!m.close_time &&
        (m.volume ?? 0) >= p.minVolume,
    )
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
    .slice(0, p.limit);

  p.log(`kalshi: ${candidates.length} settled markets pass the filters`);
  p.log("kalshi: fetching daily candlesticks (1 request each)");

  const built = await mapLimit(
    candidates,
    4,
    async (m): Promise<SourceContract | null> => {
      const startTs = Math.floor(new Date(m.open_time!).getTime() / 1000);
      const endTs = Math.floor(new Date(m.close_time!).getTime() / 1000);
      if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || endTs <= startTs) {
        return null;
      }

      try {
        const res = await http.json<{ candlesticks?: Candle[] }>(
          `${API}/series/${encodeURIComponent(m.series_ticker!)}` +
            `/markets/${encodeURIComponent(m.ticker)}/candlesticks` +
            `?start_ts=${startTs}&end_ts=${endTs}&period_interval=1440`,
        );
        const obs = toDailyBars(res.candlesticks ?? []);
        if (obs.length < p.minBars) return null;

        const title = [m.title, m.yes_sub_title ?? m.subtitle]
          .filter(Boolean)
          .join(" — ")
          .trim();

        return {
          id: `ks:${m.ticker}`,
          sourceId: m.ticker,
          venue: "Kalshi",
          category: categoryOf(m),
          title: title || m.ticker,
          ticker: m.ticker,
          liquidity: sizeOf(m),
          volume: m.volume ?? 0,
          resolvesYes: resolutionOf(m),
          settleDate: m.close_time!.slice(0, 10),
          observations: obs,
        };
      } catch (err) {
        p.log(`  skip ${m.ticker}: ${(err as Error).message}`);
        return null;
      }
    },
    (done, total) => p.log(`  candles: ${done}/${total}`),
  );

  const contracts = built.filter((c): c is SourceContract => c !== null);
  p.log(`kalshi: ${contracts.length} contracts with usable history`);

  return {
    name: "Kalshi (public read API)",
    url: "https://trading-api.readme.io/reference/getmarkets",
    license: "Public API, no key required",
    contracts,
  };
}
