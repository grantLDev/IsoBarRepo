import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  CircleDot,
  Github,
  Hexagon,
  Plus,
  Rss,
  Twitter,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

import Mark from "@/components/Mark";
import { FAQ_ITEMS, PRICING } from "@/lib/constants";
import { HERO_EQUITY } from "@/lib/heroData";

const EASE = [0.22, 1, 0.36, 1] as const;

const Eyebrow = ({ children, center = false }: { children: ReactNode; center?: boolean }) => (
  <div className={`mono-label text-faint mb-4${center ? " text-center" : ""}`}>— {children}</div>
);

/* ── 4A.7 Backtest showcase ─────────────────────────────────────── */

const CHECKS = [
  "Every trade logged with entry, exit, size, fee, and slippage.",
  "Monthly return grid so you can see which regimes it survives.",
  "Feature importances, so you know what the model is actually leaning on.",
  "One-click export to JSON. It is your work.",
];

const STATS = [
  ["NET RETURN", "+37.4%", "text-sage"],
  ["SHARPE", "1.62", "text-vellum"],
  ["MAX DD", "\u22128.9%", "text-brick"],
  ["HIT RATE", "56.3%", "text-vellum"],
];

const ROWS = [
  ["CPIYOY-3.0", "YES", "$412", "+$88", "text-sage"],
  ["NFP-150", "NO", "$260", "\u2212$260", "text-brick"],
  ["HIGHNY-88", "YES", "$180", "+$61", "text-sage"],
  ["FEDCUT-SEP", "NO", "$540", "+$203", "text-sage"],
];

