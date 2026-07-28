/**
 * Walk-forward validation (spec §6.5) and the backtest engine (spec §6.6).
 *
 * Two rules this file exists to enforce:
 *   1. A model is never scored on a row it was fitted on. The scaler is fitted
 *      on the train fold and applied to the test fold, never the reverse.
 *   2. Every simulated fill crosses the spread and pays a fee. There is no
 *      "at mid" mode to fall back to.
 */

import { dayToDate, type Contract, type Panel } from "@/data/provider";
import type { AlgorithmKey, CostModel, TargetKey } from "@/lib/constants";
import { buildDesignMatrix, type SelectedFeature } from "@/lib/features";
import { clamp } from "@/lib/math";
import {
  applyScaler,
  fitLogit,
  fitScaler,
  fitStumps,
  importances,
  predictAll,
  type FittedModel,
  type LossPoint,
} from "@/lib/models";
import {
  calibrationBins,
  drawdownSeries,
  maxDrawdown,
  scoreSet,
  sharpe,
  type CalibrationBin,
  type ScoreSet,
} from "@/lib/metrics";
import { hashId } from "@/lib/rng";

/** Equity below this share of the starting bankroll ends the run. */
export const RUIN_FLOOR = 0.1;

/**
 * Everything that shapes a run.
 *
 * `costs` used to be five module-level constants in this file, which made the
 * most consequential decisions in the product — what counts as an edge, how
 * much to bet, what a fill costs, whether folds are purged — the only ones a
 * user could not touch. They are now part of the model definition, saved with
 * it and shown in the report, because two configurations that differ only in
 * edge threshold are two different strategies and deserve two different
 * backtests.
 */
export interface RunConfig {
  features: SelectedFeature[];
  target: TargetKey;
  holdingPeriod: number;
  algorithm: AlgorithmKey;
  algoParams: Record<string, number>;
  validation: "single" | "walkforward";
  trainWindow: number;
  testWindow: number;
  costs: CostModel;
  seed: number;
}

/**
 * The book at one bar, as the engine is allowed to see it.
 *
 * Kalshi publishes a historical bid/ask, so on those contracts this returns the
 * real touch. Polymarket publishes none at any price, so there the spread is
 * whatever the user set — an assumption, applied explicitly, rather than a
 * fabricated series stored on disk pretending to be measured. `spreadMode:
 * "assumed"` forces the assumption everywhere, which is the honest way to
 * compare venues on equal terms.
 */
function touch(c: Contract, t: number, costs: CostModel): { bid: number; ask: number } {
  if (costs.spreadMode === "book" && c.hasBook) {
    const bid = c.series.bid[t];
    const ask = c.series.ask[t];
    // A real feed occasionally emits a crossed or empty book on a quiet day.
    if (bid > 0 && ask > 0 && ask >= bid) return { bid, ask };
  }
  const mid = c.series.p[t];
  const half = costs.assumedSpread / 2;
  return {
    bid: clamp(mid - half, 0.01, 0.99),
    ask: clamp(mid + half, 0.01, 0.99),
  };
}

export interface Trade {
  opened: string;
  closed: string;
  contract: string;
  ticker: string;
  side: "YES" | "NO";
  entry: number;
  exit: number;
  size: number;
  fees: number;
  pl: number;
  edge: number;
}

export interface EquityPoint {
  d: string;
  v: number;
  gross: number;
  dd: number;
}

export interface MonthCell {
  key: string;
  label: string;
  ret: number;
}

export interface RunResult {
  folds: number;
  oos: ScoreSet;
  ins: ScoreSet;
  calibration: CalibrationBin[];
  importance: { key: string; name: string; pct: number }[];
  loss: { i: number; train: number; valid: number }[];
  equity: EquityPoint[];
  trades: Trade[];
  tradeCount: number;
  monthly: MonthCell[];
  netReturn: number;
  grossReturn: number;
  sharpe: number;
  maxDD: number;
  hitRate: number;
  avgEdge: number;
  turnover: number;
  ruined: boolean;
  ruinDate: string | null;
  dateFrom: string;
  dateTo: string;
  rows: number;
  /** The cost model this run was scored under; reports are meaningless without it. */
  costs: CostModel;
  bookFills: number;
  assumedFills: number;
  /** Contracts in the universe, so the report can state the sample size. */
  contracts: number;
}

/* ── Labels ─────────────────────────────────────────────────────── */

