# ISOBAR

A no-code machine learning workbench for prediction markets. Marketing site at `/`, product at `/app/*`. Client-side, no backend, no auth — but it now trains on **real Kalshi and Polymarket history**, fetched from the venues' free public APIs.

```bash
npm install
npm run data:fetch   # REQUIRED — downloads real market history into public/data
npm run dev          # http://localhost:5173
npm run build        # typechecks, then builds to dist/
```

`npm run data:fetch` is not optional. Until it has run there is no data, and the app refuses to start.

## Nothing is simulated

The previous version generated its own market data — a martingale price process with an injected favourite-longshot bias, twelve seed contracts expanded into 675 synthetic settlements. Every price, spread, volume and outcome came out of a seeded RNG, and so did the four models and nine backtest reports the workspace shipped with.

All of it is gone. In its place:

- **Real contracts.** Settled Kalshi and Polymarket markets with their real questions, categories, volumes, listing and settlement dates, and real resolutions.
- **Real price history.** Daily bars from listing to settlement, from Kalshi's candlestick endpoint and Polymarket's CLOB time-series endpoint.
- **An empty workspace.** No seeded models, no seeded runs, no seeded deployments. Every number in the app is one you produced by training on real history.
- **A hard failure.** No dataset means a screen telling you how to get one, not a fallback to generated data. A workbench that silently backtests against a random walk will happily report a 1.6 Sharpe on a strategy that has never touched a real price, and you would have no way to tell.

### Where the data comes from

| Source | What it gives | Cost |
|---|---|---|
| Kalshi public read API | Settled markets, daily OHLC for price **and yes-bid/yes-ask**, volume, open interest | Free, no key |
| Polymarket Gamma + CLOB | Settled markets, resolutions, daily mid-price history | Free, no key |
| `--source local` | Any bulk dump you already have, via configurable CSV column mapping | Depends on the dump |

Free bulk datasets that work with `--source local`:

