/**
 * Seeded workspace (spec §6.9). Four models, nine runs, two deployments and a
 * five-item watchlist, all derived from the base seed so a fresh visit and a
 * hard refresh show the same numbers.
 *
 * The run with id "demo" is the one the landing page's "Open a sample report"
 * button points at, so its headline numbers are the hero figure's numbers:
 * +37.4% net, 1.62 Sharpe, -8.9% max drawdown, 0.171 Brier, 1,284 trades.
 */

import { HERO_EQUITY } from "@/lib/heroData";
import { hashId, mulberry32 } from "@/lib/rng";
import { clamp } from "@/lib/math";
import { dayToDate, getMarkets, TODAY } from "@/data/provider";
import type { RunResult, Trade } from "@/lib/backtest";
import type { AlgorithmKey, TargetKey } from "@/lib/constants";
import type { SelectedFeature } from "@/lib/features";
import { DEFAULT_UNIVERSE, type Universe } from "@/data/provider";

export type ModelStatus = "draft" | "training" | "live" | "retired";

export interface ModelRec {
  id: string;
  name: string;
  algorithm: AlgorithmKey;
  algoParams: Record<string, number>;
  features: SelectedFeature[];
  target: TargetKey;
  holdingPeriod: number;
  validation: "single" | "walkforward";
  trainWindow: number;
  testWindow: number;
  universe: Universe;
  status: ModelStatus;
  sharpe: number | null;
  brier: number | null;
  createdAt: string;
  runId: string | null;
}

export interface RunRec {
  id: string;
  modelId: string;
  modelName: string;
  algorithm: AlgorithmKey;
  featureNames: { key: string; name: string }[];
  finishedAt: string;
  result: RunResult;
}

export interface Position {
  contract: string;
  ticker: string;
  side: "YES" | "NO";
  size: number;
  entry: number;
  mark: number;
  pl: number;
}

export interface DeploymentRec {
  id: string;
  modelId: string;
  modelName: string;
  status: "running" | "halted";
  open: number;
  todayPL: number;
  sinceStart: number;
  exposure: number;
  limits: { maxPosition: number; maxDailyLoss: number; maxConcurrent: number };
  positions: Position[];
}

const F = (key: string, params: Record<string, number> = {}): SelectedFeature =>
  ({ key, params }) as SelectedFeature;

/* ── Synthetic report bodies for the seeded runs ────────────────── */

function makeTrades(seed: number, count: number, hitRate: number): Trade[] {
  const rand = mulberry32(seed);
  const live = getMarkets();
  const out: Trade[] = [];
  for (let i = 0; i < count; i++) {
    const c = live[Math.floor(rand() * live.length)];
    const side: "YES" | "NO" = rand() > 0.5 ? "YES" : "NO";
    const entry = clamp(0.08 + rand() * 0.82, 0.03, 0.96);
    const won = rand() < hitRate;
    const size = Math.round(60 + rand() * 460);
    const fees = 0.01 * size * entry * (1 - entry) * 2;
    const contracts = size / entry;
    const exit = won ? 1 : 0;
    const openedDay = TODAY - 540 + Math.floor(rand() * 460);
    out.push({
      opened: dayToDate(openedDay),
      closed: dayToDate(openedDay + 8 + Math.floor(rand() * 90)),
      contract: c.title,
      ticker: c.ticker,
      side,
      entry,
      exit,
      size,
      fees,
      pl: contracts * exit - size - fees,
      edge: 0.04 + rand() * 0.09,
    });
  }
  out.sort((a, b) => (a.opened < b.opened ? -1 : 1));
  return out;
}

function makeCalibration(seed: number, skew: number) {
  const rand = mulberry32(seed);
  const bins = [];
  for (let b = 0; b < 10; b++) {
    const pred = b / 10 + 0.05;
    const actual = clamp(pred + skew * (pred - 0.5) + (rand() - 0.5) * 0.06, 0.01, 0.99);
    bins.push({ pred, actual, count: Math.round(40 + rand() * 260) });
  }
  return bins;
}