/** The supervised label for one row, per the chosen target. */
function labelFor(target: TargetKey, c: Contract, t: number, cfg: RunConfig): number {
  const p = c.series.p;
  // `c.bars - 1`, not `p.length - 1`: series are subarray views into one shared
  // buffer and, on a real dataset, contracts have different lengths.
  const last = c.bars - 1;
  switch (target) {
    case "resolves_yes":
      return c.resolvesYes ? 1 : 0;
    case "beats_market": {
      const to = Math.min(last, t + cfg.holdingPeriod);
      return p[to] > p[t] ? 1 : 0;
    }
    case "mispriced":
      return Math.abs(p[last] - p[t]) > cfg.costs.mispricedThreshold ? 1 : 0;
  }
}

/* ── Fold planning ──────────────────────────────────────────────── */

export interface Fold {
  trainFrom: number;
  trainTo: number;
  testFrom: number;
  testTo: number;
}

export function planFolds(panel: Panel, cfg: RunConfig): Fold[] {
  const folds: Fold[] = [];
  if (panel.rows.length === 0) return folds;

  if (cfg.validation === "single") {
    const cut = panel.minDay + Math.floor((panel.maxDay - panel.minDay) * 0.7);
    return [
      {
        trainFrom: panel.minDay,
        trainTo: cut,
        testFrom: cut,
        testTo: panel.maxDay + 1,
      },
    ];
  }

  let cursor = panel.minDay;
  const span = panel.maxDay + 1;
  while (cursor + cfg.trainWindow + cfg.testWindow <= span) {
    folds.push({
      trainFrom: cursor,
      trainTo: cursor + cfg.trainWindow,
      testFrom: cursor + cfg.trainWindow,
      testTo: cursor + cfg.trainWindow + cfg.testWindow,
    });
    cursor += cfg.testWindow;
  }
  // Degenerate universes still get one fold rather than zero.
  if (folds.length === 0) {
    const cut = panel.minDay + Math.floor((panel.maxDay - panel.minDay) * 0.7);
    folds.push({
      trainFrom: panel.minDay,
      trainTo: cut,
      testFrom: cut,
      testTo: panel.maxDay + 1,
    });
  }
  return folds;
}

/* ── Prepared panel ─────────────────────────────────────────────── */

export interface Prepared {
  panel: Panel;
  X: Float64Array;
  y: Float64Array;
  d: number;
  n: number;
}

export function preparePanel(panel: Panel, cfg: RunConfig): Prepared {
  const d = cfg.features.length;
  const X = buildDesignMatrix(panel, cfg.features);
  const y = new Float64Array(panel.rows.length);
  for (let i = 0; i < panel.rows.length; i++) {
    const r = panel.rows[i];
    y[i] = labelFor(cfg.target, panel.contracts[r.ci], r.t, cfg);
  }
  return { panel, X, y, d, n: panel.rows.length };
}

/** Even stride, so a capped train fold still spans the whole window. */
function strideSample(indices: number[], cap: number): number[] {
  if (indices.length <= cap) return indices;
  const step = indices.length / cap;
  const out: number[] = [];
  for (let i = 0; i < cap; i++) out.push(indices[Math.floor(i * step)]);
  return out;
}

function gather(X: Float64Array, d: number, idx: number[]): Float64Array {
  const out = new Float64Array(idx.length * d);
  for (let i = 0; i < idx.length; i++) {
    const off = idx[i] * d;
    for (let j = 0; j < d; j++) out[i * d + j] = X[off + j];
  }
  return out;
}

/* ── One fold ───────────────────────────────────────────────────── */

export interface FoldOutcome {
  testIdx: number[];
  testPred: Float64Array;
  trainPred: Float64Array;
  trainIdx: number[];
  loss: LossPoint[];
  validLoss: number;
  model: FittedModel;
  importance: number[];
}

