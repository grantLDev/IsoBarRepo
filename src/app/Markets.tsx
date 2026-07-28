import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { getHistory, getMarkets, TODAY, type Contract } from "@/data/provider";
import { CATEGORIES, VENUES } from "@/lib/constants";
import { fmtCents, fmtCompactMoney, fmtSignedPct } from "@/lib/format";
import { useStore } from "@/store/useStore";

type SortKey = "yes" | "d24" | "liquidity" | "resolve";

const TICK = { fill: "#5C6177", fontSize: 11, fontFamily: "IBM Plex Mono" };

const lastOf = (c: Contract) => c.series.p[c.series.p.length - 1];
const changeOf = (c: Contract) => {
  const p = c.series.p;
  return (p[p.length - 1] - p[p.length - 2]) / p[p.length - 2];
};

function Drawer({ contract, onClose }: { contract: Contract; onClose: () => void }) {
  const pushToast = useStore((s) => s.pushToast);
  const bars = useMemo(() => getHistory(contract.id).slice(-180), [contract.id]);
  const t = contract.series.p.length - 1;
  const spread = contract.series.ask[t] - contract.series.bid[t];
  const yesDepth = contract.series.yesDepth[t];
  const noDepth = contract.series.noDepth[t];
  const maxDepth = Math.max(yesDepth, noDepth);

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/50 z-40"
        onClick={onClose}
      />
      <motion.aside
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "tween", duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="fixed inset-y-0 right-0 w-full max-w-[520px] bg-ink-2 border-l border-rule z-50 overflow-y-auto scroll-thin"
      >
        <div className="p-5 border-b border-rule flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="display-3 text-vellum">{contract.title}</h2>
            <div className="mono-label text-faint mt-1">
              {contract.venue} · {contract.ticker}
            </div>
          </div>
          <button className="btn btn-quiet btn-sm px-2 shrink-0" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-5">
          <div className="fig fig-cap-on-panel p-4">
            <span className="fig-cap fig-cap-on-panel">FIG. A — YES PRICE HISTORY</span>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={bars} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
                <XAxis dataKey="date" tick={TICK} tickLine={false} axisLine={{ stroke: "rgba(196,212,255,0.10)" }} minTickGap={50} />
                <YAxis
                  domain={[0, 1]}
                  tick={TICK}
                  tickLine={false}
                  axisLine={{ stroke: "rgba(196,212,255,0.10)" }}
                  width={44}
                  tickFormatter={(v: number) => Math.round(v * 100) + "\u00A2"}
                />
                <Tooltip
                  contentStyle={{
                    background: "#181D30",
                    border: "1px solid rgba(196,212,255,0.20)",
                    borderRadius: 4,
                    fontFamily: "IBM Plex Mono",
                    fontSize: 12,
                    color: "#E8E4D8",
                  }}
                  formatter={(v: number) => [Math.round(v * 100) + "\u00A2", "YES"]}
                />
                <Line type="monotone" dataKey="p" stroke="#F2A93B" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="fig fig-cap-on-panel p-4">
            <span className="fig-cap fig-cap-on-panel">FIG. B — RESTING DEPTH</span>
            <div className="flex flex-col gap-2">
              <div className="h-8 rounded bg-amber flex items-center px-3" style={{ width: `${(yesDepth / maxDepth) * 100}%`, minWidth: "38%" }}>
                <span className="mono-label text-ink">YES {fmtCompactMoney(yesDepth)}</span>
              </div>
              <div className="h-8 rounded bg-azure flex items-center px-3" style={{ width: `${(noDepth / maxDepth) * 100}%`, minWidth: "38%" }}>
                <span className="mono-label text-ink">NO {fmtCompactMoney(noDepth)}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              ["SPREAD", `${Math.round(spread * 100)}\u00A2`],
              ["OPEN INTEREST", fmtCompactMoney(contract.series.openInterest[t])],
              ["24H VOLUME", fmtCompactMoney(contract.series.volume[t])],
              ["IMPLIED PROB", `${Math.round(lastOf(contract) * 100)}%`],
            ].map(([label, value]) => (
              <div key={label} className="fig fig-cap-on-panel p-3">
                <div className="mono-label text-faint">{label}</div>
                <div className="mono-data text-vellum mt-1.5">{value}</div>
              </div>
            ))}
          </div>

          <button
            className="btn btn-primary w-full"
            onClick={() => {
              pushToast("ok", `${contract.ticker} added to a model universe.`);
              onClose();
            }}
          >
            Add to a model universe
          </button>
        </div>
      </motion.aside>
    </>
  );
}

