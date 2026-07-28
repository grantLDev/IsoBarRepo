export const BRAND = "ISOBAR";

export const NAV_ITEMS = [
  { label: "How it works", href: "#how" },
  { label: "Features",     href: "#features" },
  { label: "Backtesting",  href: "#backtest" },
  { label: "Pricing",      href: "#pricing" },
  { label: "FAQ",          href: "#faq" },
] as const;

export const VENUES = ["Kalshi", "Polymarket"] as const;

export const CATEGORIES = [
  "Economics", "Weather", "Politics", "Sports", "Crypto", "Corporate",
] as const;

/** Contracts the synthetic data layer will generate. id is stable. */
export const MARKET_SEEDS = [
  { id: "CPI-YOY-ABOVE-3",   venue: "Kalshi",     category: "Economics", title: "CPI year-over-year above 3.0%",            ticker: "CPIYOY-3.0",  resolveIn: 22, liquidity: 412_000 },
  { id: "FED-CUT-SEPT",      venue: "Kalshi",     category: "Economics", title: "Fed cuts rates at September meeting",      ticker: "FEDCUT-SEP",  resolveIn: 47, liquidity: 1_240_000 },
  { id: "NFP-ABOVE-150K",    venue: "Kalshi",     category: "Economics", title: "Nonfarm payrolls above 150K",             ticker: "NFP-150",     resolveIn: 9,  liquidity: 288_000 },
  { id: "NYC-HIGH-ABOVE-88", venue: "Kalshi",     category: "Weather",   title: "NYC daily high above 88°F",               ticker: "HIGHNY-88",   resolveIn: 1,  liquidity: 41_000 },
  { id: "ATL-HURRICANE-5",   venue: "Kalshi",     category: "Weather",   title: "Five or more Atlantic hurricanes",        ticker: "HURR-5",      resolveIn: 96, liquidity: 167_000 },
  { id: "SENATE-CONTROL",    venue: "Polymarket", category: "Politics",  title: "Republicans hold the Senate",             ticker: "SEN-GOP",     resolveIn: 131, liquidity: 3_900_000 },
  { id: "UK-ELECTION-CALL",  venue: "Polymarket", category: "Politics",  title: "UK general election called this year",    ticker: "UKGE-CALL",   resolveIn: 74, liquidity: 620_000 },
  { id: "BTC-ABOVE-120K",    venue: "Polymarket", category: "Crypto",    title: "Bitcoin above $120,000 on Dec 31",        ticker: "BTC-120K",    resolveIn: 158, liquidity: 2_100_000 },
  { id: "ETH-FLIP-BTC",      venue: "Polymarket", category: "Crypto",    title: "Ethereum market cap exceeds Bitcoin",     ticker: "ETH-FLIP",    resolveIn: 158, liquidity: 340_000 },
  { id: "OPENAI-IPO-FILE",   venue: "Polymarket", category: "Corporate", title: "OpenAI files for IPO this year",          ticker: "OAI-IPO",     resolveIn: 158, liquidity: 890_000 },
  { id: "PL-TITLE-ARSENAL",  venue: "Polymarket", category: "Sports",    title: "Arsenal win the Premier League",          ticker: "PL-ARS",      resolveIn: 210, liquidity: 1_450_000 },
  { id: "SB-CHAMP-LIONS",    venue: "Kalshi",     category: "Sports",    title: "Detroit Lions win the Super Bowl",        ticker: "SB-DET",      resolveIn: 188, liquidity: 760_000 },
] as const;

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
  { key: "mispriced",    name: "Market is mispriced >5c", desc: "Predict whether today's price is off by more than five cents." },
] as const;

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
    a: "ISOBAR archives every Kalshi and Polymarket contract from listing to settlement — price, order book depth, volume, and open interest, sampled every minute. Contracts that resolved years ago are still in there, which is the point: that is your training set." },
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

export type Venue = (typeof VENUES)[number];
export type Category = (typeof CATEGORIES)[number];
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
