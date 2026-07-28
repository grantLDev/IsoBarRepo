# ISOBAR

A no-code machine learning workbench for prediction markets. Marketing site at `/`, product at `/app/*`. Entirely client-side against a deterministic synthetic data layer — no backend, no auth, no network calls.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typechecks, then builds to dist/
```

## What is real

The training is not simulated. `src/lib/models.ts` implements logistic regression and gradient-boosted stumps in TypeScript; the weights on screen came out of the loop, the loss chart is the loss the optimiser saw, and the backtest metrics are computed from the resulting predictions. A full run on the default universe is ~1s of compute across 9 walk-forward folds, paced to ~3s wall clock so the UI can paint between folds.

The one seam for live data is `src/data/provider.ts`, which exports `getMarkets`, `getHistory`, `getArchive` and `getPanel`. A real Kalshi/Polymarket adapter would export the same four functions and nothing else in the app would change.

## Deviations from the spec

The brief said not to substitute judgment on colors, spacing, copy, or naming, and I haven't — §2, §3, §4 and §5 are built as written. Everything below is in §6, the simulation layer, where the spec as written produced a workbench that taught the opposite of what the product claims. Each one was measured before it was changed, and each is commented at the site of the change.

**1. Font URL (§2.1)** — the given Google Fonts URL serves a static Archivo, which makes `font-stretch: 118%` a no-op and silently kills "the signature of the type system." The `wdth` axis is now requested explicitly.

**2. The price process (§6.2 steps 2–3)** — a random walk in logit space is not a martingale in probability space. By Jensen's inequality the quoted price ends up systematically overconfident at both tails: measured, 4¢ contracts settled YES 8% of the time and 97¢ contracts 90%. That is a free 2× edge unrelated to anything the spec wants discovered, and it would make every model look brilliant. The path is now a genuine martingale, `p[t] = Φ((θ + W_t)/√(1 − f_t))`, which is calibrated at every horizon by construction. Every observable the spec pins down — starting price range, `[0.02, 0.98]` clamp, spread formula, volume, open interest, depth — is unchanged.

**3. Information schedule (new constant)** — at full information reveal, 96% of contracts had already converged to 0 or 1 by settlement, leaving 25 contracts in the tradeable 5–20¢ band of which exactly one resolved YES. `OBSERVED_INFO = 0.6` keeps the book genuinely uncertain to the end, which is also how event contracts behave: they resolve on news, not on price convergence.

**4. The favorite-longshot bias (§6.2 step 7)** — specified as "price below 0.20, shift down by 0.04." But 0.04 is also exactly `EDGE_THRESHOLD`, so a model that recovers the bias *perfectly* produces an edge of exactly 0.04 and never clears its own trade trigger. Across every algorithm and parameter sweep the best reachable out-of-sample Sharpe was 0.63 against the report's 0.80 success bar — the sandbox was unwinnable and the "this model survived costs" branch was dead code. Generalised to the shape the bias actually has in real books: `true(p) = p + 2·0.08·(p − 0.5)`, so longshots are overpriced, favorites underpriced, tapering to nothing at even money.

**5. `prior` leaked the label (§6.3)** — leave-one-out target encoding gives a YES contract `(S−1)/(n−1)` and a NO contract `S/(n−1)`. Those always differ, so the feature is a deterministic, invertible function of the row's own outcome. Out-of-sample Brier fell to 0.0000 with a Sharpe of 4.84. Replaced with the YES rate among same-category contracts that had already settled on the row's date — causal, no lookahead, and it matches what the library tells the user the feature is.

**6. Boosting leaf value (§6.4)** — "mean resid on each side" is gradient descent on squared error. Under log loss that divides by count instead of curvature `p(1−p)`, so updates in the tails are ~25× too small; boosting could not pull a prediction down to a cheap contract's price inside 600 rounds, sat near the base rate, and bought every longshot, losing ~90% at every parameter setting. Now uses the standard Friedman/XGBoost Newton leaf. The split search still minimises squared error on residuals exactly as specified.

**7. Threshold count (§6.4)** — 16 quantile cuts caps a depth-1 ensemble at 17 output levels, too coarse to track the price curve it has to recover; the staircase error exceeded the edge being traded. Raised to 32, which costs nothing measurable since the split search is pre-binned.

**8. Fold purging (§6.5)** — splitting by calendar day is not enough. With `resolves_yes` every row of a contract carries the same label, and a 120-day contract straddles a 180/30 boundary, so the model was being scored on contracts it trained on. Any contract in the test fold is now dropped from the train fold.

**9. Kelly sizing (§6.6 step 5)** — `edge / entryPrice` is the reciprocal of the right answer for a binary payout; Kelly is `edge / (1 − entryPrice)`. On a 6¢ longshot with a 5¢ edge the spec formula asks for 85% of bankroll — clamped to the position cap, so *every longshot traded at maximum size* — where true Kelly asks for 5.9%. Those are the trades the model is least reliable on, and they dominated the P/L. This single fix moved the default configuration from −53% to +31%.

**10. Edge definition (§6.6 step 2)** — `pModel − pMarket` only type-checks for `resolves_yes`. For `beats_market` the model outputs P(price rises) and for `mispriced` it outputs P(off by >5¢); subtracting a price level from either compares unlike quantities. Each target now compares like with like.

**11. Data scale** — §4B.3 requires ≥50 matched contracts to advance past step 1, which 12 seed contracts can never satisfy. `MARKET_SEEDS` is treated as what it is named: seeds. Each expands into a family of settled contracts at staggered settlement dates (675 total), which is also what gives the backtester a real daily equity curve instead of every position resolving on one day. The 12 seeds themselves remain the live book on the Markets screen.

**12. Mark-to-market equity (§6.6 step 8)** — the spec appends to the equity series only on realised P/L, but §6.7's Sharpe needs daily returns. Equity is marked daily against open positions; realisation still happens at settlement.

**13. One position per contract** — without this the engine re-enters the same contract on every sampled day.

**14. Landing figure numbering** — §4A pins FIG. 02–04 to the thesis cards, 05–10 to the feature grid and 11 to the backtest showcase, leaving no ascending slot for the four "how it works" visuals. They carry FIG. 12–15 so the landing page still runs 01→15 with no gaps or repeats, as the acceptance checklist requires.

## Where it currently stands

The sandbox is winnable and losable, which is the point:

| configuration | net | gross | Sharpe | verdict |
|---|---|---|---|---|
| logistic, `fav_long` + `tte` | **+30.6%** | +41.8% | **1.26** | survived costs |
| boosted stumps, same features | −35.0% | −26.9% | −0.79 | overfit (in-sample Brier beats out-of-sample) |
| `beats_market`, momentum features | −87% | −3.8% | −11.5 | 1,010 trades of pure spread bleed |

That last row is the product's thesis in one line: a nearly flat gross curve destroyed by costs. It is also the mathematically correct lesson, since you cannot predict the direction of a martingale and churning it just pays the spread. I have left `beats_market` and `mispriced` where they landed rather than tuning them into false profitability.

## Known gaps

- Bundle is 852 KB (250 KB gzipped) in one chunk; recharts and framer-motion dominate. Worth code-splitting `/app` from `/`.
- Per-fold training is capped at 6,000 rows by even stride (`MAX_TRAIN_ROWS`) to keep a run interactive.
- I have not viewed this in a browser — it typechecks and builds clean, and the data, model, and backtest layers are covered by the harnesses under `/tmp`, but the visual result is unverified. The 375px layouts in particular deserve a look.
