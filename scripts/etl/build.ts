/**
 * Normalise every source onto one calendar and pack it into `public/data`.
 *
 * Adapters hand back per-venue observations on whatever days that venue
 * happened to report. Three things have to be made uniform before any of it
 * can be modelled, and all three live here so no adapter can drift:
 *
 *   1. ONE CALENDAR. Every contract's `listDay` / `settleDay` becomes an
 *      integer offset from a single dataset-wide epoch. The walk-forward
 *      splitter cuts folds on that integer, so if two venues disagreed about
 *      what day 400 meant, the purge boundary would leak across venues.
 *
 *   2. NO HOLES. Real markets skip days — weekends, holidays, and any day
 *      nobody traded. A contract's bar array must be dense, because features
 *      index it as `t-1`, `t-7`, `t-window`, and a missing Tuesday would
 *      silently turn a 7-day momentum into an 8-day one.
 *
 *   3. HONEST GAP FILLING. Forward-filling a *price* across a quiet day is
 *      correct: with no trades, the last price is still the price. Forward
 *      filling *volume* is not — it would invent turnover that never happened
 *      and inflate `vol_turn` on exactly the illiquid contracts where the
 *      feature matters most. So price, bid, ask and open interest carry
 *      forward; volume fills with zero, which is what actually traded.
 *
 * Channel coverage is measured, not declared: a channel counts as real for a
 * venue only if enough of that venue's observations actually carried it.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  CHANNELS,
  CHANNEL_COUNT,
  type Channel,
  type DatasetManifest,
  type StoredContract,
  type VenueCoverage,
} from "../../src/data/format.js";
import type { Observation, SourceContract, SourceResult } from "./types.js";

const DAY_MS = 86_400_000;

const toDay = (iso: string, epochMs: number) =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - epochMs) / DAY_MS);

const fromDay = (day: number, epochMs: number) =>
  new Date(epochMs + day * DAY_MS).toISOString().slice(0, 10);

/**
 * A channel is "covered" for a venue when at least this share of that venue's
 * observations carry it. Not 100%: a real feed drops a field on a quiet day,
 * and forward-fill handles those. Well below 100% means the venue does not
 * publish it at all, and the feature that reads it must be disabled.
 */
const COVERAGE_THRESHOLD = 0.5;

/** Channels that carry forward across a gap; the rest fill with zero. */
const CARRY_FORWARD: ReadonlySet<Channel> = new Set<Channel>([
  "p",
  "bid",
  "ask",
  "openInterest",
  "yesDepth",
  "noDepth",
]);

export interface BuildOptions {
  outDir: string;
  log: (msg: string) => void;
}

interface Dense {
  contract: SourceContract;
  listDay: number;
  settleDay: number;
  /** `bars * CHANNEL_COUNT`, already gap-filled. */
  values: Float32Array;
  bars: number;
}

/** Measure which channels a venue actually publishes. */
function measureCoverage(contracts: SourceContract[]): Map<string, Set<Channel>> {
  const seen = new Map<string, { total: number; hits: Record<Channel, number> }>();

  for (const c of contracts) {
    let entry = seen.get(c.venue);
    if (!entry) {
      entry = {
        total: 0,
        hits: Object.fromEntries(CHANNELS.map((ch) => [ch, 0])) as Record<Channel, number>,
      };
      seen.set(c.venue, entry);
    }
    for (const o of c.observations) {
      entry.total++;
      for (const ch of CHANNELS) {
        const v = o[ch];
        if (typeof v === "number" && Number.isFinite(v)) entry.hits[ch]++;
      }
    }
  }

  const out = new Map<string, Set<Channel>>();
  for (const [venue, { total, hits }] of seen) {
    const set = new Set<Channel>();
    for (const ch of CHANNELS) {
      if (total > 0 && hits[ch] / total >= COVERAGE_THRESHOLD) set.add(ch);
    }
    out.set(venue, set);
  }
  return out;
}

/**
 * Expand a contract's sparse observations into a dense daily array.
 *
 * `bid`/`ask` are only written when the venue genuinely publishes them. When
 * it does not, they are left at zero and the runtime treats the book as
 * unavailable for that contract, falling back to the cost model's explicit
 * spread assumption rather than pretending the mid was also the touch.
 */
function densify(c: SourceContract, epochMs: number, covered: Set<Channel>): Dense | null {
  const obs = [...c.observations]
    .filter((o) => Number.isFinite(o.p) && o.p > 0 && o.p < 1)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (obs.length < 2) return null;

  const byDay = new Map<number, Observation>();
  for (const o of obs) byDay.set(toDay(o.date, epochMs), o);

  const listDay = toDay(obs[0].date, epochMs);
  const lastObsDay = toDay(obs[obs.length - 1].date, epochMs);
  const bars = lastObsDay - listDay + 1;
  if (bars < 2 || bars > 4000) return null;

  const values = new Float32Array(bars * CHANNEL_COUNT);
  const carried: Partial<Record<Channel, number>> = {};

  for (let t = 0; t < bars; t++) {
    const o = byDay.get(listDay + t);
    for (let k = 0; k < CHANNEL_COUNT; k++) {
      const ch = CHANNELS[k];
      if (!covered.has(ch)) continue;

      const raw = o?.[ch];
      let v: number;
      if (typeof raw === "number" && Number.isFinite(raw)) {
        v = raw;
        carried[ch] = raw;
      } else if (CARRY_FORWARD.has(ch)) {
        v = carried[ch] ?? 0;
      } else {
        v = 0; // volume on a day nobody traded really is zero
      }
      values[t * CHANNEL_COUNT + k] = v;
    }
  }

  /**
   * Settlement day. The venue's stated settle date is authoritative, but it
   * can land before the final bar (a market that kept quoting after close) or
   * implausibly far after it. Clamping to the last bar keeps
   * `settleDay - day` — the `tte` feature and the engine's exit schedule —
   * from going negative or absurd.
   */
  const stated = toDay(c.settleDate, epochMs);
  const settleDay =
    Number.isFinite(stated) && stated >= lastObsDay && stated <= lastObsDay + 30
      ? stated
      : lastObsDay;

  return { contract: c, listDay, settleDay, values, bars };
}

