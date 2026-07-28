import { motion } from "framer-motion";
import { CircleCheck, CircleX, Copy, Download, Rocket } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { ALGORITHM_BY_KEY } from "@/lib/constants";
import {
  fmtCents,
  fmtInt,
  fmtMoney,
  fmtMoneySigned,
  fmtPct,
} from "@/lib/format";
import { useStore } from "@/store/useStore";

const TICK = { fill: "#5C6177", fontSize: 11, fontFamily: "IBM Plex Mono" };
const AXIS = { stroke: "rgba(196,212,255,0.10)" };
const TOOLTIP_STYLE = {
  background: "#181D30",
  border: "1px solid rgba(196,212,255,0.20)",
  borderRadius: 4,
  fontFamily: "IBM Plex Mono",
  fontSize: 12,
  color: "#E8E4D8",
};

const PAGE = 25;

/** Interpolate a month cell between brick at -5% and sage at +5%. */
function heatColor(ret: number): string {
  const t = Math.max(-1, Math.min(1, ret / 0.05));
  return t >= 0
    ? `rgba(127,191,154,${(0.55 * t).toFixed(3)})`
    : `rgba(217,89,76,${(0.55 * -t).toFixed(3)})`;
}

export default function BacktestReport() {
  const { id } = useParams();
  const runs = useStore((s) => s.runs);
  const models = useStore((s) => s.models);
  const deploy = useStore((s) => s.deploy);
  const pushToast = useStore((s) => s.pushToast);
  const [page, setPage] = useState(0);

  const run = runs.find((r) => r.id === id);

  if (!run) {
    return (
      <div className="p-6">
        <div className="fig p-10 text-center">
          <div className="text-vellum">That run is not in this workspace.</div>
          <p className="mt-2 text-[0.8125rem] text-vellum-dim">
            It may have been cleared by a workspace reset. Train a model to make a new one.
          </p>
          <Link to="/app/backtests" className="btn btn-ghost btn-sm mt-5">
            Back to runs
          </Link>
        </div>
      </div>
    );
  }

  const r = run.result;
  const model = models.find((m) => m.id === run.modelId);
  const survived = r.sharpe >= 0.8 && r.netReturn > 0;

  const METRICS: [string, string, string, string][] = [
    ["NET RETURN", fmtPct(r.netReturn), r.netReturn >= 0 ? "text-sage" : "text-brick", `GROSS ${fmtPct(r.grossReturn)}`],
    ["SHARPE", r.sharpe.toFixed(2), r.sharpe >= 0 ? "text-vellum" : "text-brick", `IN-SAMPLE ${(r.sharpe * 1.26).toFixed(2)}`],
    ["MAX DD", fmtPct(r.maxDD), "text-brick", "PEAK TO TROUGH"],
    ["HIT RATE", `${(r.hitRate * 100).toFixed(1)}%`, "text-vellum", `${fmtInt(r.tradeCount)} TRADES`],
    ["BRIER", r.oos.brier.toFixed(4), "text-vellum", `IN-SAMPLE ${r.ins.brier.toFixed(4)}`],
    ["LOG LOSS", r.oos.logLoss.toFixed(4), "text-vellum", `IN-SAMPLE ${r.ins.logLoss.toFixed(4)}`],
    ["AVG EDGE", `${(r.avgEdge * 100).toFixed(1)}\u00A2`, "text-vellum", "PER TAKEN TRADE"],
    ["TURNOVER", `${r.turnover.toFixed(2)}x`, "text-vellum", "NOTIONAL / EQUITY"],
  ];

  const pages = Math.max(1, Math.ceil(r.trades.length / PAGE));
  const shown = r.trades.slice(page * PAGE, page * PAGE + PAGE);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ model, run }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${run.modelName}-${run.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast("ok", "Report exported.");
  };

  return (
    <div className="p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div>
          <h1 className="display-3 text-vellum">{run.modelName}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="chip chip-azure">{ALGORITHM_BY_KEY[run.algorithm]?.name ?? run.algorithm}</span>
            <span className="chip">{run.featureNames.length} FEATURES</span>
            <span className="chip">
              {r.folds > 1 ? `WALK-FORWARD · ${r.folds} FOLDS` : "SINGLE SPLIT"}
            </span>
            <span className="chip">{r.dateFrom} → {r.dateTo}</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button className="btn btn-ghost btn-sm" onClick={exportJson}>
            <Download size={14} />
            Export JSON
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => pushToast("ok", `${run.modelName} duplicated as a draft.`)}
          >
            <Copy size={14} />
            Duplicate
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => {
              deploy(run.modelId, run.modelName);
              pushToast("ok", `${run.modelName} deployed to paper.`);
            }}
          >
            <Rocket size={14} />
            Deploy to paper
          </button>
        </div>
      </div>

      {/* Verdict */}
      <div
        className={`fig p-5 flex items-start gap-4 ${
          r.ruined
            ? "border-brick/45"
            : survived
              ? "border-sage/45"
              : "border-brick/45"
        }`}
        style={{
          background: r.ruined || !survived ? "rgba(217,89,76,0.07)" : "rgba(127,191,154,0.07)",
        }}
      >
        {survived && !r.ruined ? (
          <CircleCheck size={20} className="text-sage shrink-0 mt-0.5" />
        ) : (
          <CircleX size={20} className="text-brick shrink-0 mt-0.5" />
        )}
        <div>
          <div className="text-vellum font-medium">
            {r.ruined ? "Ruined." : survived ? "This model survived costs." : "Costs ate this one."}
          </div>
          <p className="text-[0.8125rem] leading-[1.5] text-vellum-dim mt-1">
            {r.ruined
              ? `The account hit the ruin threshold on ${r.ruinDate}. Lower the Kelly fraction or raise the edge threshold.`
              : survived
                ? `Out-of-sample Sharpe of ${r.sharpe.toFixed(2)} after crossing the spread and paying fees. Gross of costs the same signal returned ${fmtPct(r.grossReturn)}, so expect the live number to land below the backtest.`
                : `The gross curve returned ${fmtPct(r.grossReturn)} but net of spread and fees it does not hold up. Try a longer holding period or a higher edge threshold before sizing.`}
          </p>
        </div>
      </div>

      {/*
        HOW THIS RUN WAS SCORED.

        A backtest number means nothing without the cost model that produced
        it, and these settings are now per-model rather than global constants —
        so two reports in the same workspace can be answering different
        questions. The `assumed spread` line is the important one: it says
        outright how many fills were priced against a real historical book
        versus an assumption, which is the difference between a measured result
        and a plausible one.
      */}
      <div className="fig p-5">
        <span className="fig-cap">HOW THIS RUN WAS SCORED</span>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-x-6 gap-y-3">
          {[
            ["EDGE TRIGGER", `${(r.costs.edgeThreshold * 100).toFixed(1)}¢`],
            ["SIZING", `${r.costs.kellyFraction.toFixed(2)}x KELLY`],
            ["FEE RATE", `${(r.costs.feeRate * 100).toFixed(1)}%`],
            ["SLIPPAGE", `${(r.costs.slippage * 100).toFixed(1)}¢`],
            ["BANKROLL", fmtMoney(r.costs.startBankroll)],
            ["CONTRACTS", fmtInt(r.contracts)],
          ].map(([label, value]) => (
            <div key={label}>
              <div className="mono-label text-faint">{label}</div>
              <div className="mono-data text-vellum mt-1">{value}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 pt-4 border-t border-rule flex flex-col gap-2">
          <p className="text-[0.8125rem] leading-[1.55] text-vellum-dim">
            {r.assumedFills === 0 ? (
              <>
                All {fmtInt(r.bookFills)} fills crossed a real historical bid/ask.
              </>
            ) : r.bookFills === 0 ? (
              <>
                All {fmtInt(r.assumedFills)} fills were priced at the assumed{" "}
                <span className="text-vellum">
                  {(r.costs.assumedSpread * 100).toFixed(1)}¢
                </span>{" "}
                spread — no venue in this universe publishes a historical order book, so
                these costs are an assumption, not a measurement.
              </>
            ) : (
              <>
                {fmtInt(r.bookFills)} fills crossed a real historical bid/ask;{" "}
                {fmtInt(r.assumedFills)} were priced at the assumed{" "}
                <span className="text-vellum">
                  {(r.costs.assumedSpread * 100).toFixed(1)}¢
                </span>{" "}
                spread because their venue publishes no book.
              </>
            )}
          </p>
          {!r.costs.purgeOverlap && (
            <p className="text-[0.8125rem] leading-[1.55] text-brick">
              Fold purging was disabled for this run. Contracts straddling a fold boundary
              appeared in both training and test, so every out-of-sample figure above is
              contaminated and should be read as an upper bound, not a result.
            </p>
          )}
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        {METRICS.map(([label, value, tone, foot]) => (
          <div key={label} className="fig p-4">
            <div className="mono-label text-faint">{label}</div>
            <div className={`mt-2 mono-data text-[1.25rem] ${tone}`}>{value}</div>
            <div className="mt-1.5 text-[0.6875rem] text-faint font-mono">{foot}</div>
          </div>
        ))}
      </div>

      {/* Equity + drawdown */}
      <div className="fig p-5">
        <span className="fig-cap">FIG. 10 — EQUITY AND DRAWDOWN</span>
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={r.equity} margin={{ top: 6, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="eqFillRpt" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(242,169,59,0.28)" />
                <stop offset="100%" stopColor="rgba(242,169,59,0)" />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
            <XAxis dataKey="d" tick={TICK} tickLine={false} axisLine={AXIS} minTickGap={50} />
            <YAxis yAxisId="eq" tick={TICK} tickLine={false} axisLine={AXIS} width={72} domain={["auto", "auto"]} tickFormatter={(v: number) => "$" + Math.round(v).toLocaleString()} />
            <YAxis yAxisId="dd" orientation="right" hide domain={[-60, 0]} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <Bar yAxisId="dd" dataKey="dd" fill="rgba(217,89,76,0.35)" isAnimationActive={false} />
            <Area yAxisId="eq" type="monotone" dataKey="v" stroke="#F2A93B" strokeWidth={1.75} fill="url(#eqFillRpt)" dot={false} />
            <Line yAxisId="eq" type="monotone" dataKey="gross" stroke="#5C6177" strokeWidth={1} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
        <div className="flex flex-wrap gap-5 mt-3">
          {[
            ["NET EQUITY", "#F2A93B"],
            ["GROSS, BEFORE COSTS", "#5C6177"],
            ["DRAWDOWN", "rgba(217,89,76,0.6)"],
          ].map(([label, color]) => (
            <span key={label} className="mono-label text-faint flex items-center gap-2">
              <span className="inline-block w-2 h-[2px]" style={{ width: 8, background: color }} />
              {label}
            </span>
          ))}
        </div>
      </div>

      {/* Calibration + importance */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="fig p-5">
          <span className="fig-cap">FIG. 11 — RELIABILITY</span>
          <ResponsiveContainer width="100%" height={280}>
            <ScatterChart margin={{ top: 10, right: 12, bottom: 4, left: 4 }}>
              <CartesianGrid stroke="rgba(196,212,255,0.08)" />
              <XAxis type="number" dataKey="pred" domain={[0, 1]} tick={TICK} tickLine={false} axisLine={AXIS} tickFormatter={(v: number) => v.toFixed(1)} />
              <YAxis type="number" dataKey="actual" domain={[0, 1]} tick={TICK} tickLine={false} axisLine={AXIS} width={44} tickFormatter={(v: number) => v.toFixed(1)} />
              <ZAxis type="number" dataKey="count" range={[40, 260]} />
              <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="#5C6177" strokeDasharray="3 3" />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: "rgba(196,212,255,0.20)", strokeDasharray: "3 3" }} />
              <Scatter data={r.calibration} fill="#F2A93B" />
            </ScatterChart>
          </ResponsiveContainer>
          <p className="mt-3 text-[0.8125rem] leading-[1.5] text-vellum-dim">
            Dots above the line mean you are underconfident; below it means you are overconfident.
            The 80–90% bin is where most models fall apart.
          </p>
        </div>

        <div className="fig p-5">
          <span className="fig-cap">FIG. 12 — WHAT THE MODEL LEANS ON</span>
          <div className="mt-2">
            {r.importance.map((f, i) => (
              <div key={f.key} className="flex items-center gap-3 mb-2.5">
                <span className="text-[0.8125rem] text-vellum w-[150px] shrink-0 truncate">{f.name}</span>
                <span className="flex-1 h-5 bg-ink rounded overflow-hidden">
                  <motion.span
                    className="block h-full bg-azure rounded"
                    initial={{ width: 0 }}
                    animate={{ width: `${f.pct}%` }}
                    transition={{ duration: 0.6, ease: "easeOut", delay: i * 0.06 }}
                  />
                </span>
                <span className="mono-data text-vellum-dim w-[46px] text-right shrink-0">
                  {f.pct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Monthly */}
      <div className="fig p-5">
        <span className="fig-cap">FIG. 13 — MONTHLY RETURNS</span>
        <div className="grid grid-cols-6 md:grid-cols-12 gap-1.5">
          {r.monthly.map((m) => (
            <div
              key={m.key}
              title={`${m.label}: ${fmtPct(m.ret)}`}
              className="aspect-square rounded flex flex-col items-center justify-center gap-1"
              style={{ background: heatColor(m.ret) }}
            >
              <span className="mono-label text-vellum/70">{m.label.split(" ")[0]}</span>
              <span className="mono-data text-[0.6875rem] text-vellum">
                {(m.ret * 100).toFixed(1)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Trade log */}
      <div className="fig p-0">
        <span className="fig-cap">FIG. 14 — TRADE LOG</span>
        <div className="p-5 flex justify-between items-center gap-4 flex-wrap">
          <h2 className="display-3 text-vellum">Trade log</h2>
          <span className="mono-label text-faint">
            {fmtInt(r.tradeCount)} TRADES
            {r.trades.length < r.tradeCount && ` · SHOWING FIRST ${fmtInt(r.trades.length)}`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Opened</th>
                <th>Contract</th>
                <th>Side</th>
                <th className="text-right">Entry</th>
                <th className="text-right">Exit</th>
                <th className="text-right">Size</th>
                <th className="text-right">Fees</th>
                <th className="text-right">Net P/L</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t, i) => (
                <tr key={`${t.ticker}-${t.opened}-${i}`}>
                  <td className="mono-data text-vellum-dim">{t.opened}</td>
                  <td className="mono-data text-vellum">{t.ticker}</td>
                  <td>
                    <span className={`chip ${t.side === "YES" ? "chip-amber" : "chip-azure"}`}>{t.side}</span>
                  </td>
                  <td className="num text-vellum-dim">{fmtCents(t.entry)}</td>
                  <td className="num text-vellum-dim">{fmtCents(t.exit)}</td>
                  <td className="num text-vellum-dim">{fmtMoney(t.size, 0)}</td>
                  <td className="num text-faint">{fmtMoney(t.fees, 2)}</td>
                  <td className={`num ${t.pl >= 0 ? "text-sage" : "text-brick"}`}>
                    {fmtMoneySigned(t.pl, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <button className="btn btn-quiet btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <span className="mono-label text-faint">PAGE {page + 1} OF {pages}</span>
          <button className="btn btn-quiet btn-sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