export function runFold(prep: Prepared, cfg: RunConfig, fold: Fold): FoldOutcome | null {
  const { panel, X, y, d } = prep;

  const testIdx: number[] = [];
  for (let i = 0; i < panel.rows.length; i++) {
    const day = panel.rows[i].day;
    if (day >= fold.testFrom && day < fold.testTo) testIdx.push(i);
  }

  /**
   * PURGE. Splitting a panel by calendar day is not enough on its own. With
   * the `resolves_yes` target every row of a contract carries the SAME label,
   * and a contract living 120 days straddles a 180/30 fold boundary, so the
   * model can see rows from a contract in training and then be scored on
   * other rows of that same contract — memorising a contract's feature
   * signature and reading its label back out. That is precisely the
   * "scored on data it was trained on" failure the product promises it
   * prevents. Any contract appearing in the test fold is dropped from the
   * train fold entirely.
   */
  const testContracts = new Set<number>();
  for (const i of testIdx) testContracts.add(panel.rows[i].ci);

  const trainAll: number[] = [];
  for (let i = 0; i < panel.rows.length; i++) {
    const row = panel.rows[i];
    if (row.day >= fold.trainFrom && row.day < fold.trainTo) {
      if (cfg.costs.purgeOverlap && testContracts.has(row.ci)) continue;
      trainAll.push(i);
    }
  }
  if (trainAll.length < 40 || testIdx.length < 5) return null;

  const trainIdx = strideSample(trainAll, Math.max(200, Math.round(cfg.costs.maxTrainRows)));

  const rawTrain = gather(X, d, trainIdx);
  const scaler = fitScaler(rawTrain, trainIdx.length, d);
  const Xtr = applyScaler(rawTrain, trainIdx.length, d, scaler);
  const ytr = new Float64Array(trainIdx.length);
  for (let i = 0; i < trainIdx.length; i++) ytr[i] = y[trainIdx[i]];

  // Test rows are transformed with the TRAIN scaler. Never refitted.
  const Xte = applyScaler(gather(X, d, testIdx), testIdx.length, d, scaler);
  const yte = new Float64Array(testIdx.length);
  for (let i = 0; i < testIdx.length; i++) yte[i] = y[testIdx[i]];

  const fit =
    cfg.algorithm === "logit"
      ? fitLogit(Xtr, ytr, trainIdx.length, d, {
          l2: cfg.algoParams.l2 ?? 0.35,
          epochs: Math.round(cfg.algoParams.epochs ?? 900),
          lr: cfg.algoParams.lr ?? 0.25,
        })
      : fitStumps(
          Xtr,
          ytr,
          trainIdx.length,
          d,
          {
            rounds: Math.round(cfg.algoParams.rounds ?? 220),
            shrink: cfg.algoParams.shrink ?? 0.08,
            subsam: cfg.algoParams.subsam ?? 0.8,
          },
          cfg.seed ^ fold.trainFrom,
        );

  const testPred = predictAll(fit.model, Xte, testIdx.length, d);
  const trainPred = predictAll(fit.model, Xtr, trainIdx.length, d);

  return {
    testIdx,
    testPred,
    trainPred,
    trainIdx,
    loss: fit.loss,
    validLoss: scoreSet(testPred, yte, testIdx.length).logLoss,
    model: fit.model,
    importance: importances(fit.model, d),
  };
}

/* ── Fill engine ────────────────────────────────────────────────── */

interface OpenPosition {
  contract: Contract;
  side: "YES" | "NO";
  contracts: number;
  entryPrice: number;
  size: number;
  fee: number;
  openedDay: number;
  exitDay: number;
  edge: number;
  /** Counterfactual leg: same signal, filled at mid, no fee. */
  grossContracts: number;
}

/** Bar index inside a contract's own series for a global day. */
const barIndex = (c: Contract, day: number) => day - c.listDay;

function markValue(pos: OpenPosition, day: number, gross = false): number {
  const c = pos.contract;
  const t = clamp(barIndex(c, day), 0, c.bars - 1);
  const mid = c.series.p[t];
  const qty = gross ? pos.grossContracts : pos.contracts;
  return qty * (pos.side === "YES" ? mid : 1 - mid);
}

export interface EngineInput {
  prep: Prepared;
  cfg: RunConfig;
  /** Out-of-sample predictions, keyed by panel row index. */
  preds: Map<number, number>;
}

export interface EngineOutput {
  equity: EquityPoint[];
  trades: Trade[];
  netReturn: number;
  grossReturn: number;
  sharpe: number;
  maxDD: number;
  hitRate: number;
  avgEdge: number;
  turnover: number;
  ruined: boolean;
  ruinDate: string | null;
  monthly: MonthCell[];
  /** Fills priced from a real historical bid/ask. */
  bookFills: number;
  /** Fills priced from the cost model's assumed spread. */
  assumedFills: number;
}

