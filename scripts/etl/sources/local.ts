/**
 * Bring-your-own-dataset: ingest price history from local CSV files.
 *
 * The live APIs are the default path, but they are rate-limited and slow to
 * crawl, and the richest free prediction-market datasets are published as bulk
 * dumps rather than served over HTTP. This adapter is the on-ramp for those:
 *
 *   SII-WANGZJ/Polymarket_data — 1.1B on-chain OrderFilled events, MIT.
 *       hf download SII-WANGZJ/Polymarket_data --repo-type dataset
 *       then export `quant.parquet` + `markets.parquet` to CSV.
 *
 *   Jon-Becker/prediction-market-analysis — 36 GiB, MIT, and the only free
 *       dump covering BOTH Polymarket and Kalshi.
 *       make setup   (pulls data.tar.zst, then export the parquet to CSV)
 *
 *   manja316/polymarket-historical-data — `markets.csv` is free (CC-BY-4.0)
 *       and is a good metadata file, but note that the free `prices_sample.csv`
 *       is a single day of snapshots: it has no time depth and will not pass
 *       `--min-bars`. The 10.8M-row price history is a paid tier.
 *
 * Rather than hard-code one schema, the column names are configurable, because
 * every one of those dumps names its columns differently. Point `--map` at a
 * JSON file (see `scripts/etl/mappings/` for ready-made ones) or rely on the
 * built-in aliases below, which already cover the common spellings.
 */

import { readFile } from "node:fs/promises";

import type { FetchParams, Observation, SourceContract, SourceResult } from "../types.js";

/**
 * CSV reader. Not a general RFC-4180 implementation, but it handles the parts
 * these dumps actually use: quoted fields containing commas, embedded
 * newlines, and doubled quotes. Rolling ten lines beats a dependency that has
 * to be audited and pinned.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  return rows
    .slice(1)
    .filter((r) => r.length > 1)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

/** Column aliases, tried in order. First present column wins. */
export interface ColumnMap {
  marketId: string[];
  /** Prices file */
  timestamp: string[];
  price: string[];
  outcome?: string[];
  bid?: string[];
  ask?: string[];
  volume?: string[];
  openInterest?: string[];
  /** Markets file */
  title: string[];
  category: string[];
  settleDate: string[];
  marketVolume: string[];
  liquidity: string[];
  /** Either an explicit result column, or settled outcome prices. */
  result?: string[];
  outcomePrices?: string[];
}

const DEFAULT_MAP: ColumnMap = {
  marketId: ["market_id", "marketId", "id", "condition_id", "conditionId", "ticker", "token_id"],
  timestamp: ["timestamp", "time", "t", "date", "created_time", "end_period_ts", "block_time"],
  price: ["price", "p", "close", "yes_price", "last_trade_price", "mid"],
  outcome: ["outcome", "side", "outcome_name"],
  bid: ["bid", "best_bid", "yes_bid"],
  ask: ["ask", "best_ask", "yes_ask"],
  volume: ["volume", "size", "amount", "usd_size", "volume_24h"],
  openInterest: ["open_interest", "openInterest", "oi"],
  title: ["question", "title", "name", "market_question"],
  category: ["category", "tags", "series_ticker", "event_category"],
  settleDate: ["end_date", "close_time", "endDate", "resolution_date", "expiration"],
  marketVolume: ["volume", "volumeNum", "volume_num", "total_volume"],
  liquidity: ["liquidity", "liquidityNum", "liquidity_num"],
  result: ["result", "resolved_outcome", "winning_outcome", "resolution"],
  outcomePrices: ["outcome_prices", "outcomePrices"],
};

const pick = (row: Record<string, string>, names: string[] | undefined): string | undefined => {
  if (!names) return undefined;
  for (const n of names) {
    const v = row[n];
    if (v !== undefined && v !== "") return v;
  }
  return undefined;
};

const numOf = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * These dumps date-stamp rows three different ways: ISO strings, unix seconds,
 * and unix milliseconds. Guessing by magnitude is reliable here because the
 * ranges do not overlap for any plausible prediction-market date.
 */
function toDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 1e8) {
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const parsed = Date.parse(raw.length === 10 ? `${raw}T00:00:00Z` : raw);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10);
}

/**
 * Prices in these dumps are sometimes cents (Kalshi lineage) and sometimes
 * probabilities (Polymarket lineage), occasionally in the same directory. A
 * value above 1 can only be cents for a binary contract, so scaling on that
 * boundary is unambiguous rather than a heuristic.
 */
const toProb = (v: number): number => (v > 1 ? v / 100 : v);

function resolutionFrom(row: Record<string, string>, map: ColumnMap): boolean | null {
  const explicit = pick(row, map.result)?.toLowerCase();
  if (explicit) {
    if (["yes", "true", "1", "won"].includes(explicit)) return true;
    if (["no", "false", "0", "lost"].includes(explicit)) return false;
  }
  const prices = pick(row, map.outcomePrices);
  if (prices) {
    try {
      const arr = JSON.parse(prices) as (string | number)[];
      const yes = Number(arr[0]);
      if (Number.isFinite(yes)) {
        if (yes >= 0.99) return true;
        if (yes <= 0.01) return false;
      }
    } catch {
      /* not JSON; fall through */
    }
  }
  return null;
}

