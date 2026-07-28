import { Reorder, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  Check,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

import {
  getPanel,
  matchUniverse,
  type Contract,
  type Universe,
} from "@/data/provider";
import {
  ALGORITHMS,
  CATEGORIES,
  FEATURE_BY_KEY,
  FEATURE_GROUPS,
  FEATURE_LIBRARY,
  TARGETS,
  TARGET_BY_KEY,
  VENUES,
  type AlgorithmKey,
  type Category,
  type TargetKey,
  type Venue,
} from "@/lib/constants";
import {
  buildDesignMatrix,
  columnOf,
  previewSeries,
  type SelectedFeature,
} from "@/lib/features";
import { correlation } from "@/lib/math";
import { fmtCompactMoney, fmtInt } from "@/lib/format";
import {
  assembleRun,
  planFolds,
  preparePanel,
  runFold,
  seedFromName,
  type FoldOutcome,
  type Prepared,
  type RunConfig,
} from "@/lib/backtest";
import { useStore } from "@/store/useStore";

const STEP_NAMES = ["UNIVERSE", "FEATURES", "TARGET", "ALGORITHM", "TRAIN"];
const MAX_FEATURES = 10;

/* ── Small shared controls ──────────────────────────────────────── */

function Toggle({
  active,
  onClick,
  children,
  small = false,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  small?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={[
        small ? "h-8 px-3" : "h-10 px-4",
        "border rounded mono-label transition-colors",
        active
          ? "border-amber text-amber bg-amber-soft"
          : "border-rule text-vellum-dim hover:border-rule2",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  onChange,
  format,
  width = "w-[112px]",
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  width?: string;
}) {
  return (
    <div className="flex items-center gap-4">
      <span className={`mono-label text-faint ${width} shrink-0`}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 min-w-0"
        aria-label={label}
      />
      <span className="mono-data text-vellum w-[56px] text-right shrink-0">
        {format ? format(value) : value}
      </span>
    </div>
  );
}

/* ── Feature sparkline ──────────────────────────────────────────── */

function Sparkline({ contract, feature }: { contract: Contract | undefined; feature: SelectedFeature }) {
  const pts = useMemo(
    () => (contract ? previewSeries(contract, feature.key, feature.params) : []),
    [contract, feature.key, feature.params],
  );
  if (!contract || pts.length < 2) return null;

  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const span = hi - lo || 1;
  const d = pts
    .map((v, i) => `${(i / (pts.length - 1)) * 100},${40 - ((v - lo) / span) * 36 - 2}`)
    .join(" ");

  return (
    <div className="mt-4">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="w-full h-10" aria-hidden="true">
        <polyline points={d} fill="none" stroke="#6FA6FF" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mono-label text-faint mt-1.5">PREVIEW · {contract.ticker}</div>
    </div>
  );
}

/* ── Step 01 ────────────────────────────────────────────────────── */

function StepUniverse({ matched }: { matched: Contract[] }) {
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);
  const u = draft.universe;
  const patch = (p: Partial<Universe>) => setDraft({ universe: { ...u, ...p } });

  const [shown, setShown] = useState(matched.length);
  const raf = useRef(0);
  useEffect(() => {
    const from = shown;
    const to = matched.length;
    if (from === to) return;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 250);
      setShown(Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matched.length]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
      <div className="flex flex-col gap-6">
        <div>
          <label className="field-label mono-label text-faint" htmlFor="model-name">MODEL NAME</label>
          <input
            id="model-name"
            className="field"
            value={draft.name}
            onChange={(e) => setDraft({ name: e.target.value })}
          />
        </div>

        <div>
          <div className="field-label mono-label text-faint">VENUES</div>
          <div className="flex gap-2">
            {VENUES.map((v) => (
              <Toggle
                key={v}
                active={u.venues.includes(v)}
                onClick={() =>
                  patch({
                    venues: u.venues.includes(v)
                      ? u.venues.filter((x) => x !== v)
                      : ([...u.venues, v] as Venue[]),
                  })
                }
              >
                {v}
              </Toggle>
            ))}
          </div>
        </div>

        <div>
          <div className="field-label mono-label text-faint">CATEGORIES</div>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <Toggle
                key={c}
                small
                active={u.categories.includes(c)}
                onClick={() =>
                  patch({
                    categories: u.categories.includes(c)
                      ? u.categories.filter((x) => x !== c)
                      : ([...u.categories, c] as Category[]),
                  })
                }
              >
                {c}
              </Toggle>
            ))}
          </div>
        </div>

        <div>
          <div className="field-label mono-label text-faint">MINIMUM LIQUIDITY</div>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min={0}
              max={2_000_000}
              step={50_000}
              value={u.minLiquidity}
              onChange={(e) => patch({ minLiquidity: Number(e.target.value) })}
              className="flex-1"
              aria-label="Minimum liquidity"
            />
            <span className="mono-data text-vellum w-[72px] text-right">
              {fmtCompactMoney(u.minLiquidity)}
            </span>
          </div>
        </div>

        <div>
          <div className="field-label mono-label text-faint">DAYS TO RESOLUTION</div>
          <div className="flex items-center gap-3">
            <input
              type="number"
              className="field"
              value={u.minDays}
              min={1}
              onChange={(e) => patch({ minDays: Number(e.target.value) })}
              aria-label="Minimum days to resolution"
            />
            <span className="text-faint">—</span>
            <input
              type="number"
              className="field"
              value={u.maxDays}
              min={1}
              onChange={(e) => patch({ maxDays: Number(e.target.value) })}
              aria-label="Maximum days to resolution"
            />
          </div>
        </div>
      </div>

      <div className="fig fig-cap-on-panel p-5 h-fit">
        <span className="fig-cap fig-cap-on-panel">MATCH</span>
        <div className="mono-data-lg text-amber">{fmtInt(shown)}</div>
        <div className="mono-label text-faint mt-2">CONTRACTS MATCHED</div>
        <div className="mt-5 pt-5 border-t border-rule flex flex-col gap-2">
          {matched.slice(0, 5).map((c) => (
            <div key={c.id} className="text-[0.8125rem] leading-[1.5] text-vellum-dim truncate">
              {c.title}
            </div>
          ))}
          {matched.length > 5 && (
            <div className="mt-1 mono-label text-faint">+ {fmtInt(matched.length - 5)} MORE</div>
          )}
          {matched.length === 0 && (
            <div className="text-[0.8125rem] text-faint">No contracts match these filters.</div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Step 02 ────────────────────────────────────────────────────── */

function StepFeatures({ matched }: { matched: Contract[] }) {
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);
  const features = draft.features;
  const sample = matched[0];

  const add = (key: string) => {
    if (features.length >= MAX_FEATURES) return;
    const def = FEATURE_BY_KEY[key];
    const params: Record<string, number> = {};
    for (const p of def.params) params[p.key] = p.default;
    setDraft({ features: [...features, { key, params } as SelectedFeature] });
  };

  const warning = useMemo(() => {
    if (features.length < 2 || matched.length === 0) return null;
    const panel = getPanel({ ...draft.universe, minDays: draft.universe.minDays, maxDays: draft.universe.maxDays });
    if (panel.rows.length < 50) return null;
    const stride = Math.max(1, Math.floor(panel.rows.length / 800));
    const slim = { ...panel, rows: panel.rows.filter((_, i) => i % stride === 0) };
    const d = features.length;
    const X = buildDesignMatrix(slim, features);
    const n = slim.rows.length;
    for (let a = 0; a < d; a++) {
      for (let b = a + 1; b < d; b++) {
        const r = correlation(columnOf(X, d, a, n), columnOf(X, d, b, n));
        if (Math.abs(r) > 0.85) {
          return {
            a: FEATURE_BY_KEY[features[a].key].name,
            b: FEATURE_BY_KEY[features[b].key].name,
            r: Math.abs(r),
          };
        }
      }
    }
    return null;
  }, [features, draft.universe, matched.length]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-8">
      <div>
        <div className="mono-label text-faint mb-3">LIBRARY</div>
        {FEATURE_GROUPS.map((group) => (
          <div key={group}>
            <div className="mono-label text-faint mt-5 mb-2 first:mt-0">{group}</div>
            <div className="flex flex-col gap-2">
              {FEATURE_LIBRARY.filter((f) => f.group === group).map((f) => {
                const added = features.some((x) => x.key === f.key);
                return (
                  <div
                    key={f.key}
                    className={`flex items-start gap-3 p-3 border border-rule rounded bg-ink transition-colors ${
                      added ? "opacity-40 pointer-events-none" : "cursor-grab hover:border-rule2"
                    }`}
                    draggable={!added}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", f.key)}
                  >
                    <GripVertical size={14} className="text-faint mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[0.8125rem] text-vellum">{f.name}</div>
                      <div className="text-[0.75rem] text-faint leading-snug">{f.desc}</div>
                    </div>
                    {added ? (
                      <Check size={14} className="text-sage ml-auto shrink-0" />
                    ) : (
                      <button
                        onClick={() => add(f.key)}
                        className="ml-auto shrink-0 text-faint hover:text-amber transition-colors"
                        aria-label={`Add ${f.name}`}
                      >
                        <Plus size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div>
        <div className="mono-label text-faint mb-3">MODEL INPUTS · {features.length}</div>
        <DropZone onDropKey={add} empty={features.length === 0}>
          <Reorder.Group
            axis="y"
            values={features}
            onReorder={(v) => setDraft({ features: v })}
            className="flex flex-col gap-3"
          >
            {features.map((f) => {
              const def = FEATURE_BY_KEY[f.key];
              return (
                <Reorder.Item
                  key={f.key}
                  value={f}
                  whileDrag={{ scale: 1.02, boxShadow: "0 8px 24px rgba(0,0,0,0.5)" }}
                  className="fig p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[0.9375rem] text-vellum">{def.name}</span>
                    <button
                      onClick={() => setDraft({ features: features.filter((x) => x.key !== f.key) })}
                      className="text-faint hover:text-brick transition-colors shrink-0"
                      aria-label={`Remove ${def.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="mt-1 text-[0.75rem] text-faint">{def.desc}</div>

                  {def.params.map((p) => (
                    <div key={p.key} className="mt-4">
                      <Slider
                        label={p.label.toUpperCase()}
                        min={p.min}
                        max={p.max}
                        step={p.step}
                        value={f.params[p.key] ?? p.default}
                        onChange={(v) =>
                          setDraft({
                            features: features.map((x) =>
                              x.key === f.key ? { ...x, params: { ...x.params, [p.key]: v } } : x,
                            ),
                          })
                        }
                      />
                    </div>
                  ))}

                  <Sparkline contract={sample} feature={f} />
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        </DropZone>

        {warning && (
          <div className="mt-4 flex gap-2.5 p-3 border border-amber/45 bg-amber-soft rounded">
            <AlertTriangle size={15} className="text-amber shrink-0 mt-0.5" />
            <span className="text-[0.8125rem] leading-[1.5] text-vellum">
              {warning.a} and {warning.b} move together (r = {warning.r.toFixed(2)}). Keeping both
              adds noise, not information.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function DropZone({
  children,
  empty,
  onDropKey,
}: {
  children: React.ReactNode;
  empty: boolean;
  onDropKey: (key: string) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const key = e.dataTransfer.getData("text/plain");
        if (key) onDropKey(key);
      }}
      className={`relative min-h-[380px] border border-dashed rounded p-4 flex flex-col gap-3 transition-colors ${
        over ? "border-amber bg-amber-soft" : "border-rule2"
      }`}
    >
      {empty ? (
        <div className="relative flex-1 flex items-center justify-center overflow-hidden rounded">
          <div className="plot-grid absolute inset-0" />
          <span className="relative mono-label text-faint">DRAG FEATURES HERE</span>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/* ── Step 03 ────────────────────────────────────────────────────── */

function StepTarget({ yesRate }: { yesRate: number | null }) {
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);
  const pct = yesRate === null ? null : Math.round(yesRate * 100);

  return (
    <div className="max-w-[720px]">
      <div className="mono-label text-faint mb-4">WHAT SHOULD THE MODEL PREDICT?</div>
      <div className="flex flex-col gap-3">
        {TARGETS.map((t) => {
          const on = draft.target === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setDraft({ target: t.key as TargetKey })}
              className={`p-5 border rounded text-left transition-colors flex gap-4 items-start ${
                on ? "border-amber bg-amber-soft" : "border-rule bg-ink hover:border-rule2"
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full border shrink-0 mt-0.5 flex items-center justify-center ${
                  on ? "border-amber" : "border-rule2"
                }`}
              >
                {on && <span className="w-2 h-2 rounded-full bg-amber" />}
              </span>
              <span>
                <span className="block text-[1rem] text-vellum">{t.name}</span>
                <span className="block text-[0.8125rem] leading-[1.5] text-vellum-dim mt-1">{t.desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      {draft.target === "beats_market" && (
        <div className="mt-8">
          <div className="field-label mono-label text-faint">HOLDING PERIOD (DAYS)</div>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min={1}
              max={30}
              step={1}
              value={draft.holdingPeriod}
              onChange={(e) => setDraft({ holdingPeriod: Number(e.target.value) })}
              className="flex-1"
              aria-label="Holding period"
            />
            <span className="mono-data text-vellum w-[56px] text-right">{draft.holdingPeriod}</span>
          </div>
        </div>
      )}

      <div className="fig p-5 mt-8">
        <span className="fig-cap">LABEL BALANCE</span>
        <div className="h-10 rounded overflow-hidden flex">
          <div
            className="bg-amber flex items-center justify-center"
            style={{ width: `${pct ?? 50}%` }}
          >
            <span className="mono-label text-ink">{pct ?? "—"}% YES</span>
          </div>
          <div
            className="bg-azure flex items-center justify-center"
            style={{ width: `${100 - (pct ?? 50)}%` }}
          >
            <span className="mono-label text-ink">{pct === null ? "—" : 100 - pct}% NO</span>
          </div>
        </div>
        <p className="mt-3 text-[0.8125rem] leading-[1.5] text-vellum-dim">
          A balanced label is easier to learn. Anything past 80/20 and your model will just learn
          to guess the majority.
        </p>
      </div>
    </div>
  );
}

/* ── Step 04 ────────────────────────────────────────────────────── */

function StepAlgorithm({ folds }: { folds: number }) {
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);

  return (
    <div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {ALGORITHMS.map((a) => {
          const on = draft.algorithm === a.key;
          const params = draft.algoParams[a.key] ?? {};
          return (
            <div
              key={a.key}
              onClick={() => setDraft({ algorithm: a.key as AlgorithmKey })}
              className={`fig p-6 cursor-pointer transition-colors ${on ? "border-amber" : ""}`}
            >
              <h3 className="display-3 text-vellum">{a.name}</h3>
              <div className="mt-1 mono-label text-amber">{a.tagline}</div>
              <p className="mt-4 text-[0.8125rem] leading-[1.5] text-vellum-dim">{a.desc}</p>

              <div
                className={`mt-6 pt-5 border-t border-rule ${on ? "" : "opacity-40 pointer-events-none"}`}
              >
                {a.params.map((p) => (
                  <div key={p.key} className="mb-3">
                    <Slider
                      label={p.label.toUpperCase()}
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      value={params[p.key] ?? p.default}
                      width="w-[128px]"
                      onChange={(v) =>
                        setDraft({
                          algoParams: {
                            ...draft.algoParams,
                            [a.key]: { ...params, [p.key]: v },
                          },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="fig p-5 mt-6">
        <span className="fig-cap">VALIDATION</span>
        <div className="h-10 border border-rule rounded flex overflow-hidden">
          {(["single", "walkforward"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setDraft({ validation: v })}
              className={`flex-1 mono-label transition-colors ${
                draft.validation === v ? "bg-ink-3 text-amber" : "text-faint hover:text-vellum"
              }`}
            >
              {v === "single" ? "SINGLE SPLIT" : "WALK-FORWARD"}
            </button>
          ))}
        </div>

        {draft.validation === "walkforward" && (
          <div className="mt-5 flex flex-col gap-3">
            <Slider
              label="TRAIN WINDOW (DAYS)"
              min={30}
              max={365}
              step={5}
              value={draft.trainWindow}
              width="w-[168px]"
              onChange={(v) => setDraft({ trainWindow: v })}
            />
            <Slider
              label="TEST WINDOW (DAYS)"
              min={7}
              max={90}
              step={1}
              value={draft.testWindow}
              width="w-[168px]"
              onChange={(v) => setDraft({ testWindow: v })}
            />
            <div className="mt-1 mono-label text-faint">→ {folds} FOLDS</div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 05 ────────────────────────────────────────────────────── */

interface TrainState {
  status: "idle" | "training" | "error";
  fold: number;
  total: number;
  log: string[];
  loss: { i: number; train: number; valid: number }[];
}

function StepTrain({
  matched,
  rows,
  folds,
  state,
}: {
  matched: number;
  rows: number;
  folds: number;
  state: TrainState;
}) {
  const draft = useStore((s) => s.draft);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [state.log.length]);

  if (state.status === "training") {
    const pct = state.total > 0 ? (state.fold / state.total) * 100 : 0;
    return (
      <div className="sweep relative">
        <div className="mono-label text-amber">
          TRAINING · FOLD {Math.min(state.fold + 1, state.total)} OF {state.total}
        </div>
        <div className="mt-4 h-1 w-full bg-ink-3 rounded overflow-hidden">
          <div
            className="h-full bg-amber"
            style={{ width: `${pct}%`, transition: "width 200ms linear" }}
          />
        </div>

        <div className="fig p-5 mt-8">
          <span className="fig-cap">FIG. 09 — LOSS</span>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={state.loss} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
              <XAxis dataKey="i" hide />
              <YAxis
                tick={{ fill: "#5C6177", fontSize: 11, fontFamily: "IBM Plex Mono" }}
                tickLine={false}
                axisLine={{ stroke: "rgba(196,212,255,0.10)" }}
                width={52}
                domain={["auto", "auto"]}
                tickFormatter={(v: number) => v.toFixed(2)}
              />
              <Line type="monotone" dataKey="train" stroke="#6FA6FF" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="valid" stroke="#F2A93B" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div
          ref={logRef}
          className="fig p-4 mt-5 h-[160px] overflow-y-auto scroll-thin font-mono text-[0.75rem] text-vellum-dim flex flex-col gap-1"
        >
          {state.log.map((line, i) => (
            <div key={i}>
              <span className="text-faint mr-2">{String(i).padStart(3, "0")}</span>
              {line}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const algo = ALGORITHMS.find((a) => a.key === draft.algorithm)!;
  const target = draft.target ? TARGET_BY_KEY[draft.target] : null;

  return (
    <div className="max-w-[560px] mx-auto py-10 text-center">
      <Boxes size={30} className="text-amber mx-auto" />
      <h2 className="mt-6 display-3 text-vellum">Ready to train.</h2>
      <div className="flex flex-col gap-2 text-left mt-8">
        {[
          ["UNIVERSE", `${fmtInt(matched)} CONTRACTS`],
          ["FEATURES", String(draft.features.length)],
          ["TARGET", (target?.name ?? "—").toUpperCase()],
          ["ALGORITHM", algo.name.toUpperCase()],
          [
            "VALIDATION",
            draft.validation === "walkforward" ? `WALK-FORWARD · ${folds} FOLDS` : "SINGLE SPLIT",
          ],
          ["ROWS", fmtInt(rows)],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between py-2 border-b border-rule gap-4">
            <span className="mono-label text-faint">{k}</span>
            <span className="mono-data text-vellum text-right">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── The wizard ─────────────────────────────────────────────────── */

export default function ModelBuilder() {
  const draft = useStore((s) => s.draft);
  const setDraft = useStore((s) => s.setDraft);
  const addModel = useStore((s) => s.addModel);
  const addRun = useStore((s) => s.addRun);
  const resetDraft = useStore((s) => s.resetDraft);
  const pushToast = useStore((s) => s.pushToast);
  const maxPosition = useStore((s) => s.settings.maxPosition);
  const navigate = useNavigate();

  const [train, setTrain] = useState<TrainState>({
    status: "idle",
    fold: 0,
    total: 0,
    log: [],
    loss: [],
  });

  const matched = useMemo(() => matchUniverse(draft.universe), [draft.universe]);

  // The panel is only needed from step 3 onward; building it scans every bar
  // of every matched contract, so it stays behind the step gate.
  const panel = useMemo(
    () => (draft.step >= 3 ? getPanel(draft.universe) : null),
    [draft.universe, draft.step],
  );

  const cfg: RunConfig = useMemo(
    () => ({
      features: draft.features,
      target: draft.target ?? "resolves_yes",
      holdingPeriod: draft.holdingPeriod,
      algorithm: draft.algorithm,
      algoParams: draft.algoParams[draft.algorithm] ?? {},
      validation: draft.validation,
      trainWindow: draft.trainWindow,
      testWindow: draft.testWindow,
      maxPosition,
      seed: seedFromName(draft.name),
    }),
    [draft, maxPosition],
  );

  const folds = useMemo(() => (panel ? planFolds(panel, cfg).length : 0), [panel, cfg]);

  const yesRate = useMemo(() => {
    if (!panel || panel.rows.length === 0 || !draft.target) return null;
    const prep = preparePanel(panel, cfg);
    let s = 0;
    for (let i = 0; i < prep.n; i++) s += prep.y[i];
    return prep.n > 0 ? s / prep.n : null;
  }, [panel, cfg, draft.target]);

  /* ── validation ── */
  const blocker = (() => {
    if (draft.step === 1) {
      if (draft.universe.venues.length === 0) return "SELECT AT LEAST ONE VENUE";
      if (draft.universe.categories.length === 0) return "SELECT AT LEAST ONE CATEGORY";
      if (matched.length < 50) return "WIDEN YOUR FILTERS — NEED AT LEAST 50 CONTRACTS";
      return null;
    }
    if (draft.step === 2) {
      if (draft.features.length === 0) return "ADD AT LEAST ONE FEATURE";
      if (draft.features.length > MAX_FEATURES) return `AT MOST ${MAX_FEATURES} FEATURES`;
      return null;
    }
    if (draft.step === 3) return draft.target ? null : "CHOOSE A TARGET";
    return null;
  })();

  const stepStatus = (i: number): string => {
    switch (i) {
      case 0: return matched.length >= 50 ? `${fmtInt(matched.length)} contracts` : "Not set";
      case 1: return draft.features.length ? `${draft.features.length} features` : "Not set";
      case 2: return draft.target ? TARGET_BY_KEY[draft.target].name : "Not set";
      case 3: return ALGORITHMS.find((a) => a.key === draft.algorithm)!.name.split(" ")[0];
      default: return blocker ? "Blocked" : "Ready";
    }
  };
  const stepComplete = (i: number) =>
    i === 0 ? matched.length >= 50
    : i === 1 ? draft.features.length > 0
    : i === 2 ? draft.target !== null
    : i === 3 ? true
    : false;

  const reachable = (i: number) => i === 0 || Array.from({ length: i }, (_, k) => stepComplete(k)).every(Boolean);

  /* ── training state machine (§6.8) ── */
  const runTraining = () => {
    if (!panel) return;
    let prep: Prepared;
    let plan: ReturnType<typeof planFolds>;
    try {
      prep = preparePanel(panel, cfg);
      plan = planFolds(panel, cfg);
    } catch (err) {
      pushToast("warn", `Training stopped: ${(err as Error).message}. Your model definition is saved.`);
      return;
    }

    const outcomes: FoldOutcome[] = [];
    const t0 = performance.now();
    setTrain({
      status: "training",
      fold: 0,
      total: plan.length,
      log: ["initializing weights"],
      loss: [],
    });

    let i = 0;
    const step = () => {
      try {
        if (i >= plan.length) {
          const names = draft.features.map((f) => ({
            key: f.key,
            name: FEATURE_BY_KEY[f.key].name,
          }));
          const result = assembleRun(prep, cfg, outcomes, names);
          const secs = ((performance.now() - t0) / 1000).toFixed(1);

          setTrain((s) => ({
            ...s,
            log: [...s.log, "computing feature importances", "charging fees and spread", `done · ${secs}s`],
          }));

          const modelId = `m-${draft.name}-${Date.now()}`;
          const runId = `r-${Date.now()}`;
          addModel({
            id: modelId,
            name: draft.name,
            algorithm: draft.algorithm,
            algoParams: cfg.algoParams,
            features: draft.features,
            target: cfg.target,
            holdingPeriod: draft.holdingPeriod,
            validation: draft.validation,
            trainWindow: draft.trainWindow,
            testWindow: draft.testWindow,
            universe: draft.universe,
            status: "draft",
            sharpe: result.sharpe,
            brier: result.oos.brier,
            createdAt: new Date().toISOString().slice(0, 10),
            runId,
          });
          addRun({
            id: runId,
            modelId,
            modelName: draft.name,
            algorithm: draft.algorithm,
            featureNames: names,
            finishedAt: new Date().toISOString().slice(0, 10),
            result,
          });

          setTrain((s) => ({ ...s, status: "idle" }));
          resetDraft();
          navigate(`/app/backtest/${runId}`);
          return;
        }

        const fold = plan[i];
        const outcome = runFold(prep, cfg, fold);
        const lines: string[] = [];
        if (outcome) {
          outcomes.push(outcome);
          const first = outcome.loss[0]?.train ?? 0;
          const last = outcome.loss[outcome.loss.length - 1]?.train ?? 0;
          lines.push(
            `fold ${i + 1}/${plan.length} · train ${fmtInt(outcome.trainIdx.length)} rows · test ${fmtInt(outcome.testIdx.length)} rows`,
            `fold ${i + 1}/${plan.length} · logloss ${first.toFixed(4)} → ${last.toFixed(4)}`,
          );
        } else {
          lines.push(`fold ${i + 1}/${plan.length} · skipped, not enough rows`);
        }

        setTrain((s) => ({
          ...s,
          fold: i + 1,
          log: [...s.log, ...lines],
          loss: outcome
            ? [
                ...s.loss,
                ...outcome.loss.map((l, k) => ({
                  i: s.loss.length + k,
                  train: l.train,
                  valid: outcome.validLoss,
                })),
              ]
            : s.loss,
        }));

        i++;
        setTimeout(step, 220);
      } catch (err) {
        setTrain((s) => ({ ...s, status: "error" }));
        pushToast("warn", `Training stopped: ${(err as Error).message}. Your model definition is saved.`);
      }
    };

    setTimeout(step, 220);
  };

  const training = train.status === "training";
  const onPrimary = () => {
    if (draft.step < 5) setDraft({ step: draft.step + 1 });
    else runTraining();
  };

  return (
    <div className="p-6">
      <div className="fig p-0 mb-6 overflow-hidden">
        <div className="flex divide-x divide-rule overflow-x-auto">
          {STEP_NAMES.map((name, i) => {
            const active = draft.step === i + 1;
            const done = stepComplete(i) && !active;
            const locked = !reachable(i);
            return (
              <button
                key={name}
                disabled={locked || training}
                onClick={() => !locked && setDraft({ step: i + 1 })}
                className={`flex-1 min-w-[150px] h-[70px] px-5 flex flex-col justify-center text-left transition-colors duration-150 relative ${
                  active ? "bg-ink-3" : ""
                } ${locked ? "cursor-not-allowed" : "cursor-pointer"}`}
              >
                <span
                  className={`mono-label flex items-center gap-1.5 ${
                    active ? "text-amber" : done ? "text-sage" : "text-faint"
                  }`}
                >
                  {done && <Check size={11} />}
                  {String(i + 1).padStart(2, "0")} {name}
                </span>
                <span
                  className={`text-[0.75rem] mt-1.5 truncate ${
                    stepComplete(i) || active ? "text-vellum-dim" : "text-faint"
                  }`}
                >
                  {stepStatus(i)}
                </span>
                {active && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-amber" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="fig p-6 min-h-[520px]">
        <span className="fig-cap">FIG. 08 — MODEL DEFINITION</span>
        {draft.step === 1 && <StepUniverse matched={matched} />}
        {draft.step === 2 && <StepFeatures matched={matched} />}
        {draft.step === 3 && <StepTarget yesRate={yesRate} />}
        {draft.step === 4 && <StepAlgorithm folds={folds} />}
        {draft.step === 5 && (
          <StepTrain
            matched={matched.length}
            rows={panel?.rows.length ?? 0}
            folds={folds}
            state={train}
          />
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-4 flex-wrap">
        {draft.step > 1 && !training ? (
          <button className="btn btn-ghost" onClick={() => setDraft({ step: draft.step - 1 })}>
            <ArrowLeft size={16} />
            Back
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-4 ml-auto">
          {blocker && <span className="mono-label text-faint">{blocker}</span>}
          <motion.button
            className="btn btn-primary"
            disabled={!!blocker || training}
            onClick={onPrimary}
            whileTap={{ scale: 0.99 }}
          >
            {draft.step < 5 ? "Continue" : training ? "Training…" : "Train model"}
          </motion.button>
        </div>
      </div>
    </div>
  );
}
