/**
 * Load the real dataset written by `scripts/etl` and hold it in memory.
 *
 * This module replaces the synthetic generator that used to live in
 * `provider.ts`. There is no fallback path: if `public/data` is missing or
 * malformed, loading fails and the app shows instructions instead of inventing
 * a book. A prediction-market workbench that quietly backtests against a random
 * walk is worse than one that refuses to start, because the second kind cannot
 * mislead you about a strategy.
 *
 * MEMORY LAYOUT
 * ─────────────
 * `bars.bin` is bar-major: the seven channels of bar 0, then the seven of bar
 * 1, and so on. That is the right layout for writing, but every consumer in
 * this app reads *along* one channel — `p[t-7]`, a rolling window of `p`, a
 * scan of `volume` — so reading it in place would stride across memory on
 * every access and thrash cache.
 *
 * So it is de-interleaved once at load into seven dataset-wide Float32Arrays,
 * and each contract's `Series` is seven `subarray` views into those. That is
 * seven allocations for the whole dataset rather than seven per contract, no
 * per-contract copying, and `series.p` is a plain contiguous typed array that
 * indexes exactly like the generated one did — so nothing downstream had to
 * learn a new access pattern.
 */

import {
  BARS_PATH,
  CHANNELS,
  CHANNEL_COUNT,
  CONTRACTS_PATH,
  MANIFEST_PATH,
  type Channel,
  type DatasetManifest,
  type StoredContract,
} from "@/data/format";

/** Per-contract views into the dataset-wide channel arrays. */
export interface Series {
  p: Float32Array;
  bid: Float32Array;
  ask: Float32Array;
  volume: Float32Array;
  openInterest: Float32Array;
  yesDepth: Float32Array;
  noDepth: Float32Array;
}

export interface Contract {
  id: string;
  venue: string;
  category: string;
  title: string;
  ticker: string;
  liquidity: number;
  volume: number;
  /** Global day of the first bar. */
  listDay: number;
  /** Global day of settlement. */
  settleDay: number;
  /** Number of bars; unlike the old generator this varies per contract. */
  bars: number;
  /** null while the contract is still open. */
  resolvesYes: boolean | null;
  sourceId: string;
  listDate: string;
  settleDate: string;
  series: Series;
  /**
   * Whether this contract's venue publishes a real historical book. When
   * false the backtester must price fills from the cost model's assumed
   * spread, and the report says so rather than implying it measured one.
   */
  hasBook: boolean;
}

export interface Dataset {
  manifest: DatasetManifest;
  contracts: Contract[];
  byId: Map<string, Contract>;
  /** Channels available from at least one venue. */
  channels: Set<Channel>;
  venueChannels: Map<string, Set<Channel>>;
  epochMs: number;
}

export class DatasetError extends Error {
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = "DatasetError";
  }
}

let dataset: Dataset | null = null;
let inflight: Promise<Dataset> | null = null;

/**
 * The loaded dataset. Throws if called before `loadDataset` has resolved —
 * every screen renders behind the bootstrap gate, so reaching this in an
 * unloaded state is a programming error, not a user-facing condition.
 */
export function getDataset(): Dataset {
  if (!dataset) {
    throw new Error(
      "Dataset accessed before it finished loading. This screen should be behind <DataGate>.",
    );
  }
  return dataset;
}

export const isLoaded = () => dataset !== null;

/** Present so tests and the workspace-reset action can force a re-read. */
export function clearDataset() {
  dataset = null;
  inflight = null;
}

const DAY_MS = 86_400_000;

const NOT_FETCHED = "No market data has been fetched yet.";

async function fetchJson<T>(path: string): Promise<T> {
  const url = `${import.meta.env.BASE_URL}${path}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new DatasetError(
      NOT_FETCHED,
      `${url} returned HTTP ${res.status}. Nothing has been downloaded into public/data yet.`,
    );
  }

  const text = await res.text();

  /**
   * A dev server with SPA fallback answers a missing file with index.html and
   * a 200, so "file not found" arrives looking like a successful fetch of
   * HTML. Without this check the very first thing a new user sees is "the
   * dataset is corrupt", which sends them debugging a file they have not
   * created yet. Sniff the HTML and report the real problem.
   */
  if (/^\s*<(?:!doctype|html)/i.test(text)) {
    throw new DatasetError(
      NOT_FETCHED,
      `${url} returned a web page instead of data, which means the file does not exist and the dev server fell back to index.html.`,
    );
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new DatasetError(
      "The dataset is corrupt.",
      `${url} exists but is not valid JSON. Re-run \`npm run data:fetch\`, then \`npm run data:check\` to validate it.`,
    );
  }
}