export interface LocalOptions {
  marketsPath: string;
  pricesPath: string;
  venue: string;
  mapPath?: string;
}

export async function fetchLocal(p: FetchParams, opts: LocalOptions): Promise<SourceResult> {
  const map: ColumnMap = opts.mapPath
    ? { ...DEFAULT_MAP, ...(JSON.parse(await readFile(opts.mapPath, "utf8")) as Partial<ColumnMap>) }
    : DEFAULT_MAP;

  p.log(`local: reading ${opts.marketsPath}`);
  const marketRows = parseCsv(await readFile(opts.marketsPath, "utf8"));
  p.log(`local: ${marketRows.length} market rows`);

  p.log(`local: reading ${opts.pricesPath}`);
  const priceRows = parseCsv(await readFile(opts.pricesPath, "utf8"));
  p.log(`local: ${priceRows.length} price rows`);

  // ── metadata index ──
  interface Meta {
    title: string;
    category: string;
    settleDate: string;
    volume: number;
    liquidity: number;
    resolvesYes: boolean | null;
  }
  const meta = new Map<string, Meta>();
  for (const row of marketRows) {
    const id = pick(row, map.marketId);
    if (!id) continue;
    meta.set(id, {
      title: pick(row, map.title) ?? id,
      category: (pick(row, map.category) ?? "other").toLowerCase().replace(/[\s-]+/g, "_"),
      settleDate: toDate(pick(row, map.settleDate)) ?? "",
      volume: numOf(pick(row, map.marketVolume)) ?? 0,
      liquidity: numOf(pick(row, map.liquidity)) ?? 0,
      resolvesYes: resolutionFrom(row, map),
    });
  }

  // ── group observations by market, collapsing to a daily close ──
  const byMarket = new Map<string, Map<string, Observation>>();
  let skippedOutcome = 0;

  for (const row of priceRows) {
    const id = pick(row, map.marketId);
    const date = toDate(pick(row, map.timestamp));
    const rawPrice = numOf(pick(row, map.price));
    if (!id || !date || rawPrice === undefined) continue;

    /**
     * Long-format dumps carry one row per outcome (a Yes row and a No row per
     * timestamp). Taking both would write the NO price over the YES price for
     * the same day. Keep YES only; if the file has no outcome column at all,
     * every row is assumed to already be the YES leg.
     */
    const outcome = pick(row, map.outcome)?.toLowerCase();
    if (outcome !== undefined && outcome !== "yes" && outcome !== "true" && outcome !== "1") {
      skippedOutcome++;
      continue;
    }

    const p0 = toProb(rawPrice);
    if (!(p0 > 0 && p0 < 1)) continue;

    let days = byMarket.get(id);
    if (!days) {
      days = new Map();
      byMarket.set(id, days);
    }
    const bid = numOf(pick(row, map.bid));
    const ask = numOf(pick(row, map.ask));
    days.set(date, {
      date,
      p: p0,
      bid: bid === undefined ? undefined : toProb(bid),
      ask: ask === undefined ? undefined : toProb(ask),
      volume: numOf(pick(row, map.volume)),
      openInterest: numOf(pick(row, map.openInterest)),
    });
  }

  if (skippedOutcome > 0) p.log(`local: skipped ${skippedOutcome} non-YES outcome rows`);

  // ── assemble ──
  const contracts: SourceContract[] = [];
  for (const [id, days] of byMarket) {
    if (days.size < p.minBars) continue;
    const m = meta.get(id);
    if (!m) continue;
    if (m.resolvesYes === null) continue;
    if (m.volume < p.minVolume) continue;

    const observations = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const settleDate = m.settleDate || observations[observations.length - 1].date;
    if (settleDate < p.since) continue;

    contracts.push({
      id: `local:${id}`,
      sourceId: id,
      venue: opts.venue,
      category: m.category,
      title: m.title,
      ticker: id.slice(0, 28).toUpperCase(),
      liquidity: m.liquidity,
      volume: m.volume,
      resolvesYes: m.resolvesYes,
      settleDate,
      observations,
    });
  }

  contracts.sort((a, b) => b.volume - a.volume);
  const kept = contracts.slice(0, p.limit);

  p.log(`local: ${kept.length} contracts with >= ${p.minBars} bars and a settled outcome`);
  if (kept.length === 0 && byMarket.size > 0) {
    const deepest = Math.max(...[...byMarket.values()].map((d) => d.size));
    p.log(
      `local: NOTE the deepest market in this file has only ${deepest} distinct days. ` +
        `Snapshot exports (e.g. the free prices_sample.csv) have no time depth and cannot be backtested.`,
    );
  }

  return {
    name: `Local CSV import (${opts.venue})`,
    url: opts.pricesPath,
    license: "As licensed by the dataset you imported",
    contracts: kept,
  };
}
