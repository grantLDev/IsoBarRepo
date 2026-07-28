export const BRAND = "ISOBAR";

export const NAV_ITEMS = [
  { label: "How it works", href: "#how" },
  { label: "Features",     href: "#features" },
  { label: "Backtesting",  href: "#backtest" },
  { label: "Pricing",      href: "#pricing" },
  { label: "FAQ",          href: "#faq" },
] as const;

/**
 * Venues and categories are NOT constants any more.
 *
 * They used to be, because the data was generated from a fixed list of twelve
 * seed contracts. Real venues label things however they like — Polymarket's
 * Gamma API alone returns ten-odd categories including a large `other` bucket
 * — so the live values come from the loaded dataset's manifest via
 * `useDatasetMeta()`. Hard-coding them here would silently hide every category
 * the list did not anticipate.
 */

/** Display copy for the category slugs the venues emit. */
export const CATEGORY_LABELS: Record<string, string> = {
  economics: "Economics",
  weather: "Weather",
  politics: "Politics",
  geopolitics: "Geopolitics",
  sports: "Sports",
  crypto: "Crypto",
  corporate: "Corporate",
  science_tech: "Science & tech",
  entertainment: "Entertainment",
  pop_culture: "Pop culture",
  other: "Other",
};

export const categoryLabel = (slug: string): string =>
  CATEGORY_LABELS[slug] ??
  slug.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());

/** The no-code feature library. `key` is used by the compute engine. */
export const FEATURE_LIBRARY = [
  { key: "mom_1d",     name: "1-day momentum",        group: "Price",     desc: "Change in mid price over the last 24 hours.",                  params: [] },
  { key: "mom_7d",     name: "7-day momentum",        group: "Price",     desc: "Change in mid price over the last 7 days.",                    params: [] },
  { key: "zscore",     name: "Price z-score",         group: "Price",     desc: "Distance of mid price from its rolling mean, in std devs.",    params: [{ key: "window", label: "Window (days)", min: 5, max: 90, step: 1, default: 30 }] },
  { key: "vol_rlz",    name: "Realized volatility",   group: "Price",     desc: "Standard deviation of daily price changes.",                   params: [{ key: "window", label: "Window (days)", min: 5, max: 90, step: 1, default: 20 }] },
  { key: "spread",     name: "Bid-ask spread",        group: "Micro",     desc: "Ask minus bid, in cents.",                                     params: [] },
  { key: "depth_imb",  name: "Depth imbalance",       group: "Micro",     desc: "Resting YES size minus NO size, normalized.",                  params: [] },
  { key: "vol_turn",   name: "Volume turnover",       group: "Micro",     desc: "Contracts traded today divided by open interest.",             params: [] },
  { key: "oi_delta",   name: "Open interest change",  group: "Micro",     desc: "Day-over-day change in open interest, normalized.",            params: [] },
  { key: "tte",        name: "Time to resolution",    group: "Structure", desc: "Days remaining until the contract settles.",                   params: [] },
  { key: "prior",      name: "Category base rate",    group: "Structure", desc: "Historical YES rate for contracts in this category.",          params: [] },
  { key: "cross_ven",  name: "Cross-venue basis",     group: "Structure", desc: "Price difference against the same contract on the other venue.", params: [] },
  { key: "fav_long",   name: "Favorite-longshot skew",group: "Structure", desc: "Signed distance of price from 0.50.",                          params: [] },
] as const;

export const ALGORITHMS = [
  {
    key: "logit",
    name: "Logistic regression",
    tagline: "Fast, transparent, hard to overfit.",
    desc: "Fits a straight-line relationship between your features and the odds of YES. Start here.",
    params: [
      { key: "l2",     label: "Regularization (L2)", min: 0,   max: 2,    step: 0.05, default: 0.35 },
      { key: "epochs", label: "Training passes",     min: 100, max: 3000, step: 100,  default: 900 },
      { key: "lr",     label: "Learning rate",       min: 0.01,max: 1,    step: 0.01, default: 0.25 },
    ],
  },
  {
    key: "stumps",
    name: "Gradient-boosted stumps",
    tagline: "Catches curves and thresholds.",
    desc: "Stacks hundreds of one-question decision rules. Stronger on nonlinear signals, slower, easier to overfit.",
    params: [
      { key: "rounds", label: "Boosting rounds",  min: 20,   max: 600, step: 20,   default: 220 },
      { key: "shrink", label: "Shrinkage",        min: 0.01, max: 0.5, step: 0.01, default: 0.08 },
      { key: "subsam", label: "Row subsample",    min: 0.4,  max: 1,   step: 0.05, default: 0.8 },
    ],
  },
] as const;