export function BacktestShowcase() {
  return (
    <section id="backtest" className="py-24 md:py-30 border-t border-rule">
      <div className="max-w-shell mx-auto px-6 md:px-10 grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-14 items-center">
        <div>
          <Eyebrow>THE REPORT</Eyebrow>
          <h2 className="display-2 text-vellum max-w-[20ch]">
            The number that matters is the one after costs.
          </h2>
          <p className="mt-6 text-[1.125rem] leading-[1.6] tracking-[-0.005em] text-vellum-dim">
            Anyone can produce a rising line. ISOBAR reports the run the way a risk
            manager would read it: out-of-sample only, spread crossed, fees paid,
            drawdown measured peak to trough, and a calibration curve that tells you
            whether your probabilities mean anything.
          </p>

          <ul className="mt-8 flex flex-col gap-3">
            {CHECKS.map((c) => (
              <li key={c} className="flex gap-3 items-start">
                <Check size={16} className="text-amber shrink-0 mt-1" />
                <span className="text-[0.8125rem] leading-[1.5] text-vellum-dim">{c}</span>
              </li>
            ))}
          </ul>

          {/* Was "Open a sample report", pointing at a seeded run whose
              numbers were generated rather than computed. There is no sample
              report any more — the only reports that exist are ones the user
              produced from real market history. */}
          <Link to="/app/build" className="btn btn-primary mt-9 group">
            Build a model
            <ArrowRight size={16} className="transition-transform duration-150 group-hover:translate-x-[3px]" />
          </Link>
        </div>

        <div className="fig p-5">
          <span className="fig-cap">FIG. 11 — BACKTEST REPORT, ABRIDGED</span>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-4 border-b border-rule">
            {STATS.map(([label, value, tone]) => (
              <div key={label}>
                <div className="mono-label text-faint">{label}</div>
                <div className={`mono-data text-base mt-1 ${tone}`}>{value}</div>
              </div>
            ))}
          </div>

          <div className="mt-4">
            <ResponsiveContainer width="100%" height={180}>
              <ComposedChart data={HERO_EQUITY} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="eqFill2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(242,169,59,0.28)" />
                    <stop offset="100%" stopColor="rgba(242,169,59,0)" />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
                <XAxis hide dataKey="d" />
                <YAxis hide yAxisId="eq" domain={[92, 142]} />
                <YAxis hide yAxisId="dd" orientation="right" domain={[-12, 0]} />
                <Bar yAxisId="dd" dataKey="dd" fill="rgba(217,89,76,0.35)" isAnimationActive={false} />
                <Area
                  yAxisId="eq"
                  type="monotone"
                  dataKey="v"
                  stroke="#F2A93B"
                  strokeWidth={1.75}
                  fill="url(#eqFill2)"
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Contract</th>
                  <th>Side</th>
                  <th className="text-right">Size</th>
                  <th className="text-right">P/L</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([ticker, side, size, pl, tone]) => (
                  <tr key={ticker}>
                    <td className="mono-data text-vellum">{ticker}</td>
                    <td>
                      <span className={`chip ${side === "YES" ? "chip-amber" : "chip-azure"}`}>{side}</span>
                    </td>
                    <td className="num text-vellum-dim">{size}</td>
                    <td className={`num ${tone}`}>{pl}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── 4A.8 Venues ────────────────────────────────────────────────── */

export function Venues() {
  return (
    <section className="py-20 border-t border-rule">
      <div className="max-w-shell mx-auto px-6 md:px-10 text-center">
        <div className="mono-label text-faint">ARCHIVING AND TRADING</div>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-12 gap-y-6">
          {[
            { name: "Kalshi", Icon: CircleDot },
            { name: "Polymarket", Icon: Hexagon },
          ].map(({ name, Icon }) => (
            <div
              key={name}
              className="flex items-center gap-3 text-vellum-dim hover:text-vellum transition-colors duration-150"
            >
              <Icon size={24} />
              <span className="font-sans font-semibold text-xl wide">{name}</span>
            </div>
          ))}
        </div>
        <div className="mt-8 mono-label text-faint">
          MORE VENUES IN Q4 — ISOBAR IS NOT AFFILIATED WITH ANY EXCHANGE
        </div>
      </div>
    </section>
  );
}

/* ── 4A.9 Pricing ───────────────────────────────────────────────── */

export function Pricing() {
  return (
    <section id="pricing" className="py-24 md:py-30 border-t border-rule">
      <div className="max-w-shell mx-auto px-6 md:px-10">
        <Eyebrow center>PRICING</Eyebrow>
        <h2 className="display-2 text-vellum text-center">
          Priced so the first model costs nothing.
        </h2>
        <p className="mt-5 text-[1.125rem] leading-[1.6] tracking-[-0.005em] text-vellum-dim max-w-[46ch] mx-auto text-center">
          Paper trading, the full feature library, and a year of history are free.
          You pay when you want history, resolution, and a venue key.
        </p>

        <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-5 items-start">
          {PRICING.map((plan, i) => (
            <div
              key={plan.key}
              className={`fig p-7 flex flex-col h-full${plan.featured ? " border-amber/45" : ""}`}
              style={plan.featured ? { background: "#141626" } : undefined}
            >
              <span className="fig-cap">PLAN {String(i + 1).padStart(2, "0")}</span>
              {plan.featured && (
                <span className="chip chip-amber absolute top-[-0.75rem] right-4">MOST USED</span>
              )}

              <h3 className="display-3 text-vellum">{plan.name}</h3>
              <p className="mt-2 text-[0.8125rem] leading-[1.5] text-vellum-dim">{plan.blurb}</p>

              <div className="mt-7 flex items-baseline gap-2">
                <span className="mono-data-lg text-vellum">${plan.price}</span>
                <span className="mono-label text-faint">{plan.cadence.toUpperCase()}</span>
              </div>

              <div className="mt-7 h-px bg-rule" />

              <ul className="mt-6 flex flex-col gap-3 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2.5 items-start">
                    <Check size={15} className="text-amber shrink-0 mt-0.5" />
                    <span className="text-[0.8125rem] leading-[1.5] text-vellum-dim">{f}</span>
                  </li>
                ))}
              </ul>

              <button className={`mt-8 btn w-full ${plan.featured ? "btn-primary" : "btn-ghost"}`}>
                {plan.cta}
              </button>
            </div>
          ))}
        </div>

        <div className="mt-8 text-center mono-label text-faint">
          ALL PLANS INCLUDE THE KILL SWITCH · CANCEL ANY TIME · YOUR MODELS EXPORT AS JSON
        </div>
      </div>
    </section>
  );
}

/* ── 4A.10 FAQ ──────────────────────────────────────────────────── */

