/**
 * The market explorer.
 *
 * This is the "look for anything in the data without writing code" surface. It
 * runs the same `Universe` query object the model builder uses, so a search
 * that found something interesting can be handed straight to a model with the
 * filters intact — the button at the top right does exactly that.
 *
 * It browses the whole dataset, not just open contracts. The old version showed
 * twelve live markets because that was all the generator produced; the settled
 * archive is the part that matters, since those are the contracts with labels
 * and therefore the only ones a model can learn from.
 */

import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp, Boxes, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import QueryBuilder from "@/components/QueryBuilder";
import {
  DEFAULT_UNIVERSE,
  getHistory,
  matchUniverse,
  today,
  type Contract,
  type Universe,
} from "@/data/provider";
import { categoryLabel } from "@/lib/constants";
import { fmtCents, fmtCompactMoney, fmtInt } from "@/lib/format";
import { useStore } from "@/store/useStore";

type SortKey =
  | "title"
  | "venue"
  | "category"
  | "last"
  | "liquidity"
  | "volume"
  | "bars"
  | "settle"
  | "outcome";

const TICK = { fill: "#5C6177", fontSize: 11, fontFamily: "IBM Plex Mono" };

const lastOf = (c: Contract) => c.series.p[c.bars - 1];

/** Rendering thousands of rows at once janks the table; this is plenty to scan. */
const PAGE = 200;