export const TARGETS = [
  { key: "resolves_yes", name: "Contract resolves YES",   desc: "Classic. Predict the final settlement." },
  { key: "beats_market", name: "Price rises from here",   desc: "Predict direction over your holding period, not the outcome." },
  { key: "mispriced",    name: "Market is mispriced",     desc: "Predict whether today's price is off by more than your threshold." },
] as const;

/**
 * THE COST AND SIZING MODEL.
 *
 * Every one of these used to be a module-level constant in `backtest.ts`, which
 * meant the single most consequential set of choices in the product — what
 * counts as an edge, how big to bet it, what a fill costs — was the one thing a
 * user could not change. Two strategies that differ only in edge threshold are
 * genuinely different strategies, and a backtester that pins it at 4c is
 * answering a question the user did not ask.
 *
 * `spreadMode` exists because of what the free data actually contains. Kalshi
 * publishes a historical bid/ask, so fills there can cross a real measured
 * book. Polymarket does not publish one at any price, so a fill on those
 * contracts has to assume a spread. Rather than hide that behind a plausible
 * default, it is a visible setting: `book` uses the real touch wherever the
 * venue provides it and falls back to `assumedSpread` where it does not, and
 * the report states which contracts were priced which way.
 */
export const COST_PARAMS = [
  {
    key: "edgeThreshold",
    label: "Edge threshold",
    min: 0.005, max: 0.25, step: 0.005, default: 0.04,
    unit: "prob",
    desc: "Minimum model-vs-market disagreement before a trade fires. Raise it to trade less and better.",
  },
  {
    key: "kellyFraction",
    label: "Kelly fraction",
    min: 0.05, max: 1, step: 0.05, default: 0.25,
    unit: "x",
    desc: "Share of full Kelly to bet. Full Kelly maximises growth and is far too volatile to hold.",
  },
  {
    key: "feeRate",
    label: "Fee rate",
    min: 0, max: 0.05, step: 0.001, default: 0.01,
    unit: "rate",
    desc: "Charged as rate x size x p x (1-p) x 2, the shape both venues use.",
  },
  {
    key: "assumedSpread",
    label: "Assumed spread",
    min: 0, max: 0.1, step: 0.002, default: 0.02,
    unit: "prob",
    desc: "Applied only where the venue publishes no historical book.",
  },
  {
    key: "slippage",
    label: "Slippage",
    min: 0, max: 0.05, step: 0.001, default: 0,
    unit: "prob",
    desc: "Extra adverse price per fill, on top of crossing the spread.",
  },
  {
    key: "startBankroll",
    label: "Starting bankroll",
    min: 1000, max: 250_000, step: 1000, default: 10_000,
    unit: "usd",
    desc: "Also the denominator for every return figure in the report.",
  },
  {
    key: "maxPositionPct",
    label: "Max position",
    min: 0.01, max: 1, step: 0.01, default: 0.05,
    unit: "pct",
    desc: "Hard cap on any single position, as a share of bankroll.",
  },
  {
    key: "minTradeSize",
    label: "Min trade size",
    min: 0, max: 500, step: 5, default: 5,
    unit: "usd",
    desc: "Signals sizing below this are dropped rather than filled tiny.",
  },
  {
    key: "maxConcurrent",
    label: "Max open positions",
    min: 1, max: 200, step: 1, default: 40,
    unit: "count",
    desc: "Cap on simultaneous open positions. Bites in wide universes.",
  },
] as const;

export type CostKey = (typeof COST_PARAMS)[number]["key"];

export type CostModel = Record<CostKey, number> & {
  spreadMode: "book" | "assumed";
  /** Drop test-fold contracts from the train fold. Off is a leak; see backtest.ts. */
  purgeOverlap: boolean;
  /** Rows fitted per fold, by even stride. Trades fidelity for speed. */
  maxTrainRows: number;
  /** `mispriced` target: how far off counts as mispriced. */
  mispricedThreshold: number;
};