export function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="py-24 md:py-30 border-t border-rule">
      <div className="max-w-[46rem] mx-auto px-6 md:px-10">
        <Eyebrow>QUESTIONS</Eyebrow>
        <h2 className="display-2 text-vellum">The parts people ask about twice.</h2>

        <div className="mt-12 flex flex-col">
          {FAQ_ITEMS.map((item, i) => {
            const isOpen = open === i;
            return (
              <div key={item.q} className="border-t border-rule last:border-b">
                <button
                  className="w-full flex items-center justify-between gap-6 py-6 text-left group"
                  onClick={() => setOpen(isOpen ? -1 : i)}
                  aria-expanded={isOpen}
                >
                  <span className="text-[1.0625rem] font-medium text-vellum group-hover:text-amber transition-colors duration-150">
                    {item.q}
                  </span>
                  <Plus
                    size={18}
                    className="text-faint shrink-0"
                    style={{
                      transform: isOpen ? "rotate(45deg)" : "none",
                      transition: "transform 220ms cubic-bezier(0.22,1,0.36,1)",
                    }}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.26, ease: EASE }}
                      className="overflow-hidden"
                    >
                      <p className="pb-6 pr-10 text-vellum-dim">{item.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ── 4A.11 Final CTA ────────────────────────────────────────────── */

export function FinalCta() {
  return (
    <section className="py-24 md:py-30 border-t border-rule relative overflow-hidden">
      <div
        className="plot-grid absolute inset-0"
        style={{
          maskImage: "radial-gradient(ellipse 60% 100% at 50% 50%, #000 0%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 60% 100% at 50% 50%, #000 0%, transparent 100%)",
        }}
      />
      <div className="relative z-10 max-w-shell mx-auto px-6 md:px-10 text-center">
        <Eyebrow center>START</Eyebrow>
        <h2 className="display-2 text-vellum max-w-[20ch] mx-auto">
          The archive is already there. Go find something in it.
        </h2>
        <p className="mt-6 text-[1.125rem] leading-[1.6] tracking-[-0.005em] text-vellum-dim max-w-[48ch] mx-auto">
          Forty-one thousand settled contracts, twelve features, and a backtester
          that will not let you lie to yourself. First model takes about ten minutes.
        </p>
        <div className="mt-10 flex flex-col sm:flex-row gap-3 justify-center">
          <Link to="/app/build" className="btn btn-primary group">
            Build your first model
            <ArrowRight size={16} className="transition-transform duration-150 group-hover:translate-x-[3px]" />
          </Link>
          <Link to="/app" className="btn btn-ghost">
            Tour the workbench
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ── 4A.12 Footer ───────────────────────────────────────────────── */

const COLUMNS = [
  { head: "PRODUCT", links: ["Workbench", "Feature library", "Backtester", "Deployments", "Changelog"] },
  { head: "LEARN", links: ["Getting started", "Overfitting guide", "Kelly sizing", "Fee schedules", "Glossary"] },
  { head: "COMPANY", links: ["About", "Research notes", "Careers", "Contact"] },
  { head: "LEGAL", links: ["Terms", "Privacy", "Risk disclosure", "Not investment advice"] },
];

export function Footer() {
  return (
    <footer className="border-t border-rule bg-ink-2">
      <div className="max-w-shell mx-auto px-6 md:px-10 py-14">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-10">
          <div className="col-span-2 md:col-span-2">
            <span className="inline-flex items-center">
              <Mark size={16} />
              <span className="ml-2.5 font-sans font-bold text-[1.0625rem] tracking-[0.06em] wide text-vellum">
                ISOBAR
              </span>
            </span>
            <p className="mt-4 text-[0.8125rem] leading-[1.5] text-vellum-dim max-w-[28ch]">
              A workbench for people who would rather test an idea than argue about it.
            </p>
            <div className="mt-5 flex gap-3">
              {[Github, Twitter, Rss].map((Icon, i) => (
                <a
                  key={i}
                  href="#"
                  className="w-8 h-8 border border-rule rounded flex items-center justify-center text-faint hover:text-vellum hover:border-rule2 transition-colors"
                  aria-label="Social link"
                >
                  <Icon size={16} />
                </a>
              ))}
            </div>
          </div>

          {COLUMNS.map((col) => (
            <div key={col.head}>
              <div className="mono-label text-faint mb-4">{col.head}</div>
              <div className="flex flex-col gap-3">
                {col.links.map((l) => (
                  <a
                    key={l}
                    href="#"
                    className="text-[0.8125rem] leading-[1.5] text-vellum-dim hover:text-vellum transition-colors"
                  >
                    {l}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-14 pt-6 border-t border-rule flex flex-col sm:flex-row justify-between gap-4">
          <span className="mono-label text-faint">© 2026 ISOBAR RESEARCH</span>
          <span className="mono-label text-faint max-w-[52ch] sm:text-right leading-[1.6]">
            PREDICTION MARKET TRADING INVOLVES RISK OF TOTAL LOSS. BACKTESTED RESULTS ARE HYPOTHETICAL.
          </span>
        </div>
      </div>
    </footer>
  );
}