export async function buildDataset(
  results: SourceResult[],
  opts: BuildOptions,
): Promise<DatasetManifest> {
  const all = results.flatMap((r) => r.contracts);
  if (all.length === 0) {
    throw new Error(
      "No contracts were collected. Every source returned empty — check network access and the filters (--min-volume, --min-bars, --since).",
    );
  }

  // ── one calendar for the whole dataset ──
  let minDate = "9999-12-31";
  let maxDate = "0000-01-01";
  for (const c of all) {
    for (const o of c.observations) {
      if (o.date < minDate) minDate = o.date;
      if (o.date > maxDate) maxDate = o.date;
    }
  }
  const epochMs = Date.parse(`${minDate}T00:00:00Z`);
  opts.log(`calendar: ${minDate} .. ${maxDate}`);

  const coverage = measureCoverage(all);
  for (const [venue, chans] of coverage) {
    opts.log(`coverage: ${venue} -> ${[...chans].join(", ") || "(none)"}`);
  }

  // ── densify ──
  const dense: Dense[] = [];
  for (const c of all) {
    const d = densify(c, epochMs, coverage.get(c.venue) ?? new Set());
    if (d) dense.push(d);
  }
  if (dense.length === 0) {
    throw new Error("Every contract failed densification — no usable price history.");
  }
  dense.sort((a, b) => a.settleDay - b.settleDay);
  opts.log(`densified: ${dense.length} contracts`);

  // ── pack ──
  const totalBars = dense.reduce((n, d) => n + d.bars, 0);
  const blob = new Float32Array(totalBars * CHANNEL_COUNT);
  const contracts: StoredContract[] = [];

  let cursor = 0;
  let today = 0;
  for (const d of dense) {
    blob.set(d.values, cursor * CHANNEL_COUNT);
    const c = d.contract;
    contracts.push({
      id: c.id,
      venue: c.venue,
      category: c.category,
      title: c.title,
      ticker: c.ticker,
      liquidity: Math.round(c.liquidity),
      volume: Math.round(c.volume),
      listDay: d.listDay,
      settleDay: d.settleDay,
      bars: d.bars,
      barOffset: cursor,
      resolvesYes: c.resolvesYes,
      sourceId: c.sourceId,
      listDate: fromDay(d.listDay, epochMs),
      settleDate: fromDay(d.settleDay, epochMs),
    });
    cursor += d.bars;
    today = Math.max(today, d.settleDay, d.listDay + d.bars - 1);
  }

  const settled = contracts.filter((c) => c.resolvesYes !== null);
  const yesCount = settled.filter((c) => c.resolvesYes === true).length;

  const venues = [...new Set(contracts.map((c) => c.venue))].sort();
  const categories = [...new Set(contracts.map((c) => c.category))].sort();

  const venueCoverage: VenueCoverage[] = venues.map((v) => ({
    venue: v,
    contracts: contracts.filter((c) => c.venue === v).length,
    channels: [...(coverage.get(v) ?? new Set<Channel>())],
  }));

  const manifest: DatasetManifest = {
    formatVersion: 1,
    builtAt: new Date().toISOString(),
    sources: results
      .filter((r) => r.contracts.length > 0)
      .map((r) => ({
        name: r.name,
        url: r.url,
        license: r.license,
        contracts: r.contracts.length,
      })),
    epochDate: minDate,
    today,
    todayDate: fromDay(today, epochMs),
    venues,
    categories,
    coverage: venueCoverage,
    contractCount: contracts.length,
    barCount: totalBars,
    settledCount: settled.length,
    openCount: contracts.length - settled.length,
    yesRate: settled.length > 0 ? yesCount / settled.length : 0,
  };

  await mkdir(opts.outDir, { recursive: true });
  await writeFile(join(opts.outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  await writeFile(join(opts.outDir, "contracts.json"), JSON.stringify(contracts));
  await writeFile(join(opts.outDir, "bars.bin"), Buffer.from(blob.buffer));

  const mb = (blob.byteLength / 1e6).toFixed(1);
  opts.log(
    `wrote ${contracts.length} contracts, ${totalBars.toLocaleString()} bars (${mb} MB) to ${opts.outDir}`,
  );
  opts.log(
    `settled ${settled.length} (${(manifest.yesRate * 100).toFixed(1)}% YES) · open ${manifest.openCount}`,
  );

  return manifest;
}
