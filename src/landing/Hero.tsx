import { AnimatePresence, motion, useInView } from "framer-motion";
import {
  ArrowRight,
  ChevronRight,
  Menu,
  PlayCircle,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

import Mark from "@/components/Mark";
import { NAV_ITEMS } from "@/lib/constants";
import { HERO_EQUITY } from "@/lib/heroData";

const EASE = [0.22, 1, 0.36, 1] as const;

/* ── 4A.0 Announcement bar ──────────────────────────────────────── */

export function AnnouncementBar() {
  return (
    <a
      href="#"
      className="group h-9 w-full border-b border-rule bg-ink-2 flex items-center justify-center px-4"
    >
      <span className="mono-label text-vellum-dim group-hover:text-amber transition-colors duration-150 hidden md:inline">
        KALSHI VOLUME IS UP 340% YEAR OVER YEAR — READ THE 2026 EDGE REPORT
      </span>
      <span className="mono-label text-vellum-dim group-hover:text-amber transition-colors duration-150 md:hidden">
        KALSHI VOLUME +340% YOY — READ THE EDGE REPORT
      </span>
      <ChevronRight
        size={12}
        className="ml-1.5 text-vellum-dim group-hover:text-amber transition-colors duration-150"
      />
    </a>
  );
}

/* ── 4A.1 Navigation ────────────────────────────────────────────── */

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className="sticky top-0 z-50 h-16 border-b border-rule backdrop-blur-md transition-colors duration-200"
      style={{ backgroundColor: scrolled ? "rgba(11,14,26,0.85)" : "transparent" }}
    >
      <div className="max-w-shell mx-auto px-6 md:px-10 h-full flex items-center justify-between">
        <a href="/" className="flex items-center" aria-label="ISOBAR home">
          <Mark size={16} />
          <span className="ml-2.5 font-sans font-bold text-[1.0625rem] tracking-[0.06em] wide text-vellum">
            ISOBAR
          </span>
        </a>

        <nav className="hidden lg:flex gap-8">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-[0.875rem] text-vellum-dim hover:text-vellum transition-colors duration-150"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <a href="#" className="btn btn-quiet btn-sm hidden sm:inline-flex">
            Sign in
          </a>
          <button
            className="btn btn-quiet btn-sm lg:hidden px-2"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
          <Link to="/app" className="btn btn-primary btn-sm">
            Open workbench
          </Link>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="fixed top-16 left-0 right-0 bg-ink-2 border-b border-rule p-6 flex flex-col gap-5 lg:hidden"
          >
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="text-lg text-vellum"
              >
                {item.label}
              </a>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

/* ── 4A.2 Hero ──────────────────────────────────────────────────── */

const rise = (delay: number) => ({
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.55, ease: EASE, delay },
});

const MINI_STATS = [
  ["SHARPE", "1.62"],
  ["MAX DD", "\u22128.9%"],
  ["BRIER", "0.171"],
  ["TRADES", "1,284"],
];

