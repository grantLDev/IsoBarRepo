import { Boxes } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { getMarkets } from "@/data/provider";
import { fmtCents, fmtMoney, fmtSignedPct } from "@/lib/format";
import { useStore } from "@/store/useStore";

const TOOLTIP = {
  contentStyle: {
    background: "#181D30",
    border: "1px solid rgba(196,212,255,0.20)",
    borderRadius: 4,
    fontFamily: "IBM Plex Mono",
    fontSize: 12,
    color: "#E8E4D8",
  },
  cursor: { stroke: "rgba(196,212,255,0.20)", strokeDasharray: "3 3" },
};

const TICK = { fill: "#5C6177", fontSize: 11, fontFamily: "IBM Plex Mono" };
const AXIS_LINE = { stroke: "rgba(196,212,255,0.10)" };

const STATUS_CHIP: Record<string, string> = {
  live: "chip chip-sage",
  draft: "chip",
  training: "chip chip-azure",
  retired: "chip chip-brick",
};
const STATUS_LABEL: Record<string, string> = {
  live: "LIVE · PAPER",
  draft: "DRAFT",
  training: "TRAINING",
  retired: "RETIRED",
};

function Kpi({ cap, label, value, foot }: { cap: string; label: string; value: string; foot: React.ReactNode }) {
  return (
    <div className="fig p-5">
      <span className="fig-cap">{cap}</span>
      <div className="mono-label text-faint">{label}</div>
      <div className="mt-3 mono-data-lg text-vellum">{value}</div>
      <div className="mt-3">{foot}</div>
    </div>
  );
}

