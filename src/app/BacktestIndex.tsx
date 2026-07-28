import { LineChart, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { ALGORITHMS } from "@/lib/constants";
import { fmtPct } from "@/lib/format";
import { useStore } from "@/store/useStore";

export default function BacktestIndex() {
  const runs = useStore((s) => s.runs);
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [algo, setAlgo] = useState("all");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return runs.filter(
      (r) =>
        (algo === "all" || r.algorithm === algo) &&
        (needle === "" ||
          r.modelName.toLowerCase().includes(needle) ||
          r.id.toLowerCase().includes(needle)),
    );
  }, [runs, q, algo]);

  return (
    <div className="p-6">
      <div className="fig p-4 flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
          <input
            className="field w-[260px] pl-9"
            placeholder="Search runs or models"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search runs"
          />
        </div>
        <select className="field w-auto pr-8" value={algo} onChange={(e) => setAlgo(e.target.value)} aria-label="Algorithm">
          <option value="all">All algorithms</option>
          {ALGORITHMS.map((a) => (
            <option key={a.key} value={a.key}>{a.name}</option>
          ))}
        </select>
        <span className="ml-auto mono-label text-faint">{rows.length} RUNS</span>
      </div>

      <div className="fig mt-6 p-0">
        <span className="fig-cap">FIG. 15 — RUNS</span>
        {rows.length === 0 ? (
          <div className="relative py-16 text-center overflow-hidden rounded">
            <div className="plot-grid absolute inset-0" />
            <div className="relative">
              <LineChart size={28} className="text-faint mx-auto" />
              <div className="mt-4 text-vellum">No runs yet.</div>
              <p className="mt-2 text-[0.8125rem] text-vellum-dim">
                A run appears here every time you train a model.
              </p>
              <Link to="/app/build" className="btn btn-primary btn-sm mt-5">Build a model</Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Model</th>
                  <th>Algorithm</th>
                  <th className="text-right">Net</th>
                  <th className="text-right">Sharpe</th>
                  <th className="text-right">Max DD</th>
                  <th>Finished</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => navigate(`/app/backtest/${r.id}`)}
                  >
                    <td className="mono-data text-vellum">{r.id}</td>
                    <td className="text-vellum-dim">{r.modelName}</td>
                    <td className="text-vellum-dim">
                      {r.algorithm === "logit" ? "Logistic" : "Boosted stumps"}
                    </td>
                    <td className={`num ${r.result.netReturn >= 0 ? "text-sage" : "text-brick"}`}>
                      {fmtPct(r.result.netReturn)}
                    </td>
                    <td className="num text-vellum">{r.result.sharpe.toFixed(2)}</td>
                    <td className="num text-brick">{fmtPct(r.result.maxDD)}</td>
                    <td className="mono-data text-vellum-dim">{r.finishedAt}</td>
                    <td className="text-right">
                      <span className="btn btn-quiet btn-sm">Open</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