export default function Markets() {
  const [q, setQ] = useState("");
  const [venue, setVenue] = useState("all");
  const [category, setCategory] = useState("all");
  const [minLiq, setMinLiq] = useState(0);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "liquidity", dir: -1 });
  const [open, setOpen] = useState<Contract | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = getMarkets().filter(
      (c) =>
        (venue === "all" || c.venue === venue) &&
        (category === "all" || c.category === category) &&
        c.liquidity >= minLiq &&
        (needle === "" ||
          c.title.toLowerCase().includes(needle) ||
          c.ticker.toLowerCase().includes(needle)),
    );
    const val = (c: Contract) =>
      sort.key === "yes" ? lastOf(c)
      : sort.key === "d24" ? changeOf(c)
      : sort.key === "liquidity" ? c.liquidity
      : c.settleDay - TODAY;
    return [...list].sort((a, b) => (val(a) - val(b)) * sort.dir);
  }, [q, venue, category, minLiq, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: -1 }));

  const SortHead = ({ k, children }: { k: SortKey; children: React.ReactNode }) => (
    <th>
      <button className="inline-flex items-center gap-1.5 hover:text-vellum transition-colors" onClick={() => toggleSort(k)}>
        {children}
        {sort.key === k &&
          (sort.dir === 1 ? <ArrowUp size={11} className="text-amber" /> : <ArrowDown size={11} className="text-amber" />)}
      </button>
    </th>
  );

  return (
    <div className="p-6">
      <div className="fig p-4 flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
          <input
            className="field w-[260px] pl-9"
            placeholder="Search contracts or tickers"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search contracts"
          />
        </div>

        <select className="field w-auto pr-8" value={venue} onChange={(e) => setVenue(e.target.value)} aria-label="Venue">
          <option value="all">All venues</option>
          {VENUES.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>

        <select className="field w-auto pr-8" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>

        <div className="flex items-center gap-3">
          <span className="mono-label text-faint whitespace-nowrap">MIN LIQUIDITY</span>
          <input
            type="range"
            min={0}
            max={2_000_000}
            step={50_000}
            value={minLiq}
            onChange={(e) => setMinLiq(Number(e.target.value))}
            className="w-[140px]"
            aria-label="Minimum liquidity"
          />
          <span className="mono-data text-vellum w-[64px]">{fmtCompactMoney(minLiq)}</span>
        </div>

        <span className="ml-auto mono-label text-faint">{rows.length} CONTRACTS</span>
      </div>

      <div className="fig mt-6 p-0">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Contract</th>
                <th>Venue</th>
                <th>Category</th>
                <SortHead k="yes">Yes</SortHead>
                <SortHead k="d24">24h</SortHead>
                <SortHead k="liquidity">Liquidity</SortHead>
                <SortHead k="resolve">Resolves in</SortHead>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const change = changeOf(c);
                return (
                  <tr key={c.id}>
                    <td>
                      <div className="text-[0.8125rem] text-vellum">{c.title}</div>
                      <div className="mono-label text-faint mt-1">{c.ticker}</div>
                    </td>
                    <td className="text-vellum-dim">{c.venue}</td>
                    <td className="text-vellum-dim">{c.category}</td>
                    <td className="num text-vellum">{fmtCents(lastOf(c))}</td>
                    <td className={`num ${change >= 0 ? "text-sage" : "text-brick"}`}>{fmtSignedPct(change)}</td>
                    <td className="num text-vellum-dim">{fmtCompactMoney(c.liquidity)}</td>
                    <td className="num text-vellum-dim">{c.settleDay - TODAY}d</td>
                    <td className="text-right">
                      <button className="btn btn-quiet btn-sm" onClick={() => setOpen(c)}>Inspect</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <AnimatePresence>
        {open && <Drawer contract={open} onClose={() => setOpen(null)} />}
      </AnimatePresence>
    </div>
  );
}