export function runEngine({ prep, cfg, preds }: EngineInput): EngineOutput {
  const { panel } = prep;
  const costs = cfg.costs;
  const startBankroll = costs.startBankroll;

  const rowsByDay = new Map<number, number[]>();
  let minDay = Infinity;
  let maxDay = -Infinity;
  for (const [i] of preds) {
    const day = panel.rows[i].day;
    if (!rowsByDay.has(day)) rowsByDay.set(day, []);
    rowsByDay.get(day)!.push(i);
    if (day < minDay) minDay = day;
    if (day > maxDay) maxDay = day;
  }
  if (!Number.isFinite(minDay)) {
    return {
      equity: [],
      trades: [],
      netReturn: 0,
      grossReturn: 0,
      sharpe: 0,
      maxDD: 0,
      hitRate: 0,
      avgEdge: 0,
      turnover: 0,
      ruined: false,
      ruinDate: null,
      monthly: [],
      bookFills: 0,
      assumedFills: 0,
    };
  }

  // Hold to settlement, but never past the last day we can mark.
  const lastMarkable = Math.max(
    maxDay,
    ...panel.contracts.map((c) => c.settleDay),
  );

  let cash = startBankroll;
  let grossCash = startBankroll;
  const open: OpenPosition[] = [];
  const openByContract = new Set<string>();
  const trades: Trade[] = [];
  const equity: number[] = [];
  const grossEquity: number[] = [];
  const days: number[] = [];

  let notional = 0;
  let edgeSum = 0;
  let wins = 0;
  let ruined = false;
  let ruinDate: string | null = null;
  // How many fills crossed a real measured book vs an assumed spread. The
  // report states this rather than letting a Polymarket-heavy run imply its
  // costs were observed.
  let bookFills = 0;
  let assumedFills = 0;

  for (let day = minDay; day <= lastMarkable; day++) {
    // ── settle anything due today ──
    for (let k = open.length - 1; k >= 0; k--) {
      const pos = open[k];
      if (day < pos.exitDay) continue;
      const c = pos.contract;
      const t = clamp(barIndex(c, day), 0, c.bars - 1);

      let payout: number;
      if (day >= c.settleDay) {
        const yes = c.resolvesYes ? 1 : 0;
        payout = pos.side === "YES" ? yes : 1 - yes;
      } else {
        // Holding-period exit crosses the opposite side of the book, and pays
        // slippage again on the way out.
        const book = touch(c, t, costs);
        const raw = pos.side === "YES" ? book.bid : 1 - book.ask;
        payout = clamp(raw - costs.slippage, 0, 1);
      }

      const proceeds = pos.contracts * payout;
      cash += proceeds;
      // The gross leg never crossed the spread on the way in, so it holds
      // more contracts for the same dollars and exits at mid, not at the bid.
      const grossPayout = day >= c.settleDay ? payout
        : pos.side === "YES" ? c.series.p[t] : 1 - c.series.p[t];
      grossCash += pos.grossContracts * grossPayout;
      const pl = proceeds - pos.size - pos.fee;
      if (pl > 0) wins++;

      trades.push({
        opened: dayToDate(pos.openedDay),
        closed: dayToDate(day),
        contract: c.title,
        ticker: c.ticker,
        side: pos.side,
        entry: pos.entryPrice,
        exit: payout,
        size: pos.size,
        fees: pos.fee,
        pl,
        edge: pos.edge,
      });

      openByContract.delete(c.id);
      open.splice(k, 1);
    }

    // ── mark to market ──
    let marked = 0;
    for (const pos of open) marked += markValue(pos, day);
    const eq = cash + marked;

    if (!ruined && eq < startBankroll * RUIN_FLOOR) {
      ruined = true;
      ruinDate = dayToDate(day);
    }

    // ── open new positions ──
    if (!ruined) {
      const candidates = rowsByDay.get(day) ?? [];
      for (const i of candidates) {
        if (open.length >= costs.maxConcurrent) break;

        const row = panel.rows[i];
        const c = panel.contracts[row.ci];
        if (openByContract.has(c.id)) continue;

        const t = row.t;
        const pModel = preds.get(i)!;
        const book = touch(c, t, costs);
        const pMarket = (book.bid + book.ask) / 2;

        /**
         * §6.6 defines edge as pModel - pMarket for every target. That only
         * type-checks for `resolves_yes`, where both sides are probabilities
         * of the same event. For `beats_market` the model outputs P(price
         * rises) and for `mispriced` it outputs P(off by more than 5c);
         * subtracting a price level from either is comparing unlike
         * quantities, and it showed: both targets traded essentially random
         * signals and lost ~90% while their gross curves were near flat,
         * i.e. pure spread bleed. Each target now compares like with like.
         */
        let edge: number;
        let side: "YES" | "NO";
        if (cfg.target === "resolves_yes") {
          edge = pModel - pMarket;
          side = edge > 0 ? "YES" : "NO";
        } else if (cfg.target === "beats_market") {
          // Directional: conviction is distance from a coin flip.
          edge = pModel - 0.5;
          side = edge > 0 ? "YES" : "NO";
        } else {
          // Mispricing is a magnitude, not a direction. Use it as conviction
          // and fade whichever side the book is leaning on.
          edge = pModel - 0.5;
          side = pMarket > 0.5 ? "NO" : "YES";
        }
        if (Math.abs(edge) < costs.edgeThreshold) continue;

        // Cross the spread, then pay slippage on top of it.
        const rawEntry = side === "YES" ? book.ask : 1 - book.bid;
        const entryPrice = clamp(rawEntry + costs.slippage, 0.01, 0.99);
        if (entryPrice <= 0.01 || entryPrice >= 0.99) continue;

        const bankroll = cash + marked;
        /**
         * KELLY SIZING.
         *
         * §6.6 step 5 sizes by `edge / entryPrice`. For a binary contract
         * that is the reciprocal of the right answer. Paying q per contract
         * to win 1 gives net odds b = (1-q)/q, and Kelly is
         *
         *     f* = (p*b - (1-p)) / b = (p - q) / (1 - q) = edge / (1 - q)
         *
         * Dividing by q instead of by (1-q) inverts the whole risk profile:
         * on a 6-cent longshot with a 5-cent edge the spec formula asks for
         * 85% of bankroll (clamped to the position cap, so every longshot
         * trades at MAXIMUM size) where true Kelly asks for 5.9%. Those are
         * exactly the trades a model is least reliable on, because the
         * sigmoid link cannot reach far enough into the tail to price them,
         * and they dominated the P/L: the bleed was almost entirely
         * max-size longshot buys. On the other side it under-sizes the
         * high-priced NO trades, which are where the favorite-longshot edge
         * is actually most reliable.
         */
        let size =
          bankroll * costs.kellyFraction * clamp(Math.abs(edge) / (1 - entryPrice), 0, 1);
        size = Math.min(size, bankroll * costs.maxPositionPct, cash * 0.9);
        if (size < costs.minTradeSize) continue;

        const fee = costs.feeRate * size * entryPrice * (1 - entryPrice) * 2;
        const contracts = size / entryPrice;
        // Same trade, filled at mid with no fee: the "before costs" line.
        const grossEntry = side === "YES" ? pMarket : 1 - pMarket;
        const grossContracts = size / grossEntry;

        cash -= size + fee;
        grossCash -= size;
        notional += size;
        edgeSum += Math.abs(edge);
        if (costs.spreadMode === "book" && c.hasBook) bookFills++;
        else assumedFills++;

        const exitDay =
          cfg.target === "beats_market"
            ? Math.min(c.settleDay, day + cfg.holdingPeriod)
            : c.settleDay;

        open.push({
          contract: c,
          side,
          contracts,
          entryPrice,
          size,
          fee,
          openedDay: day,
          exitDay,
          edge,
          grossContracts,
        });
        openByContract.add(c.id);
      }
    }

    let marked2 = 0;
    let grossMarked = 0;
    for (const pos of open) {
      marked2 += markValue(pos, day);
      grossMarked += markValue(pos, day, true);
    }
    equity.push(cash + marked2);
    grossEquity.push(grossCash + grossMarked);
    days.push(day);

    if (ruined) break;
  }

  const dailyReturns: number[] = [];
  for (let i = 1; i < equity.length; i++) {
    const prev = equity[i - 1];
    if (prev > 0) dailyReturns.push(equity[i] / prev - 1);
  }

  const dd = drawdownSeries(equity);
  const series: EquityPoint[] = equity.map((v, i) => ({
    d: dayToDate(days[i]),
    v: Number(v.toFixed(2)),
    gross: Number(grossEquity[i].toFixed(2)),
    dd: Number(dd[i].toFixed(2)),
  }));

  const meanEquity =
    equity.length > 0 ? equity.reduce((a, b) => a + b, 0) / equity.length : 1;

  // ── monthly returns ──
  const monthFirst = new Map<string, number>();
  const monthLast = new Map<string, number>();
  const order: string[] = [];
  for (let i = 0; i < series.length; i++) {
    const key = series[i].d.slice(0, 7);
    if (!monthFirst.has(key)) {
      monthFirst.set(key, i > 0 ? equity[i - 1] : equity[i]);
      order.push(key);
    }
    monthLast.set(key, equity[i]);
  }
  const monthly: MonthCell[] = order.map((key) => {
    const a = monthFirst.get(key)!;
    const b = monthLast.get(key)!;
    const [yy, mm] = key.split("-");
    return {
      key,
      label: ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"][
        Number(mm) - 1
      ] + " " + yy.slice(2),
      ret: a > 0 ? b / a - 1 : 0,
    };
  });

  const finalEq = equity.length ? equity[equity.length - 1] : startBankroll;
  const finalGross = grossEquity.length ? grossEquity[grossEquity.length - 1] : startBankroll;

  return {
    equity: series,
    trades,
    netReturn: finalEq / startBankroll - 1,
    grossReturn: finalGross / startBankroll - 1,
    sharpe: sharpe(dailyReturns),
    maxDD: maxDrawdown(equity),
    hitRate: trades.length ? wins / trades.length : 0,
    avgEdge: trades.length ? edgeSum / trades.length : 0,
    turnover: meanEquity > 0 ? notional / meanEquity : 0,
    ruined,
    ruinDate,
    monthly,
    bookFills,
    assumedFills,
  };
}