- [`Jon-Becker/prediction-market-analysis`](https://github.com/Jon-Becker/prediction-market-analysis) — MIT, 36 GiB, the only free dump covering **both** venues.
- [`SII-WANGZJ/Polymarket_data`](https://github.com/SII-WANGZJ/Polymarket_data) — MIT, 1.1B on-chain trades via HuggingFace.
- [`manja316/polymarket-historical-data`](https://github.com/manja316/polymarket-historical-data) — CC-BY-4.0. `markets.csv` (9,550 real markets with resolutions) is free and useful; note the free `prices_sample.csv` is a **single day** of snapshots, has no time depth, and cannot be backtested — the 10.8M-row price history is a paid tier.

```bash
npm run data:fetch -- --help                        # every option
npm run data:fetch -- --source kalshi --limit 400   # fastest path to a usable dataset
npm run data:fetch -- --source local --markets ./dump/markets.csv --prices ./dump/prices.csv
npm run data:check                                  # validate a built dataset
```

### What the free data does not have, and what is done about it

Real venues do not publish everything, and the honest handling of a missing channel is the load-bearing design decision in this rewrite.

**No historical order book on Polymarket.** `prices-history` returns mid only. Gamma's `spread`/`bestBid`/`bestAsk` are a single current snapshot, not a series. Stamping today's spread across every historical bar would produce a fabricated series that sets fill prices and decides whether a strategy looks profitable. So Polymarket contracts carry mid only, fills there use an **explicit, user-set spread assumption**, and the backtest report states how many fills crossed a real book versus an assumed one. Kalshi contracts cross the real measured touch.

**No resting depth anywhere.** Neither venue publishes historical depth for free, so `depth_imb` cannot be computed. The old code would have returned 0 for every row — a dead constant column that the scaler divides by a zero standard deviation. The feature library now reads the manifest's measured channel coverage and **disables features the loaded data cannot support**, naming the missing channel, instead of offering them and quietly feeding them zeros.

**Ragged, holey series.** Contracts have 30 to several hundred bars, not a uniform 540, and real markets skip days. Bars are densified with a distinction that matters: price, bid, ask and open interest carry forward across a quiet day (with no trades, the last price is still the price), while **volume fills with zero**, because forward-filling turnover would invent trading that never happened and inflate `vol_turn` on exactly the illiquid contracts where it matters most.

## Search anything, without code

`Universe` is one query object, edited by one component (`src/components/QueryBuilder.tsx`), used in two places: the market explorer and the model builder's universe step. A search that found something interesting is the same object a model trains on — "Build a model from this query" carries it across intact.

Filterable without code: free text over question/ticker/category, venue, category, settled/open, resolved YES/NO, liquidity range, volume range, settlement date range, minimum history length. Plus **row filters**, which choose which *bars* of a matched contract become training rows rather than which contracts qualify: days to resolution, price band, and sampling stride. Every column in the explorer sorts.

Venue and category lists are read from the loaded dataset's manifest, not a constant, so a dataset containing categories nobody anticipated still exposes all of them.

## Full model customization

Every constant that used to be hardcoded in `backtest.ts` is now part of the model definition, saved with it and printed on its report. Two configurations differing only in edge threshold are two different strategies and deserve two different backtests.

Edge threshold · Kelly fraction · fee rate · assumed spread · slippage · starting bankroll · max position · min trade size · max concurrent positions · spread mode (real book vs assumed everywhere) · fold purging · max train rows per fold · mispricing threshold · holding period.

Fold purging is exposed but flagged, not neutral: with the settlement target every row of a contract shares one label, so disabling it lets the model memorise a contract and read its answer back out. It exists so you can measure how much that flatters a result, and any run with it off is labelled contaminated on the report.

## The model reading

`src/lib/analyze.ts` reads a model definition and writes, in English, what it appears to be trying to do — which relationship it exploits, which regimes suit it, where it should fail, and what is already visibly wrong with it. It sits beside the builder and updates as you change things.

It is deterministic and offline — no API key, no network, no LLM. That is partly because the app is client-side, but mostly because the interesting half is measurement, not prose. "This model will struggle" is worth nothing. This is worth something:

> This model predicts how a contract will actually settle across 583 contracts, by reading how far the price sits from even money, how long is left until settlement and how far price has strayed from its own recent average. Its central assumption is on the favourite-longshot bias — that cheap contracts are systematically overpriced and expensive ones underpriced. The inputs are overwhelmingly structural mispricing signals, so it stands or falls on whether that one effect is present in this universe.
>
> Expect this to work in books that are persistently and systematically wrong in the same direction — thin, retail-heavy contracts where nobody is arbitraging the skew away.
>
> **EDGE CLEARS SPREAD** — The 4.0¢ trigger sits comfortably above the 2.2¢ median spread here.

Every claim traces to a number computed against the real panel or a property of the estimator that is true by construction. It checks sample size, edge threshold against the *measured* median spread, how much of the universe has a real book, label balance, collinearity measured on the actual design matrix, model capacity against row count, fold count, purging, Kelly aggressiveness, and target/feature mismatch.

## Architecture

The data seam is unchanged: everything downstream talks to `getMarkets`, `getHistory`, `getArchive` and `getPanel`.

```
scripts/etl/          Node. Fetches, normalises, writes public/data.
  sources/            One adapter per venue; each reports only what the venue returned.
  build.ts            One calendar, dense bars, measured channel coverage, packing.
  verify.ts           Invariant checks (npm run data:check).
src/data/format.ts    The on-disk contract, imported by BOTH sides.
src/data/dataset.ts   Loads it, de-interleaves the bar blob, holds it in memory.
src/data/provider.ts  The four seam functions + the Universe query.
src/data/DataGate.tsx The hard failure.
```

`bars.bin` is a `Float32Array` blob rather than JSON: a real universe is millions of bar-channels, which is 60–180 MB of decimal text and seconds of parse as JSON, versus one fetch and one typed-array view. It is stored bar-major for writing and de-interleaved once at load into seven dataset-wide channel arrays, so each contract's `series.p` is a contiguous `subarray` view — seven allocations for the whole dataset, and the same indexing the rest of the app already used.

## Notes

- **The route transition is CSS, not framer-motion.** The old `AnimatePresence` fade deadlocked when `navigate()` fired from a timer — which is exactly what the training loop does when the last fold finishes — leaving the backtest report fully rendered, correct, and permanently invisible at `opacity: 0`. A page must never be invisible by default and depend on JavaScript to reveal it.
- The engine changes from the previous build are retained and still documented at their call sites: the Newton leaf for boosting, `edge / (1 - price)` Kelly, per-target edge definitions, as-of category priors rather than leave-one-out (which leaked the label), and contract-level fold purging.
- Bundle is ~877 KB (258 KB gzipped) in one chunk; recharts and framer-motion dominate. Worth code-splitting `/app` from `/`.
- The ETL was verified end to end against real `markets.csv` metadata and a 600-contract fixture: 70,965 sparse observations densified to 104,763 gap-filled bars, with channel coverage correctly measured as `p, bid, ask, volume`. The live API crawl could not be exercised from the development container, whose egress policy allows only `raw.githubusercontent.com`.
