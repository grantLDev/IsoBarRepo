/**
 * THE ON-DISK DATASET FORMAT.
 *
 * This module is the contract between the ETL (`scripts/etl`, which runs in
 * Node and writes `public/data`) and the runtime (`src/data/dataset.ts`, which
 * runs in the browser and reads it back). Both import these types, so a change
 * to the shape breaks the build on both sides at once rather than at runtime.
 *
 * WHY A BINARY SIDECAR
 * ────────────────────
 * A real universe is ~2-6k contracts x ~200 daily bars x 7 channels. As JSON
 * that is 60-180 MB of decimal text and several seconds of parse. As a
 * Float32Array blob it is 10-30 MB and effectively free to load: one fetch,
 * one `new Float32Array(buffer)`, then typed-array views per contract.
 *
 * So the dataset is three files:
 *
 *   manifest.json   what this dataset is, where it came from, what it covers,
 *                   and — critically — which channels actually carry data.
 *   contracts.json  per-contract metadata plus the offset into the bar blob.
 *   bars.bin        every channel of every contract, back to back.
 *
 * CHANNEL AVAILABILITY IS NOT COSMETIC
 * ────────────────────────────────────
 * The synthetic generator this replaced produced all seven channels for every
 * contract because it invented them. Real venues do not. Polymarket's public
 * price history is mid only — no resting depth, no open interest. Kalshi
 * candlesticks carry bid/ask and volume but no order-book depth either.
 *
 * Silently zero-filling a missing channel would hand the model a constant
 * column and quietly poison any feature built on it (`depth_imb` becomes 0
 * everywhere, `vol_turn` divides by 1, `oi_delta` is 0). So the manifest
 * records, per venue, which channels are real, `Channels` is the enumeration
 * both sides agree on, and the feature library disables anything whose inputs
 * the loaded dataset does not actually have. A feature the data cannot support
 * is greyed out with the reason, not offered and then fed zeros.
 */

/** Bar channels, in the order they are laid out in `bars.bin`. */
export const CHANNELS = [
  "p",
  "bid",
  "ask",
  "volume",
  "openInterest",
  "yesDepth",
  "noDepth",
] as const;

export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_COUNT = CHANNELS.length;

/** Human copy for the "this feature needs data you don't have" notices. */
export const CHANNEL_LABELS: Record<Channel, string> = {
  p: "mid price",
  bid: "best bid",
  ask: "best ask",
  volume: "traded volume",
  openInterest: "open interest",
  yesDepth: "resting YES depth",
  noDepth: "resting NO depth",
};

/**
 * One contract as stored in `contracts.json`.
 *
 * `barOffset` is a bar index, not a byte offset: channel `k` of bar `t` of this
 * contract lives at `bars[(barOffset + t) * CHANNEL_COUNT + k]`.
 */
export interface StoredContract {
  id: string;
  venue: string;
  category: string;
  title: string;
  ticker: string;
  /** Quoted liquidity at collection time, in USD. */
  liquidity: number;
  /** Lifetime traded volume, in USD. */
  volume: number;
  /** Global day index of the first bar. */
  listDay: number;
  /** Global day index of the last bar. Settlement for a resolved contract. */
  settleDay: number;
  /** Number of bars. Real contracts have wildly different lifetimes. */
  bars: number;
  /** Index of this contract's first bar inside `bars.bin`. */
  barOffset: number;
  /** null while the contract is still open. */
  resolvesYes: boolean | null;
  /** Venue-native identifier, kept so a row can be traced back to source. */
  sourceId: string;
  /** ISO date the contract was listed, for display and date-range filters. */
  listDate: string;
  /** ISO date of settlement (or expected settlement, if still open). */
  settleDate: string;
}

/** Which channels a given venue's adapter actually populated. */
export interface VenueCoverage {
  venue: string;
  contracts: number;
  /** Channels carrying real observations for this venue. */
  channels: Channel[];
}

export interface DatasetManifest {
  /** Bumped when the layout changes so a stale dataset fails loudly. */
  formatVersion: 1;
  /** ISO timestamp the ETL produced this dataset. */
  builtAt: string;
  /** Which ETL sources contributed, for attribution and reproducibility. */
  sources: {
    name: string;
    url: string;
    license: string;
    contracts: number;
  }[];
  /**
   * Day 0 of the global day index, as an ISO date. Every `listDay` /
   * `settleDay` is an offset in whole days from here.
   */
  epochDate: string;
  /** Global day index of the most recent bar in the dataset. */
  today: number;
  /** ISO date corresponding to `today`. */
  todayDate: string;
  venues: string[];
  categories: string[];
  coverage: VenueCoverage[];
  contractCount: number;
  /** Total bars across all contracts; `bars.bin` is this * 7 * 4 bytes. */
  barCount: number;
  settledCount: number;
  openCount: number;
  /** Realised YES rate across settled contracts. Sanity check on the import. */
  yesRate: number;
}

/** Channels every venue in the dataset has, i.e. what is safe to rely on. */
export function commonChannels(m: DatasetManifest): Channel[] {
  if (m.coverage.length === 0) return [];
  return CHANNELS.filter((ch) => m.coverage.every((c) => c.channels.includes(ch)));
}

/** Channels at least one venue has. */
export function anyChannels(m: DatasetManifest): Channel[] {
  return CHANNELS.filter((ch) => m.coverage.some((c) => c.channels.includes(ch)));
}

export const MANIFEST_PATH = "data/manifest.json";
export const CONTRACTS_PATH = "data/contracts.json";
export const BARS_PATH = "data/bars.bin";
