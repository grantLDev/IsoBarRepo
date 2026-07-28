/**
 * The intermediate shape every source normalises into.
 *
 * A source adapter's whole job is to turn one venue's idiosyncratic API into a
 * list of `SourceContract`. `build.ts` then does the parts that must be
 * identical across venues — the global day index, bar alignment, gap filling,
 * and packing — so that no adapter can accidentally invent its own calendar.
 *
 * The rule adapters must follow: **only report what the venue actually
 * returned.** Leave an optional channel `undefined` rather than filling it with
 * a plausible number. `build.ts` records which channels came back populated and
 * the app disables the features that would otherwise be fed zeros. A guess made
 * here is indistinguishable from data by the time it reaches a backtest.
 */

/** One daily observation. Only `date` and `p` are mandatory. */
export interface Observation {
  /** ISO date, UTC, `YYYY-MM-DD`. One observation per contract per day. */
  date: string;
  /** Mid / last price for YES, in probability units [0, 1]. */
  p: number;
  bid?: number;
  ask?: number;
  /** USD traded that day. */
  volume?: number;
  /** USD of open interest at the close of that day. */
  openInterest?: number;
  yesDepth?: number;
  noDepth?: number;
}

export interface SourceContract {
  /** Unique within the dataset. Adapters prefix with the venue. */
  id: string;
  /** Identifier in the venue's own namespace, for traceability. */
  sourceId: string;
  venue: string;
  category: string;
  title: string;
  ticker: string;
  liquidity: number;
  volume: number;
  /** null if the contract has not settled. */
  resolvesYes: boolean | null;
  /** ISO date the contract is expected to settle (or did). */
  settleDate: string;
  /** Ascending by date, deduplicated. `build.ts` re-sorts defensively anyway. */
  observations: Observation[];
}

export interface SourceResult {
  name: string;
  url: string;
  license: string;
  contracts: SourceContract[];
}

export interface FetchParams {
  /** Upper bound on contracts to pull from this source. */
  limit: number;
  /** Skip contracts with lifetime volume below this, in USD. */
  minVolume: number;
  /** Drop contracts with fewer than this many daily bars — too short to model. */
  minBars: number;
  /** Only contracts settling on or after this ISO date. */
  since: string;
  log: (msg: string) => void;
}