export function loadDataset(): Promise<Dataset> {
  if (dataset) return Promise.resolve(dataset);
  // React 18 StrictMode double-invokes effects; without this the 30 MB blob
  // gets fetched and de-interleaved twice on every mount in development.
  if (inflight) return inflight;

  inflight = (async () => {
    const manifest = await fetchJson<DatasetManifest>(MANIFEST_PATH);

    if (manifest.formatVersion !== 1) {
      throw new DatasetError(
        "This dataset was built by a different version of the fetcher.",
        `manifest.formatVersion is ${manifest.formatVersion}; this build reads version 1. Re-run \`npm run data:fetch\`.`,
      );
    }

    const stored = await fetchJson<StoredContract[]>(CONTRACTS_PATH);

    const barsUrl = `${import.meta.env.BASE_URL}${BARS_PATH}`;
    const barsRes = await fetch(barsUrl);
    if (!barsRes.ok) {
      throw new DatasetError(
        "The price history file is missing.",
        `${barsUrl} returned HTTP ${barsRes.status}. Re-run \`npm run data:fetch\`.`,
      );
    }
    const raw = new Float32Array(await barsRes.arrayBuffer());

    const expected = manifest.barCount * CHANNEL_COUNT;
    if (raw.length !== expected) {
      throw new DatasetError(
        "The price history file does not match the manifest.",
        `bars.bin holds ${raw.length} floats, the manifest implies ${expected}. The dataset is inconsistent — re-run \`npm run data:fetch\`.`,
      );
    }

    // ── de-interleave into one contiguous array per channel ──
    const total = manifest.barCount;
    const columns = CHANNELS.map(() => new Float32Array(total));
    for (let bar = 0; bar < total; bar++) {
      const base = bar * CHANNEL_COUNT;
      for (let k = 0; k < CHANNEL_COUNT; k++) columns[k][bar] = raw[base + k];
    }

    const venueChannels = new Map<string, Set<Channel>>();
    for (const cov of manifest.coverage) {
      venueChannels.set(cov.venue, new Set(cov.channels));
    }
    const channels = new Set<Channel>();
    for (const set of venueChannels.values()) for (const ch of set) channels.add(ch);

    const view = (k: number, offset: number, n: number) => columns[k].subarray(offset, offset + n);

    const contracts: Contract[] = stored.map((s) => {
      const chans = venueChannels.get(s.venue);
      return {
        id: s.id,
        venue: s.venue,
        category: s.category,
        title: s.title,
        ticker: s.ticker,
        liquidity: s.liquidity,
        volume: s.volume,
        listDay: s.listDay,
        settleDay: s.settleDay,
        bars: s.bars,
        resolvesYes: s.resolvesYes,
        sourceId: s.sourceId,
        listDate: s.listDate,
        settleDate: s.settleDate,
        hasBook: !!chans?.has("bid") && !!chans?.has("ask"),
        series: {
          p: view(0, s.barOffset, s.bars),
          bid: view(1, s.barOffset, s.bars),
          ask: view(2, s.barOffset, s.bars),
          volume: view(3, s.barOffset, s.bars),
          openInterest: view(4, s.barOffset, s.bars),
          yesDepth: view(5, s.barOffset, s.bars),
          noDepth: view(6, s.barOffset, s.bars),
        },
      };
    });

    dataset = {
      manifest,
      contracts,
      byId: new Map(contracts.map((c) => [c.id, c])),
      channels,
      venueChannels,
      epochMs: Date.parse(`${manifest.epochDate}T00:00:00Z`),
    };
    return dataset;
  })();

  // A failed load must not be cached as "in flight" forever, or the retry
  // button on the error screen would resolve to the same rejection.
  inflight.catch(() => {
    inflight = null;
  });

  return inflight;
}

/* ── Calendar helpers ───────────────────────────────────────────── */

export const dayToMs = (day: number) => getDataset().epochMs + day * DAY_MS;

export const dayToDate = (day: number) =>
  new Date(dayToMs(day)).toISOString().slice(0, 10);

export const dateToDay = (iso: string) =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - getDataset().epochMs) / DAY_MS);

/** Global day index of the most recent bar in the dataset. */
export const today = () => getDataset().manifest.today;
