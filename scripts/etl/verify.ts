/**
 * Validate a built dataset.  `npm run data:check`
 *
 * The ETL talks to third-party endpoints whose shape can change without
 * warning, and a subtly corrupt dataset is worse than a missing one: the app
 * will happily train on it and hand back confident numbers. This asserts the
 * invariants the runtime depends on, so a bad import fails here with a
 * specific message rather than three screens later as a wrong Sharpe ratio.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  CHANNELS,
  CHANNEL_COUNT,
  type DatasetManifest,
  type StoredContract,
} from "../../src/data/format.js";

const DIR = process.argv[2] ?? "public/data";

const problems: string[] = [];
const warnings: string[] = [];
const fail = (msg: string) => problems.push(msg);
const warn = (msg: string) => warnings.push(msg);

async function main() {
  let manifest: DatasetManifest;
  let contracts: StoredContract[];
  let bars: Float32Array;

  try {
    manifest = JSON.parse(await readFile(join(DIR, "manifest.json"), "utf8"));
    contracts = JSON.parse(await readFile(join(DIR, "contracts.json"), "utf8"));
    const buf = await readFile(join(DIR, "bars.bin"));
    bars = new Float32Array(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
  } catch (err) {
    console.error(`Could not read a dataset from ${DIR}: ${(err as Error).message}`);
    console.error("Run `npm run data:fetch` first.");
    process.exit(1);
  }

  console.log(`Dataset in ${DIR}`);
  console.log(`  built      ${manifest.builtAt}`);
  console.log(`  calendar   ${manifest.epochDate} .. ${manifest.todayDate}`);
  console.log(`  contracts  ${manifest.contractCount.toLocaleString()}`);
  console.log(`  bars       ${manifest.barCount.toLocaleString()}`);
  console.log(`  settled    ${manifest.settledCount.toLocaleString()} (${(manifest.yesRate * 100).toFixed(1)}% YES)`);
  console.log(`  venues     ${manifest.venues.join(", ")}`);
  console.log(`  categories ${manifest.categories.length}`);
  for (const c of manifest.coverage) {
    console.log(`  ${c.venue}: ${c.contracts} contracts, channels [${c.channels.join(", ")}]`);
  }
  console.log("");

  if (manifest.formatVersion !== 1) {
    fail(`formatVersion is ${manifest.formatVersion}, this build expects 1`);
  }
  if (contracts.length !== manifest.contractCount) {
    fail(`manifest says ${manifest.contractCount} contracts, contracts.json has ${contracts.length}`);
  }
  if (bars.length !== manifest.barCount * CHANNEL_COUNT) {
    fail(
      `bars.bin holds ${bars.length / CHANNEL_COUNT} bars, manifest claims ${manifest.barCount}`,
    );
  }

  // ── per-contract invariants ──
  let cursor = 0;
  const ids = new Set<string>();
  let priceOutOfRange = 0;
  let crossedBooks = 0;
  let badSettle = 0;

  for (const c of contracts) {
    if (ids.has(c.id)) fail(`duplicate contract id ${c.id}`);
    ids.add(c.id);

    // The runtime slices bars.bin by offset; a gap or overlap here silently
    // hands one contract another contract's price history.
    if (c.barOffset !== cursor) {
      fail(`${c.id}: barOffset ${c.barOffset} breaks contiguity (expected ${cursor})`);
    }
    cursor += c.bars;

    if (c.bars < 2) fail(`${c.id}: ${c.bars} bars`);
    if (c.settleDay < c.listDay + c.bars - 1) badSettle++;

    const covered = new Set(
      manifest.coverage.find((v) => v.venue === c.venue)?.channels ?? [],
    );

    for (let t = 0; t < c.bars; t++) {
      const base = (c.barOffset + t) * CHANNEL_COUNT;
      const p = bars[base + CHANNELS.indexOf("p")];
      if (!(p > 0 && p < 1)) priceOutOfRange++;

      if (covered.has("bid") && covered.has("ask")) {
        const bid = bars[base + CHANNELS.indexOf("bid")];
        const ask = bars[base + CHANNELS.indexOf("ask")];
        if (bid > 0 && ask > 0 && bid > ask) crossedBooks++;
      }
    }
  }

  if (priceOutOfRange > 0) fail(`${priceOutOfRange} bars have a price outside (0, 1)`);
  if (crossedBooks > 0) warn(`${crossedBooks} bars have bid > ask`);
  if (badSettle > 0) warn(`${badSettle} contracts settle before their last bar`);

  // ── dataset-level sanity ──
  const settled = contracts.filter((c) => c.resolvesYes !== null);
  if (settled.length < 50) {
    fail(`only ${settled.length} settled contracts — too few to train on. Widen --since or --limit.`);
  }
  if (manifest.yesRate < 0.05 || manifest.yesRate > 0.95) {
    warn(
      `YES rate is ${(manifest.yesRate * 100).toFixed(1)}% — badly imbalanced, most models will just predict the majority`,
    );
  }

  const span = manifest.today;
  if (span < 180) {
    warn(`the dataset spans ${span} days; walk-forward needs train+test to fit inside it`);
  }

  const noBook = manifest.coverage.filter(
    (c) => !c.channels.includes("bid") || !c.channels.includes("ask"),
  );
  for (const c of noBook) {
    warn(
      `${c.venue} has no historical bid/ask; fills on those contracts use the cost model's assumed spread`,
    );
  }

  for (const w of warnings) console.log(`  warn  ${w}`);
  for (const p of problems) console.log(`  FAIL  ${p}`);

  if (problems.length > 0) {
    console.log(`\n${problems.length} problem(s). This dataset should not be trusted.`);
    process.exit(1);
  }
  console.log(`\nOK${warnings.length ? ` (${warnings.length} warning(s))` : ""}.`);
}

main().catch((err) => {
  console.error(`Fatal: ${(err as Error).message}`);
  process.exit(1);
});