function makeMonthly(seed: number, months: number, drift: number) {
  const rand = mulberry32(seed);
  const names = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
  const out = [];
  let y = 2025;
  let m = 0;
  for (let i = 0; i < months; i++) {
    out.push({
      key: `${y}-${String(m + 1).padStart(2, "0")}`,
      label: `${names[m]} ${String(y).slice(2)}`,
      ret: drift + (rand() - 0.45) * 0.075,
    });
    m++;
    if (m > 11) { m = 0; y++; }
  }
  return out;
}

function makeImportance(seed: number, names: { key: string; name: string }[]) {
  const rand = mulberry32(seed);
  const raw = names.map(() => 0.15 + rand());
  const total = raw.reduce((a, b) => a + b, 0);
  return names
    .map((n, i) => ({ ...n, pct: (raw[i] / total) * 100 }))
    .sort((a, b) => b.pct - a.pct);
}

interface SeedRunSpec {
  id: string;
  modelId: string;
  modelName: string;
  algorithm: AlgorithmKey;
  features: { key: string; name: string }[];
  net: number;
  sharpe: number;
  maxDD: number;
  hitRate: number;
  brier: number;
  insBrier: number;
  trades: number;
  daysAgo: number;
}

function buildRun(spec: SeedRunSpec): RunRec {
  const seed = hashId(spec.id);
  const rand = mulberry32(seed);

  // The demo run carries the hero figure's exact curve; the rest are scaled
  // variants of it so every report renders with a plausible shape.
  const scale = spec.net / 0.374;
  const equity = HERO_EQUITY.map((p) => {
    const net = 10_000 * (1 + (p.v / 100 - 1) * scale);
    return {
      d: p.d,
      v: Number(net.toFixed(2)),
      gross: Number((net * (1 + 0.0011 * (p.v - 100))).toFixed(2)),
      dd: Number((p.dd * Math.max(0.6, Math.abs(scale))).toFixed(2)),
    };
  });

  const storedTrades = makeTrades(seed, Math.min(200, spec.trades), spec.hitRate);
  const months = makeMonthly(seed, 18, spec.net / 22);

  const result: RunResult = {
    folds: 11,
    oos: { brier: spec.brier, logLoss: spec.brier * 2.7, accuracy: spec.hitRate, n: 14_820 },
    ins: { brier: spec.insBrier, logLoss: spec.insBrier * 2.7, accuracy: spec.hitRate + 0.04, n: 148_400 },
    calibration: makeCalibration(seed, spec.net > 0 ? 0.08 : -0.14),
    importance: makeImportance(seed, spec.features),
    loss: [],
    equity,
    trades: storedTrades,
    tradeCount: spec.trades,
    monthly: months,
    netReturn: spec.net,
    grossReturn: spec.net + 0.058 + rand() * 0.03,
    sharpe: spec.sharpe,
    maxDD: spec.maxDD,
    hitRate: spec.hitRate,
    avgEdge: 0.052 + rand() * 0.03,
    turnover: 2.1 + rand() * 1.6,
    ruined: false,
    ruinDate: null,
    dateFrom: equity[0].d,
    dateTo: equity[equity.length - 1].d,
    rows: 214_880,
  };

  return {
    id: spec.id,
    modelId: spec.modelId,
    modelName: spec.modelName,
    algorithm: spec.algorithm,
    featureNames: spec.features,
    finishedAt: dayToDate(TODAY - spec.daysAgo),
    result,
  };
}

/* ── The workspace ──────────────────────────────────────────────── */

const N = (key: string, name: string) => ({ key, name });