function Drawer({ contract, onClose }: { contract: Contract; onClose: () => void }) {
  const bars = useMemo(() => getHistory(contract.id), [contract.id]);
  const t = contract.bars - 1;
  const s = contract.series;
  const spread = contract.hasBook ? s.ask[t] - s.bid[t] : null;

  const stats: [string, string][] = [
    ["LAST", fmtCents(lastOf(contract))],
    ["BARS", fmtInt(contract.bars)],
    ["LIQUIDITY", fmtCompactMoney(contract.liquidity)],
    ["VOLUME", fmtCompactMoney(contract.volume)],
    ["LISTED", contract.listDate],
    ["SETTLED", contract.settleDate],
    ["SPREAD", spread === null ? "—" : `${(spread * 100).toFixed(1)}¢`],
    [
      "OUTCOME",
      contract.resolvesYes === null ? "OPEN" : contract.resolvesYes ? "YES" : "NO",
    ],
  ];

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
              {contract.venue} · {categoryLabel(contract.category)} · {contract.ticker}
            </div>
          </div>
          <button className="btn btn-quiet btn-sm px-2 shrink-0" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-5">
          <div className="fig fig-cap-on-panel p-4">
            <span className="fig-cap fig-cap-on-panel">FIG. A — YES PRICE HISTORY</span>
            <ResponsiveContainer width="100%" height={190}>
              <LineChart data={bars} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={TICK}
                  tickLine={false}
                  axisLine={{ stroke: "rgba(196,212,255,0.10)" }}
                  minTickGap={50}
                />
                <YAxis
                  domain={[0, 1]}
                  tick={TICK}
                  tickLine={false}
                  axisLine={{ stroke: "rgba(196,212,255,0.10)" }}
                  width={44}
                  tickFormatter={(v: number) => `${Math.round(v * 100)}¢`}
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
                  formatter={(v: number) => [`${Math.round(v * 100)}¢`, "YES"]}
                />
                <Line type="monotone" dataKey="p" stroke="#F2A93B" strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
            {!contract.hasBook && (
              <p className="mt-3 text-[0.75rem] leading-[1.5] text-faint">
                {contract.venue} publishes no historical order book on its free feed, so this
                contract has a mid price only. Backtest fills on it use your assumed spread.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {stats.map(([label, value]) => (
              <div key={label} className="fig fig-cap-on-panel p-3">
                <div className="mono-label text-faint">{label}</div>
                <div className="mono-data text-vellum mt-1.5">{value}</div>
              </div>
            ))}
          </div>

          <div className="fig fig-cap-on-panel p-3">
            <div className="mono-label text-faint">SOURCE ID</div>
            <div className="mono-data text-vellum-dim mt-1.5 break-all text-[0.75rem]">
              {contract.sourceId}
            </div>
          </div>
        </div>
      </motion.aside>
    </>
  );
}

export default function Markets() {
  const navigate = useNavigate();
  const setDraft = useStore((s) => s.setDraft);
  const pushToast = useStore((s) => s.pushToast);

  // Browsing defaults to everything; the training default of "settled only"
  // would hide the live book, which is the thing people look for by name.
  const [u, setU] = useState<Universe>({ ...DEFAULT_UNIVERSE, status: "all" });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({
    key: "volume",
    dir: -1,
  });
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Contract | null>(null);

  const matched = useMemo(() => matchUniverse(u), [u]);

  const sorted = useMemo(() => {
    const val = (c: Contract): number | string => {
      switch (sort.key) {
        case "title": return c.title.toLowerCase();
        case "venue": return c.venue;
        case "category": return c.category;
        case "last": return lastOf(c);
        case "liquidity": return c.liquidity;
        case "volume": return c.volume;
        case "bars": return c.bars;
        case "settle": return c.settleDay;
        case "outcome": return c.resolvesYes === null ? -1 : c.resolvesYes ? 1 : 0;
      }
    };
    return [...matched].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (typeof x === "string" || typeof y === "string") {
        return String(x).localeCompare(String(y)) * sort.dir;
      }
      return (x - y) * sort.dir;
    });
  }, [matched, sort]);

  const patch = (p: Partial<Universe>) => {
    setU((prev) => ({ ...prev, ...p }));
    setShown(PAGE);
  };

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: -1 }));

  const SortHead = ({ k, children }: { k: SortKey; children: React.ReactNode }) => (
    <th>
      <button
        className="inline-flex items-center gap-1.5 hover:text-vellum transition-colors"
        onClick={() => toggleSort(k)}
      >
        {children}
        {sort.key === k &&
          (sort.dir === 1 ? (
            <ArrowUp size={11} className="text-amber" />
          ) : (
            <ArrowDown size={11} className="text-amber" />
          ))}
      </button>
    </th>
  );

  /** Hand the current query to the builder, unchanged. */
  const buildFromQuery = () => {
    setDraft({
      // A universe used for training needs labels, so an "all" or "open"
      // browse is narrowed to settled on the way across rather than silently
      // producing a panel with no learnable rows.
      universe: { ...u, status: "settled" },
      step: 1,
    });
    pushToast("ok", `${fmtInt(matched.length)} contracts carried into a new model.`);
    navigate("/app/build");
  };

  const now = today();

  return (
    <div className="p-6">
      <QueryBuilder value={u} onChange={patch} resultCount={matched.length} />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="btn btn-primary btn-sm" onClick={buildFromQuery} disabled={matched.length === 0}>
          <Boxes size={15} />
          Build a model from this query
        </button>
        <span className="mono-label text-faint">
          SHOWING {fmtInt(Math.min(shown, sorted.length))} OF {fmtInt(sorted.length)}
        </span>
      </div>

      <div className="fig mt-5 p-0">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <SortHead k="title">Contract</SortHead>
                <SortHead k="venue">Venue</SortHead>
                <SortHead k="category">Category</SortHead>
                <SortHead k="last">Last</SortHead>
                <SortHead k="liquidity">Liquidity</SortHead>
                <SortHead k="volume">Volume</SortHead>
                <SortHead k="bars">Bars</SortHead>
                <SortHead k="settle">Settles</SortHead>
                <SortHead k="outcome">Outcome</SortHead>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, shown).map((c) => (
                <tr key={c.id}>
                  <td className="max-w-[380px]">
                    <div className="text-[0.8125rem] text-vellum truncate" title={c.title}>
                      {c.title}
                    </div>
                    <div className="mono-label text-faint mt-1 truncate">{c.ticker}</div>
                  </td>
                  <td className="text-vellum-dim">{c.venue}</td>
                  <td className="text-vellum-dim">{categoryLabel(c.category)}</td>
                  <td className="num text-vellum">{fmtCents(lastOf(c))}</td>
                  <td className="num text-vellum-dim">{fmtCompactMoney(c.liquidity)}</td>
                  <td className="num text-vellum-dim">{fmtCompactMoney(c.volume)}</td>
                  <td className="num text-vellum-dim">{c.bars}</td>
                  <td className="num text-vellum-dim">
                    {c.resolvesYes === null ? `${c.settleDay - now}d` : c.settleDate}
                  </td>
                  <td>
                    {c.resolvesYes === null ? (
                      <span className="mono-label text-faint">OPEN</span>
                    ) : (
                      <span
                        className={`mono-label ${c.resolvesYes ? "text-sage" : "text-brick"}`}
                      >
                        {c.resolvesYes ? "YES" : "NO"}
                      </span>
                    )}
                  </td>
                  <td className="text-right">
                    <button className="btn btn-quiet btn-sm" onClick={() => setOpen(c)}>
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {sorted.length === 0 && (
          <div className="p-10 text-center">
            <div className="mono-label text-faint">NO CONTRACTS MATCH</div>
            <p className="mt-2 text-[0.8125rem] text-vellum-dim">
              Widen the filters, or clear the search box.
            </p>
          </div>
        )}

        {shown < sorted.length && (
          <div className="p-4 border-t border-rule flex justify-center">
            <button className="btn btn-quiet btn-sm" onClick={() => setShown((s) => s + PAGE)}>
              Show {fmtInt(Math.min(PAGE, sorted.length - shown))} more
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {open && <Drawer contract={open} onClose={() => setOpen(null)} />}
      </AnimatePresence>
    </div>
  );
}
