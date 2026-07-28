/**
 * Workspace record types.
 *
 * This file used to also *fabricate* a workspace: four models, nine backtest
 * reports and two running deployments, all built from a seeded RNG so a fresh
 * visit showed a plausible-looking history. Those reports had equity curves,
 * Sharpe ratios, calibration bins and trade blotters that had never been
 * computed from anything — invented numbers rendered in the same components,
 * with the same authority, as a real run.
 *
 * That is precisely the thing this build exists to remove, and it is worse than
 * synthetic price data was: a made-up *price series* at least gets honestly
 * modelled and honestly scored, whereas a made-up *report* asserts a result. So
 * the workspace now starts empty, and every number in it arrives by training a
 * model on real market history.
 */

import type { RunResult } from "@/lib/backtest";
import type { AlgorithmKey, CostModel, TargetKey } from "@/lib/constants";
import type { SelectedFeature } from "@/lib/features";
import type { Universe } from "@/data/provider";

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
  costs: CostModel;
  status: ModelStatus;
  sharpe: number | null;
  brier: number | null;
  createdAt: string;
  runId: string | null;
  /** The analyzer's read of this model, frozen at save time. */
  summary: string;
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

export const seedModels = (): ModelRec[] => [];
export const seedRuns = (): RunRec[] => [];
export const seedDeployments = (): DeploymentRec[] => [];
export const seedWatchlist = (): string[] => [];