export default function Dashboard() {
  const models = useStore((s) => s.models);
  const runs = useStore((s) => s.runs);
  const deployments = useStore((s) => s.deployments);
  const watchlist = useStore((s) => s.watchlist);
  const paperBalance = useStore((s) => s.paperBalance);
  const navigate = useNavigate();
  const [range, setRange] = useState<"1M" | "3M" | "ALL">("ALL");

  // Whatever the user trained most recently. There is no longer a seeded
  // "demo" run to fall back on — the workspace starts genuinely empty.
  const latest = runs[0];
  const equity = useMemo(() => {
    const all = latest?.result.equity ?? [];
    const take = range === "1M" ? 20 : range === "3M" ? 40 : all.length;
    return all.slice(Math.max(0, all.length - take));
  }, [latest, range]);

  const bestSharpe = models.reduce(
    (best, m) => (m.sharpe !== null && (best === null || m.sharpe > best.sharpe!) ? m : best),
    null as (typeof models)[number] | null,
  );
  const openPositions = deployments.reduce((n, d) => n + d.positions.length, 0);
  const liveMarkets = getMarkets();
  const watched = watchlist
    .map((id) => liveMarkets.find((m) => m.id === id))
    .filter(Boolean) as ReturnType<typeof getMarkets>;

  return (
    <div className="p-6 flex flex-col gap-6 max-w-[1400px]">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi
          cap="FIG. 01"
          label="PAPER EQUITY"
          value={fmtMoney(paperBalance)}
          foot={
            // Was a hardcoded "+4.13%". Nothing computes a paper P/L yet, and
            // inventing one on the dashboard is the same class of fiction the
            // seeded backtest reports were.
            <span className="mono-label text-faint">
              {deployments.length > 0 ? "PAPER TRADING" : "NO DEPLOYMENTS"}
            </span>
          }
        />
        <Kpi
          cap="FIG. 02"
          label="OPEN POSITIONS"
          value={String(openPositions)}
          foot={<span className="mono-label text-faint">ACROSS {deployments.length} MODELS</span>}
        />
        <Kpi
          cap="FIG. 03"
          label="MODELS TRAINED"
          value={String(runs.length)}
          foot={
            <span className="mono-label text-faint">
              {deployments.filter((d) => d.status === "running").length} DEPLOYED
            </span>
          }
        />
        <Kpi
          cap="FIG. 04"
          label="BEST SHARPE"
          value={bestSharpe?.sharpe?.toFixed(2) ?? "—"}
          foot={
            <span className="mono-label text-faint truncate block">
              {(bestSharpe?.name ?? "NO MODELS").toUpperCase()}
            </span>
          }
        />
      </div>

      <div className="fig p-5">
        <span className="fig-cap">FIG. 05 — PAPER ACCOUNT EQUITY</span>
        <div className="flex items-center justify-between gap-4 mb-5 flex-wrap">
          <h2 className="display-3 text-vellum">Account equity</h2>
          <div className="border border-rule rounded flex">
            {(["1M", "3M", "ALL"] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`h-7 px-3 mono-label transition-colors ${
                  range === r ? "bg-ink-3 text-vellum" : "text-faint hover:text-vellum"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <ResponsiveContainer width="100%" height={280}>
          <AreaChart data={equity} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="eqFillApp" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(242,169,59,0.28)" />
                <stop offset="100%" stopColor="rgba(242,169,59,0)" />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
            <XAxis dataKey="d" tick={TICK} axisLine={AXIS_LINE} tickLine={false} minTickGap={40} />
            <YAxis
              tick={TICK}
              axisLine={AXIS_LINE}
              tickLine={false}
              width={72}
              domain={["auto", "auto"]}
              tickFormatter={(v: number) => "$" + Math.round(v).toLocaleString()}
            />
            <Tooltip {...TOOLTIP} formatter={(v: number) => ["$" + v.toLocaleString(), "Equity"]} />
            <Area
              type="monotone"
              dataKey="v"
              stroke="#F2A93B"
              strokeWidth={1.75}
              fill="url(#eqFillApp)"
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_1fr] gap-6">
        <div className="fig p-5">
          <span className="fig-cap">FIG. 06 — MODELS</span>
          <h2 className="display-3 text-vellum mb-4">Your models</h2>

          {models.length === 0 ? (
            <div className="relative py-16 text-center overflow-hidden rounded">
              <div className="plot-grid absolute inset-0" />
              <div className="relative">
                <Boxes size={28} className="text-faint mx-auto" />
                <div className="mt-4 text-vellum">No models yet.</div>
                <p className="mt-2 text-[0.8125rem] text-vellum-dim">
                  Pick a universe, add three features, and train. It takes about ten minutes.
                </p>
                <Link to="/app/build" className="btn btn-primary btn-sm mt-5">
                  Build a model
                </Link>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Algorithm</th>
                    <th className="text-right">Sharpe</th>
                    <th className="text-right">Brier</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => (
                    <tr key={m.id}>
                      <td className="text-vellum">{m.name}</td>
                      <td className="text-vellum-dim">
                        {m.algorithm === "logit" ? "Logistic" : "Boosted stumps"}
                      </td>
                      <td className={`num ${(m.sharpe ?? 0) >= 0 ? "text-sage" : "text-brick"}`}>
                        {m.sharpe?.toFixed(2) ?? "—"}
                      </td>
                      <td className="num text-vellum-dim">{m.brier?.toFixed(3) ?? "—"}</td>
                      <td>
                        <span className={STATUS_CHIP[m.status]}>{STATUS_LABEL[m.status]}</span>
                      </td>
                      <td className="text-right">
                        <button
                          className="btn btn-quiet btn-sm"
                          disabled={!m.runId}
                          onClick={() => m.runId && navigate(`/app/backtest/${m.runId}`)}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="fig p-5">
          <span className="fig-cap">FIG. 07 — WATCHLIST</span>
          <h2 className="display-3 text-vellum mb-2">Watchlist</h2>
          {watched.map((c) => {
            const p = c.series.p;
            const last = p[p.length - 1];
            const change = (last - p[p.length - 2]) / p[p.length - 2];
            return (
              <div
                key={c.id}
                className="flex items-center justify-between gap-4 py-3 border-b border-rule last:border-0"
              >
                <div className="min-w-0 max-w-[60%]">
                  <div className="text-[0.8125rem] text-vellum truncate">{c.title}</div>
                  <div className="mono-label text-faint mt-1">{c.ticker}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="mono-data text-vellum">{fmtCents(last)}</div>
                  <div className={`mono-label mt-1 ${change >= 0 ? "text-sage" : "text-brick"}`}>
                    {fmtSignedPct(change)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