export const DEFAULT_COSTS: CostModel = {
  ...(Object.fromEntries(COST_PARAMS.map((p) => [p.key, p.default])) as Record<CostKey, number>),
  spreadMode: "book",
  purgeOverlap: true,
  maxTrainRows: 6000,
  mispricedThreshold: 0.05,
};

export const PRICING = [
  {
    key: "observer", name: "Observer", price: 0, cadence: "forever",
    blurb: "Learn the shape of the problem.",
    features: ["3 saved models", "12 months of contract history", "Daily bars", "Paper trading only", "Community feature library"],
    cta: "Start free", featured: false,
  },
  {
    key: "operator", name: "Operator", price: 49, cadence: "per month",
    blurb: "Run real strategies on real size.",
    features: ["Unlimited models", "Full contract history since 2021", "1-minute bars + full order book", "Walk-forward validation", "Live venue keys, 3 deployments", "Fill-quality reports"],
    cta: "Start 14-day trial", featured: true,
  },
  {
    key: "syndicate", name: "Syndicate", price: 199, cadence: "per month",
    blurb: "Build features nobody else has.",
    features: ["Everything in Operator", "Custom feature scripting", "10 concurrent deployments", "Raw data export + REST API", "Cross-venue arbitrage scanner", "Priority research desk"],
    cta: "Talk to us", featured: false,
  },
] as const;

export const FAQ_ITEMS = [
  { q: "Do I need to know how to code?",
    a: "No. You pick features from a library, drag them into a model, choose an algorithm, and press Train. The Syndicate plan adds a scripting panel if you outgrow the library — but nothing in the core product requires it." },
  { q: "Where does the historical data come from?",
    a: "The free public read APIs at Kalshi and Polymarket, fetched by `npm run data:fetch` and stored locally as daily bars from listing to settlement. Kalshi publishes a historical bid/ask, so fills on those contracts cross a real measured book; Polymarket publishes mid prices only, so fills there use a spread you set explicitly and the report says which is which. Nothing is simulated — if you have not fetched a dataset, the app refuses to run rather than inventing one." },
  { q: "What stops me from overfitting?",
    a: "The backtester refuses to score a model on data it was trained on. Every run is walk-forward: fit on a window, test on the window after it, roll forward, repeat. You see the out-of-sample curve, and you see how much worse it is than the in-sample one." },
  { q: "Can a model actually beat these markets?",
    a: "Sometimes. Prediction markets are thin, and thin markets stay wrong longer than liquid ones. But fees and spreads are wide, so a model needs a real edge to survive contact with a fill. The backtester charges you both." },
  { q: "Does ISOBAR place trades for me?",
    a: "Only if you deploy a model and connect a venue key, and only within the position limits you set. Every deployment has a kill switch on the same screen. Paper mode is the default and costs nothing." },
  { q: "What happens to my models if I cancel?",
    a: "They stay in your workspace, read-only, and you can export every model definition and backtest report as JSON at any time. We do not hold your work hostage." },
] as const;

/* ── Derived types used across the build ────────────────────────── */

/** Both are open sets now, populated from the loaded dataset's manifest. */
export type Venue = string;
export type Category = string;
export type FeatureKey = (typeof FEATURE_LIBRARY)[number]["key"];
export type AlgorithmKey = (typeof ALGORITHMS)[number]["key"];
export type TargetKey = (typeof TARGETS)[number]["key"];

export const FEATURE_BY_KEY: Record<string, (typeof FEATURE_LIBRARY)[number]> =
  Object.fromEntries(FEATURE_LIBRARY.map((f) => [f.key, f]));

export const ALGORITHM_BY_KEY: Record<string, (typeof ALGORITHMS)[number]> =
  Object.fromEntries(ALGORITHMS.map((a) => [a.key, a]));

export const TARGET_BY_KEY: Record<string, (typeof TARGETS)[number]> =
  Object.fromEntries(TARGETS.map((t) => [t.key, t]));

export const FEATURE_GROUPS = ["Price", "Micro", "Structure"] as const;