const CPI_FEATS = [N("mom_7d", "7-day momentum"), N("zscore", "Price z-score"), N("fav_long", "Favorite-longshot skew"), N("tte", "Time to resolution")];
const WX_FEATS = [N("zscore", "Price z-score"), N("vol_rlz", "Realized volatility"), N("tte", "Time to resolution")];
const SEN_FEATS = [N("cross_ven", "Cross-venue basis"), N("depth_imb", "Depth imbalance"), N("fav_long", "Favorite-longshot skew")];
const BTC_FEATS = [N("depth_imb", "Depth imbalance"), N("vol_turn", "Volume turnover"), N("oi_delta", "Open interest change"), N("mom_1d", "1-day momentum")];

export function seedModels(): ModelRec[] {
  const common = {
    target: "resolves_yes" as TargetKey,
    holdingPeriod: 5,
    validation: "walkforward" as const,
    trainWindow: 180,
    testWindow: 30,
    universe: DEFAULT_UNIVERSE,
  };
  return [
    {
      ...common,
      id: "m-cpi-momentum-v4",
      name: "cpi-momentum-v4",
      algorithm: "logit",
      algoParams: { l2: 0.35, epochs: 900, lr: 0.25 },
      features: [F("mom_7d"), F("zscore", { window: 30 }), F("fav_long"), F("tte")],
      status: "live",
      sharpe: 1.62,
      brier: 0.171,
      createdAt: dayToDate(TODAY - 96),
      runId: "demo",
    },
    {
      ...common,
      id: "m-senate-basis-v1",
      name: "senate-basis-v1",
      algorithm: "logit",
      algoParams: { l2: 0.6, epochs: 1200, lr: 0.2 },
      features: [F("cross_ven"), F("depth_imb"), F("fav_long")],
      universe: { ...DEFAULT_UNIVERSE, categories: ["Politics"] },
      status: "live",
      sharpe: 0.88,
      brier: 0.188,
      createdAt: dayToDate(TODAY - 61),
      runId: "r-senate-3",
    },
    {
      ...common,
      id: "m-btc-depth-v3",
      name: "btc-depth-v3",
      algorithm: "stumps",
      algoParams: { rounds: 220, shrink: 0.08, subsam: 0.8 },
      features: [F("depth_imb"), F("vol_turn"), F("oi_delta"), F("mom_1d")],
      universe: { ...DEFAULT_UNIVERSE, categories: ["Crypto"] },
      status: "draft",
      sharpe: 0.42,
      brier: 0.196,
      createdAt: dayToDate(TODAY - 24),
      runId: "r-btc-2",
    },
    {
      ...common,
      id: "m-weather-zscore-v2",
      name: "weather-zscore-v2",
      algorithm: "stumps",
      algoParams: { rounds: 400, shrink: 0.12, subsam: 0.7 },
      features: [F("zscore", { window: 45 }), F("vol_rlz", { window: 20 }), F("tte")],
      universe: { ...DEFAULT_UNIVERSE, categories: ["Weather"] },
      status: "retired",
      sharpe: -0.31,
      brier: 0.204,
      createdAt: dayToDate(TODAY - 148),
      runId: "r-weather-1",
    },
  ];
}

