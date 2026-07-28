/** Workspace state (spec §6.9). Persisted to localStorage under `isobar.v1`. */

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { DEFAULT_UNIVERSE, type Universe } from "@/data/provider";
import type { RunResult } from "@/lib/backtest";
import { DEFAULT_COSTS, type AlgorithmKey, type CostModel, type TargetKey } from "@/lib/constants";
import type { SelectedFeature } from "@/lib/features";
import {
  seedDeployments,
  seedModels,
  seedRuns,
  seedWatchlist,
  type DeploymentRec,
  type ModelRec,
  type RunRec,
} from "@/lib/seed";

export interface Toast {
  id: string;
  kind: "ok" | "warn" | "bad";
  message: string;
}

export interface Settings {
  displayName: string;
  workspace: string;
  timezone: string;
  apiKeys: Record<string, string>;
  maxPosition: number;
  maxDailyLoss: number;
  maxConcurrent: number;
  tradingMode: "paper" | "live";
}

export interface Draft {
  step: number;
  name: string;
  universe: Universe;
  features: SelectedFeature[];
  target: TargetKey | null;
  holdingPeriod: number;
  algorithm: AlgorithmKey;
  algoParams: Record<string, Record<string, number>>;
  validation: "single" | "walkforward";
  trainWindow: number;
  testWindow: number;
  /** Costs, sizing and validation rigour. Every knob the engine reads. */
  costs: CostModel;
}

export const EMPTY_DRAFT: Draft = {
  step: 1,
  name: "untitled-model-1",
  universe: { ...DEFAULT_UNIVERSE },
  features: [],
  target: null,
  holdingPeriod: 5,
  algorithm: "logit",
  algoParams: {
    logit: { l2: 0.35, epochs: 900, lr: 0.25 },
    stumps: { rounds: 220, shrink: 0.08, subsam: 0.8 },
  },
  validation: "walkforward",
  trainWindow: 180,
  testWindow: 30,
  costs: { ...DEFAULT_COSTS },
};

interface State {
  railCollapsed: boolean;
  paperBalance: number;
  models: ModelRec[];
  runs: RunRec[];
  deployments: DeploymentRec[];
  watchlist: string[];
  settings: Settings;
  draft: Draft;
  toasts: Toast[];

  toggleRail: () => void;
  setDraft: (patch: Partial<Draft>) => void;
  resetDraft: () => void;
  addModel: (m: ModelRec) => void;
  addRun: (r: RunRec) => void;
  setModelStatus: (id: string, status: ModelRec["status"]) => void;
  deploy: (modelId: string, modelName: string) => void;
  toggleDeployment: (id: string) => void;
  haltAll: () => void;
  setTradingMode: (m: "paper" | "live") => void;
  saveSettings: (patch: Partial<Settings>) => void;
  resetWorkspace: () => void;
  pushToast: (kind: Toast["kind"], message: string) => void;
  dismissToast: (id: string) => void;
}

const freshSettings = (): Settings => ({
  displayName: "Grant",
  workspace: "personal",
  timezone: "America/Detroit",
  apiKeys: {},
  maxPosition: 500,
  maxDailyLoss: 250,
  maxConcurrent: 3,
  tradingMode: "paper",
});

/**
 * Trades and equity points are the only unbounded parts of a run, and
 * localStorage caps out around 5MB. Both are trimmed before a run is stored;
 * `tradeCount` keeps the true total so the report can say how many it is
 * showing out of how many there were.
 */
const STORED_TRADES = 200;
const STORED_EQUITY = 400;

export function trimResult(r: RunResult): RunResult {
  const stride = Math.max(1, Math.ceil(r.equity.length / STORED_EQUITY));
  return {
    ...r,
    trades: r.trades.slice(0, STORED_TRADES),
    equity: stride === 1 ? r.equity : r.equity.filter((_, i) => i % stride === 0),
    loss: r.loss.slice(0, 300),
  };
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      railCollapsed: false,
      paperBalance: 10_000,
      models: seedModels(),
      runs: seedRuns(),
      deployments: seedDeployments(),
      watchlist: seedWatchlist(),
      settings: freshSettings(),
      draft: { ...EMPTY_DRAFT },
      toasts: [],

      toggleRail: () => set((s) => ({ railCollapsed: !s.railCollapsed })),

      setDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
      resetDraft: () =>
        set({
          draft: {
            ...EMPTY_DRAFT,
            name: `untitled-model-${get().models.length + 1}`,
            universe: { ...DEFAULT_UNIVERSE },
            algoParams: {
              logit: { ...EMPTY_DRAFT.algoParams.logit },
              stumps: { ...EMPTY_DRAFT.algoParams.stumps },
            },
            costs: { ...DEFAULT_COSTS },
          },
        }),

      addModel: (m) => set((s) => ({ models: [m, ...s.models] })),
      addRun: (r) =>
        set((s) => ({ runs: [{ ...r, result: trimResult(r.result) }, ...s.runs] })),

      setModelStatus: (id, status) =>
        set((s) => ({
          models: s.models.map((m) => (m.id === id ? { ...m, status } : m)),
        })),

      deploy: (modelId, modelName) =>
        set((s) => {
          if (s.deployments.some((d) => d.modelId === modelId)) return s;
          const { maxPosition, maxDailyLoss, maxConcurrent } = s.settings;
          return {
            deployments: [
              ...s.deployments,
              {
                id: `d-${s.deployments.length + 1}-${Date.now()}`,
                modelId,
                modelName,
                status: "running",
                open: 0,
                todayPL: 0,
                sinceStart: 0,
                exposure: 0,
                limits: { maxPosition, maxDailyLoss, maxConcurrent },
                positions: [],
              },
            ],
            models: s.models.map((m) =>
              m.id === modelId ? { ...m, status: "live" as const } : m,
            ),
          };
        }),

      toggleDeployment: (id) =>
        set((s) => ({
          deployments: s.deployments.map((d) =>
            d.id === id
              ? { ...d, status: d.status === "running" ? "halted" : "running" }
              : d,
          ),
        })),

      haltAll: () =>
        set((s) => ({
          deployments: s.deployments.map((d) => ({ ...d, status: "halted" as const })),
        })),

      setTradingMode: (tradingMode) =>
        set((s) => ({ settings: { ...s.settings, tradingMode } })),

      saveSettings: (patch) =>
        set((s) => ({ settings: { ...s.settings, ...patch } })),

      resetWorkspace: () =>
        set({
          models: [],
          runs: [],
          deployments: [],
          watchlist: [],
          paperBalance: 10_000,
          settings: freshSettings(),
          draft: { ...EMPTY_DRAFT },
        }),

      pushToast: (kind, message) =>
        set((s) => ({
          toasts: [...s.toasts, { id: `t-${Date.now()}-${Math.random()}`, kind, message }],
        })),

      dismissToast: (id) =>
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      /**
       * Bumped from v1. A v1 workspace holds fabricated seed runs and a
       * `Universe` with a different shape (fixed category enum, no text query,
       * no price band). Rehydrating one would put objects the current code
       * cannot read into the builder, so the old key is abandoned rather than
       * migrated — there is nothing in it worth keeping, since every v1 report
       * was generated rather than computed.
       */
      name: "isobar.v2",
      partialize: (s) => ({
        railCollapsed: s.railCollapsed,
        paperBalance: s.paperBalance,
        models: s.models,
        runs: s.runs,
        deployments: s.deployments,
        watchlist: s.watchlist,
        settings: s.settings,
        draft: s.draft,
      }),
    },
  ),
);
