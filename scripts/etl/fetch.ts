/**
 * ETL entry point.  `npm run data:fetch -- [options]`
 *
 * Pulls real prediction-market history into `public/data`, which is the only
 * thing the app will run against. There is no synthetic fallback: if this has
 * not been run, ISOBAR refuses to start rather than quietly showing you
 * numbers that came out of a random number generator.
 *
 * Examples
 * ────────
 *   npm run data:fetch
 *       Both venues, the default filters. Expect 20-60 minutes: the price
 *       history is one HTTP request per contract and the public endpoints are
 *       rate-limited.
 *
 *   npm run data:fetch -- --source kalshi --limit 400
 *       Kalshi only. Fastest way to a usable dataset, and the only venue whose
 *       free feed carries a historical bid/ask.
 *
 *   npm run data:fetch -- --source local \
 *       --markets ./dump/markets.csv --prices ./dump/prices.csv --venue Polymarket
 *       Ingest a bulk dump you already downloaded. See sources/local.ts.
 */

import { buildDataset } from "./build.js";
import { fetchKalshi } from "./sources/kalshi.js";
import { fetchLocal } from "./sources/local.js";
import { fetchPolymarket } from "./sources/polymarket.js";
import type { FetchParams, SourceResult } from "./types.js";

interface Args {
  source: string;
  limit: number;
  minVolume: number;
  minBars: number;
  since: string;
  out: string;
  markets?: string;
  prices?: string;
  venue: string;
  map?: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = {
    source: "all",
    limit: 900,
    minVolume: 25_000,
    // Below ~30 daily bars a contract cannot support a 30-day rolling window
    // and contributes almost nothing but noise to a walk-forward split.
    minBars: 30,
    since: "2024-01-01",
    out: "public/data",
    venue: "Polymarket",
  };

  for (let i = 0; i < argv.length; i++) {
    const [flag, inlineValue] = argv[i].split("=", 2);
    const value = inlineValue ?? argv[i + 1];
    const consume = () => {
      if (inlineValue === undefined) i++;
      return value;
    };

    switch (flag) {
      case "--source": a.source = consume(); break;
      case "--limit": a.limit = Number(consume()); break;
      case "--min-volume": a.minVolume = Number(consume()); break;
      case "--min-bars": a.minBars = Number(consume()); break;
      case "--since": a.since = consume(); break;
      case "--out": a.out = consume(); break;
      case "--markets": a.markets = consume(); break;
      case "--prices": a.prices = consume(); break;
      case "--venue": a.venue = consume(); break;
      case "--map": a.map = consume(); break;
      case "--help":
      case "-h":
        console.log(HELP);
        process.exit(0);
        break;
      default:
        if (flag.startsWith("-")) {
          console.error(`Unknown option: ${flag}\n`);
          console.log(HELP);
          process.exit(1);
        }
    }
  }
  return a;
}

const HELP = `
ISOBAR data fetcher — pulls real Kalshi / Polymarket history into public/data

  --source <all|polymarket|kalshi|local>   default: all
  --limit <n>          max contracts per source            default: 900
  --min-volume <usd>   skip thinner markets                default: 25000
  --min-bars <n>       skip shorter histories              default: 30
  --since <YYYY-MM-DD> only contracts settling after this  default: 2024-01-01
  --out <dir>          output directory                    default: public/data

local source only:
  --markets <path>     CSV of market metadata (required)
  --prices  <path>     CSV of price history (required)
  --venue   <name>     venue label for these rows          default: Polymarket
  --map     <path>     JSON column-name overrides

Free bulk datasets that work with --source local:
  https://github.com/SII-WANGZJ/Polymarket_data          (MIT, on-chain, HuggingFace)
  https://github.com/Jon-Becker/prediction-market-analysis (MIT, Polymarket + Kalshi)
  https://github.com/manja316/polymarket-historical-data  (CC-BY-4.0, markets.csv is free)
`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const started = Date.now();
  const log = (msg: string) => console.log(msg);

  const params: FetchParams = {
    limit: args.limit,
    minVolume: args.minVolume,
    minBars: args.minBars,
    since: args.since,
    log,
  };

  log(`ISOBAR data fetch — source=${args.source} limit=${args.limit} since=${args.since}\n`);

  const results: SourceResult[] = [];
  const failures: string[] = [];

  /**
   * One venue being unreachable should not throw away the other's crawl,
   * which may have taken half an hour. Failures are collected and reported at
   * the end; the run only aborts if nothing at all came back.
   */
  const run = async (name: string, fn: () => Promise<SourceResult>) => {
    try {
      results.push(await fn());
    } catch (err) {
      const msg = (err as Error).message;
      failures.push(`${name}: ${msg}`);
      log(`\n!! ${name} failed: ${msg}\n`);
    }
  };

  if (args.source === "all" || args.source === "polymarket") {
    await run("polymarket", () => fetchPolymarket(params));
  }
  if (args.source === "all" || args.source === "kalshi") {
    await run("kalshi", () => fetchKalshi(params));
  }
  if (args.source === "local") {
    if (!args.markets || !args.prices) {
      console.error("--source local requires --markets and --prices\n");
      console.log(HELP);
      process.exit(1);
    }
    await run("local", () =>
      fetchLocal(params, {
        marketsPath: args.markets!,
        pricesPath: args.prices!,
        venue: args.venue,
        mapPath: args.map,
      }),
    );
  }

  const total = results.reduce((n, r) => n + r.contracts.length, 0);
  if (total === 0) {
    console.error("\nNo contracts collected. Nothing was written.");
    for (const f of failures) console.error(`  - ${f}`);
    console.error(
      "\nIf the network is blocked here, download a bulk dump and use --source local (see --help).",
    );
    process.exit(1);
  }

  log("");
  await buildDataset(results, { outDir: args.out, log });

  if (failures.length > 0) {
    log("\nCompleted with partial failures:");
    for (const f of failures) log(`  - ${f}`);
  }
  log(`\nDone in ${((Date.now() - started) / 1000).toFixed(0)}s. Run \`npm run dev\`.`);
}

main().catch((err) => {
  console.error(`\nFatal: ${(err as Error).message}`);
  process.exit(1);
});