/* ── Whole run, folds already computed ──────────────────────────── */

export function assembleRun(
  prep: Prepared,
  cfg: RunConfig,
  outcomes: FoldOutcome[],
  featureNames: { key: string; name: string }[],
): RunResult {
  const { y, d } = prep;

  const preds = new Map<number, number>();
  const oosP: number[] = [];
  const oosY: number[] = [];
  const insP: number[] = [];
  const insY: number[] = [];
  const importAcc = new Array<number>(d).fill(0);

  const loss: { i: number; train: number; valid: number }[] = [];
  let step = 0;

  for (const o of outcomes) {
    for (let i = 0; i < o.testIdx.length; i++) {
      preds.set(o.testIdx[i], o.testPred[i]);
      oosP.push(o.testPred[i]);
      oosY.push(y[o.testIdx[i]]);
    }
    for (let i = 0; i < o.trainIdx.length; i++) {
      insP.push(o.trainPred[i]);
      insY.push(y[o.trainIdx[i]]);
    }
    for (let j = 0; j < d; j++) importAcc[j] += o.importance[j];
    for (const l of o.loss) {
      loss.push({ i: step++, train: l.train, valid: o.validLoss });
    }
  }

  const importTotal = importAcc.reduce((a, b) => a + b, 0) || 1;
  const importance = featureNames.map((f, j) => ({
    key: f.key,
    name: f.name,
    pct: (importAcc[j] / importTotal) * 100,
  }));
  importance.sort((a, b) => b.pct - a.pct);

  const engine = runEngine({ prep, cfg, preds });

  const oos = scoreSet(oosP, oosY, oosP.length);
  const ins = scoreSet(insP, insY, insP.length);

  return {
    folds: outcomes.length,
    oos,
    ins,
    calibration: calibrationBins(oosP, oosY, oosP.length),
    importance,
    loss,
    equity: engine.equity,
    trades: engine.trades.slice(0, 400),
    tradeCount: engine.trades.length,
    monthly: engine.monthly,
    netReturn: engine.netReturn,
    grossReturn: engine.grossReturn,
    sharpe: engine.sharpe,
    maxDD: engine.maxDD,
    hitRate: engine.hitRate,
    avgEdge: engine.avgEdge,
    turnover: engine.turnover,
    ruined: engine.ruined,
    ruinDate: engine.ruinDate,
    dateFrom: engine.equity.length ? engine.equity[0].d : "",
    dateTo: engine.equity.length ? engine.equity[engine.equity.length - 1].d : "",
    rows: prep.n,
    costs: cfg.costs,
    bookFills: engine.bookFills,
    assumedFills: engine.assumedFills,
    contracts: prep.panel.contracts.length,
  };
}

export const seedFromName = (name: string) => hashId(name);
