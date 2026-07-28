import { motion } from "framer-motion";
import {
  Binary,
  Clock,
  Droplet,
  Gauge,
  GripVertical,
  Layers,
  Power,
  Receipt,
  Shield,
  SplitSquareHorizontal,
  Target,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

import { LOSS_CURVE } from "@/lib/heroData";

const Eyebrow = ({ children }: { children: ReactNode }) => (
  <div className="mono-label text-faint mb-4">— {children}</div>
);

/* ── 4A.4 Thesis ────────────────────────────────────────────────── */

const THESIS = [
  {
    cap: "FIG. 02",
    Icon: Droplet,
    title: "Thin books, loud opinions.",
    body: "Median Kalshi contract shows under $40,000 of resting depth. A single confident retail buyer moves the price four cents and it stays moved for hours.",
  },
  {
    cap: "FIG. 03",
    Icon: Binary,
    title: "Outcomes that actually resolve.",
    body: "Every contract settles at exactly 0 or 1. You get a clean label for every prediction you have ever made — the supervised learning problem equities never gives you.",
  },
  {
    cap: "FIG. 04",
    Icon: Clock,
    title: "A short window.",
    body: "Volume is compounding and the desks are noticing. The people building models this year are the ones who will still have an edge in three.",
  },
];

export function Thesis() {
  return (
    <section className="py-24 md:py-30">
      <div className="max-w-shell mx-auto px-6 md:px-10">
        <Eyebrow>THE OPPORTUNITY</Eyebrow>
        <h2 className="display-2 text-vellum max-w-[24ch]">
          Equities were solved in 2009. These markets are still wide open.
        </h2>
        <p className="mt-6 text-[1.125rem] leading-[1.6] tracking-[-0.005em] text-vellum-dim max-w-[58ch]">
          A Kalshi weather contract trades a few hundred thousand dollars a month.
          No fund is staffing a desk for that. The prices are set by people with
          opinions, not models — and that gap is the whole business.
        </p>

        <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-5">
          {THESIS.map((c, i) => (
            <motion.div
              key={c.cap}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-100px" }}
              transition={{ duration: 0.5, delay: i * 0.09 }}
              className="fig fig-hover p-6"
            >
              <span className="fig-cap">{c.cap}</span>
              <c.Icon size={20} className="text-amber" />
              <h3 className="mt-5 display-3 text-vellum">{c.title}</h3>
              <p className="mt-3 text-[0.8125rem] leading-[1.5] text-vellum-dim">{c.body}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── 4A.5 How it works ──────────────────────────────────────────── */

const FilterRow = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-center justify-between h-9 px-3 bg-ink border border-rule rounded gap-3">
    <span className="mono-label text-faint">{label}</span>
    <span className="mono-data text-vellum truncate">{value}</span>
  </div>
);

const FeatureRow = ({ name, param }: { name: string; param: string }) => (
  <div className="flex items-center gap-3 h-10 px-3 bg-ink border border-rule rounded">
    <GripVertical size={14} className="text-faint shrink-0" />
    <span className="text-[0.8125rem] text-vellum truncate">{name}</span>
    <span className="mono-label text-azure ml-auto">{param}</span>
  </div>
);

function StepOneVisual() {
  return (
    <div>
      <div className="flex flex-col gap-2">
        <FilterRow label="VENUE" value="KALSHI + POLYMARKET" />
        <FilterRow label="CATEGORY" value="ECONOMICS, WEATHER" />
        <FilterRow label="MIN LIQUIDITY" value="$100,000" />
        <FilterRow label="DAYS TO RESOLVE" value="3 — 120" />
      </div>
      <div className="mt-3 mono-label text-amber">→ 2,118 CONTRACTS MATCHED</div>
    </div>
  );
}

function StepTwoVisual() {
  return (
    <div className="flex flex-col gap-2">
      <FeatureRow name="7-day momentum" param="—" />
      <FeatureRow name="Price z-score" param="W=30" />
      <FeatureRow name="Depth imbalance" param="—" />
      <div className="h-10 border border-dashed border-rule2 rounded flex items-center justify-center mono-label text-faint">
        DROP A FEATURE HERE
      </div>
    </div>
  );
}

function StepThreeVisual() {
  return (
    <div>
      <ResponsiveContainer width="100%" height={120}>
        <LineChart data={LOSS_CURVE} margin={{ top: 4, right: 2, bottom: 0, left: 2 }}>
          <CartesianGrid stroke="rgba(196,212,255,0.08)" vertical={false} />
          <XAxis hide dataKey="i" />
          <YAxis hide domain={[0.55, 0.7]} />
          <Line type="monotone" dataKey="train" stroke="#6FA6FF" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="valid" stroke="#F2A93B" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
      <div className="flex gap-5 mt-2">
        <span className="mono-label text-faint flex items-center gap-2">
          <span className="inline-block w-2 h-[2px] bg-azure" style={{ width: 8 }} />
          TRAIN 0.581
        </span>
        <span className="mono-label text-faint flex items-center gap-2">
          <span className="inline-block h-[2px] bg-amber" style={{ width: 8 }} />
          VALIDATION 0.612
        </span>
      </div>
    </div>
  );
}

function StepFourVisual() {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between h-11 px-3 bg-ink border border-rule rounded gap-3">
        <span className="text-[0.8125rem] text-vellum truncate">cpi-momentum-v4</span>
        <span className="chip chip-sage shrink-0">LIVE · PAPER</span>
      </div>
      <div className="flex items-center justify-between h-11 px-3 bg-ink border border-rule rounded gap-3">
        <span className="text-[0.8125rem] text-vellum truncate">weather-zscore-v2</span>
        <span className="chip chip-brick shrink-0">RETIRED</span>
      </div>
      <button className="btn btn-danger btn-sm w-full mt-1">
        <Power size={14} />
        Halt all deployments
      </button>
    </div>
  );
}

const STEPS = [
  {
    cap: "FIG. 12",
    title: "Pick your universe",
    body: "Filter 41,900 archived contracts down to the ones you actually want to trade. Venue, category, liquidity floor, days to resolution.",
    Visual: StepOneVisual,
  },
  {
    cap: "FIG. 13",
    title: "Assemble features",
    body: "Drag inputs from the library into your model. Momentum, spread, depth imbalance, time to resolution, cross-venue basis. Tune each one with a slider.",
    Visual: StepTwoVisual,
  },
  {
    cap: "FIG. 14",
    title: "Train and validate",
    body: "Choose logistic regression or boosted stumps, press Train, and watch the loss curve. ISOBAR always scores you on data the model has never seen.",
    Visual: StepThreeVisual,
  },
  {
    cap: "FIG. 15",
    title: "Deploy or discard",
    body: "Most models die here, and that is the system working. The ones that survive go to paper, then to a venue key with position limits you set.",
    Visual: StepFourVisual,
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="py-24 md:py-30 border-t border-rule">
      <div className="max-w-shell mx-auto px-6 md:px-10">
        <Eyebrow>THE LOOP</Eyebrow>
        <h2 className="display-2 text-vellum max-w-[22ch]">
          Four screens between an idea and a filled order.
        </h2>

        <div className="mt-16">
          {STEPS.map((s, i) => (
            <div
              key={s.cap}
              className="grid grid-cols-1 md:grid-cols-[5rem_1fr_1.2fr] gap-5 md:gap-10 py-10 border-t border-rule first:border-t-0 items-start"
            >
              <motion.div
                initial={{ opacity: 0, x: -12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5 }}
                className="mono-label text-faint"
              >
                STEP {String(i + 1).padStart(2, "0")}
              </motion.div>

              <motion.div
                initial={{ opacity: 0, x: -12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5, delay: 0.04 }}
              >
                <h3 className="display-3 text-vellum">{s.title}</h3>
                <p className="text-[0.8125rem] leading-[1.5] text-vellum-dim mt-3">{s.body}</p>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, x: 12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5, delay: 0.08 }}
                className="fig p-4"
              >
                <span className="fig-cap">{s.cap}</span>
                <s.Visual />
              </motion.div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── 4A.6 Feature grid ──────────────────────────────────────────── */

const FEATURES = [
  { cap: "FIG. 05", Icon: Layers, title: "Feature library, no imports.", body: "Twelve engineered inputs covering price action, order book microstructure, and contract structure. Each one is documented, parameterized, and computed the same way in backtest and in production." },
  { cap: "FIG. 06", Icon: SplitSquareHorizontal, title: "Walk-forward by default.", body: "You cannot accidentally score a model on its own training data. Fit, test on the next window, roll, repeat. In-sample and out-of-sample curves are always shown side by side." },
  { cap: "FIG. 07", Icon: Receipt, title: "Fees and spread are charged.", body: "Every simulated fill crosses the real spread and pays the real venue fee schedule. A strategy that only works at mid does not survive to the report." },
  { cap: "FIG. 08", Icon: Target, title: "Calibration, not just accuracy.", body: "A 70% forecast should be right 70% of the time. ISOBAR plots your reliability curve and reports Brier score and log loss alongside returns." },
  { cap: "FIG. 09", Icon: Gauge, title: "Sizing that respects ruin.", body: "Position sizes come from fractional Kelly with a hard cap you set. The backtest shows you what full Kelly would have done to your account, so you can decide not to." },
  { cap: "FIG. 10", Icon: Shield, title: "Limits you cannot talk yourself out of.", body: "Set max position, max daily loss, and max concurrent deployments once. The engine enforces them in paper and in live, and the kill switch is on every screen." },
];

export function FeatureGrid() {
  return (
    <section id="features" className="py-24 md:py-30 border-t border-rule">
      <div className="max-w-shell mx-auto px-6 md:px-10">
        <Eyebrow>WHAT IS IN THE BOX</Eyebrow>
        <h2 className="display-2 text-vellum max-w-[24ch]">
          Built for the way these markets actually behave.
        </h2>

        <div className="mt-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.cap}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.45, delay: i * 0.06 }}
              className="fig fig-hover p-6"
            >
              <span className="fig-cap">{f.cap}</span>
              <div className="w-9 h-9 rounded bg-azure-soft flex items-center justify-center">
                <f.Icon size={18} className="text-azure" />
              </div>
              <h3 className="mt-5 text-[1.0625rem] font-semibold text-vellum">{f.title}</h3>
              <p className="mt-2.5 text-[0.8125rem] leading-[1.5] text-vellum-dim">{f.body}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