export function Hero() {
  return (
    <section className="relative pt-20 pb-24 md:pt-28 md:pb-30">
      <div className="max-w-shell mx-auto px-6 md:px-10 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-12 lg:gap-16 items-center">
        <div>
          <motion.div {...rise(0.05)} className="flex items-center gap-3 mb-7">
            <span className="chip chip-amber">EARLY MARKET</span>
            <span className="mono-label text-faint">KALSHI · POLYMARKET</span>
          </motion.div>

          <motion.h1 {...rise(0.12)} className="display-1 text-vellum">
            Nobody has modeled
            <br className="hidden md:block" /> these markets{" "}
            <span className="text-amber">yet.</span>
          </motion.h1>

          <motion.p
            {...rise(0.22)}
            className="mt-7 text-[1.125rem] leading-[1.6] tracking-[-0.005em] text-vellum-dim max-w-[38rem]"
          >
            ISOBAR is a no-code machine learning workbench for prediction markets.
            Assemble features, train a classifier, and backtest it against every
            Kalshi and Polymarket contract that has ever settled — without writing
            a line of Python.
          </motion.p>

          <motion.div {...rise(0.32)} className="mt-9 flex flex-col sm:flex-row gap-3">
            <Link to="/app/build" className="btn btn-primary group">
              Build your first model
              <ArrowRight
                size={16}
                className="transition-transform duration-150 group-hover:translate-x-[3px]"
              />
            </Link>
            <a href="#backtest" className="btn btn-ghost">
              <PlayCircle size={16} />
              Watch a backtest run
            </a>
          </motion.div>

          <motion.div {...rise(0.4)} className="mt-6 mono-label text-faint">
            NO CARD REQUIRED · PAPER TRADING IS FREE FOREVER
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.18 }}
          className="fig sweep p-5"
        >
          <span className="fig-cap">FIG. 01 — OUT-OF-SAMPLE EQUITY, CPI-YOY-3.0</span>

          <div className="flex items-baseline justify-between mb-4 gap-4">
            <div>
              <div className="mono-data-lg text-vellum">+37.4%</div>
              <div className="mono-label text-faint mt-1.5">
                CUMULATIVE RETURN · 18 MONTHS
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-right">
              {MINI_STATS.map(([label, value]) => (
                <div key={label}>
                  <div className="mono-label text-faint">{label}</div>
                  <div className="mono-data text-vellum mt-1">{value}</div>
                </div>
              ))}
            </div>
          </div>

          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={HERO_EQUITY} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(242,169,59,0.28)" />
                  <stop offset="100%" stopColor="rgba(242,169,59,0)" />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
              <XAxis hide dataKey="d" />
              <YAxis hide domain={[92, 142]} />
              <Area
                type="monotone"
                dataKey="v"
                stroke="#F2A93B"
                strokeWidth={1.75}
                fill="url(#eqFill)"
                dot={false}
                isAnimationActive
                animationDuration={1400}
                animationEasing="ease-out"
              />
              <Line
                type="monotone"
                dataKey="bench"
                stroke="#5C6177"
                strokeWidth={1}
                strokeDasharray="3 3"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>

          <div className="mt-4 pt-4 border-t border-rule flex items-center gap-4 flex-wrap">
            <span className="chip chip-sage">WALK-FORWARD</span>
            <span className="mono-label text-faint">
              FEES AND SPREAD CHARGED · 12 FEATURES · LOGISTIC
            </span>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/* ── 4A.3 Stat strip ────────────────────────────────────────────── */

function CountUp({ target, format }: { target: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(target * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, target]);

  return <span ref={ref}>{format(value)}</span>;
}

const CELLS: { value: string; label: string; count?: number }[] = [
  { value: "41,900", label: "CONTRACTS ARCHIVED", count: 41900 },
  { value: "2021", label: "HISTORY STARTS" },
  { value: "12", label: "FEATURES, NO CODE", count: 12 },
  { value: "< 8s", label: "MEDIAN TRAIN TIME" },
];

export function StatStrip() {
  return (
    <section className="border-y border-rule bg-ink-2">
      <div className="max-w-shell mx-auto px-6 md:px-10 grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-rule">
        {CELLS.map((c) => (
          <div key={c.label} className="py-8 px-6 first:pl-0 last:pr-0">
            <div className="mono-data-lg text-vellum">
              {c.count !== undefined ? (
                <CountUp
                  target={c.count}
                  format={(n) => Math.round(n).toLocaleString("en-US")}
                />
              ) : (
                <motion.span
                  initial={{ opacity: 0 }}
                  whileInView={{ opacity: 1 }}
                  viewport={{ once: true, margin: "-80px" }}
                  transition={{ duration: 0.4 }}
                >
                  {c.value}
                </motion.span>
              )}
            </div>
            <div className="mono-label text-faint mt-2">{c.label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