export function seedRuns(): RunRec[] {
  const specs: SeedRunSpec[] = [
    { id: "demo",         modelId: "m-cpi-momentum-v4",   modelName: "cpi-momentum-v4",   algorithm: "logit",  features: CPI_FEATS, net: 0.374,  sharpe: 1.62,  maxDD: -0.089, hitRate: 0.563, brier: 0.171, insBrier: 0.148, trades: 1284, daysAgo: 3 },
    { id: "r-cpi-3",      modelId: "m-cpi-momentum-v4",   modelName: "cpi-momentum-v4",   algorithm: "logit",  features: CPI_FEATS, net: 0.211,  sharpe: 1.09,  maxDD: -0.142, hitRate: 0.541, brier: 0.179, insBrier: 0.152, trades: 1122, daysAgo: 19 },
    { id: "r-cpi-2",      modelId: "m-cpi-momentum-v4",   modelName: "cpi-momentum-v4",   algorithm: "logit",  features: CPI_FEATS, net: -0.043, sharpe: -0.12, maxDD: -0.231, hitRate: 0.498, brier: 0.192, insBrier: 0.161, trades: 967,  daysAgo: 41 },
    { id: "r-senate-3",   modelId: "m-senate-basis-v1",   modelName: "senate-basis-v1",   algorithm: "logit",  features: SEN_FEATS, net: 0.184,  sharpe: 0.88,  maxDD: -0.118, hitRate: 0.552, brier: 0.188, insBrier: 0.163, trades: 604,  daysAgo: 12 },
    { id: "r-senate-2",   modelId: "m-senate-basis-v1",   modelName: "senate-basis-v1",   algorithm: "logit",  features: SEN_FEATS, net: 0.062,  sharpe: 0.31,  maxDD: -0.176, hitRate: 0.517, brier: 0.194, insBrier: 0.167, trades: 588,  daysAgo: 33 },
    { id: "r-btc-2",      modelId: "m-btc-depth-v3",      modelName: "btc-depth-v3",      algorithm: "stumps", features: BTC_FEATS, net: 0.094,  sharpe: 0.42,  maxDD: -0.203, hitRate: 0.523, brier: 0.196, insBrier: 0.141, trades: 812,  daysAgo: 8 },
    { id: "r-btc-1",      modelId: "m-btc-depth-v3",      modelName: "btc-depth-v3",      algorithm: "stumps", features: BTC_FEATS, net: -0.168, sharpe: -0.71, maxDD: -0.297, hitRate: 0.471, brier: 0.213, insBrier: 0.134, trades: 749,  daysAgo: 27 },
    { id: "r-weather-1",  modelId: "m-weather-zscore-v2", modelName: "weather-zscore-v2", algorithm: "stumps", features: WX_FEATS,  net: -0.079, sharpe: -0.31, maxDD: -0.264, hitRate: 0.486, brier: 0.204, insBrier: 0.139, trades: 1043, daysAgo: 54 },
    { id: "r-weather-0",  modelId: "m-weather-zscore-v2", modelName: "weather-zscore-v2", algorithm: "stumps", features: WX_FEATS,  net: -0.221, sharpe: -0.96, maxDD: -0.341, hitRate: 0.452, brier: 0.219, insBrier: 0.128, trades: 918,  daysAgo: 71 },
  ];
  return specs.map(buildRun);
}

export function seedDeployments(): DeploymentRec[] {
  const live = getMarkets();
  const pos = (i: number, side: "YES" | "NO", size: number, entry: number, mark: number): Position => ({
    contract: live[i].title,
    ticker: live[i].ticker,
    side,
    size,
    entry,
    mark,
    pl: (size / entry) * (mark - entry),
  });
  return [
    {
      id: "d-1",
      modelId: "m-cpi-momentum-v4",
      modelName: "cpi-momentum-v4",
      status: "running",
      open: 3,
      todayPL: 41.2,
      sinceStart: 318.9,
      exposure: 1240,
      limits: { maxPosition: 500, maxDailyLoss: 250, maxConcurrent: 5 },
      positions: [pos(0, "YES", 412, 0.58, 0.63), pos(1, "NO", 380, 0.41, 0.38), pos(2, "YES", 448, 0.22, 0.24)],
    },
    {
      id: "d-2",
      modelId: "m-senate-basis-v1",
      modelName: "senate-basis-v1",
      status: "running",
      open: 3,
      todayPL: -12.4,
      sinceStart: 96.5,
      exposure: 880,
      limits: { maxPosition: 400, maxDailyLoss: 200, maxConcurrent: 3 },
      positions: [pos(5, "NO", 300, 0.66, 0.68), pos(6, "YES", 280, 0.34, 0.36), pos(10, "NO", 300, 0.29, 0.27)],
    },
  ];
}

export function seedWatchlist(): string[] {
  return [
    "CPI-YOY-ABOVE-3",
    "FED-CUT-SEPT",
    "SENATE-CONTROL",
    "BTC-ABOVE-120K",
    "SB-CHAMP-LIONS",
  ];
}
