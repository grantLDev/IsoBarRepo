/**
 * THE MODEL ANALYZER.
 *
 * Reads a model definition and writes, in English, what that model appears to
 * be trying to do — which relationship it is exploiting, which regimes suit it,
 * where it will break, and what is already visibly wrong with it.
 *
 * WHY THIS IS NOT AN LLM CALL
 * ───────────────────────────
 * ISOBAR is entirely client-side, so a language model would mean shipping an
 * API key in a bundle or asking every user for one. But the deeper reason is
 * that the interesting half of this is not prose generation — it is
 * measurement. "This model will struggle" is worth nothing; "your 4c edge
 * threshold sits below the 5.2c median spread on the contracts you selected,
 * so most signals it fires on cannot clear costs" is worth something, and that
 * sentence requires reading the actual panel, not paraphrasing a config.
 *
 * So the analyzer computes findings against the real universe first, and the
 * writing step only renders what it found. Every claim below traces to a number
 * this file calculated or a rule about the estimator that is true by
 * construction. Nothing is asserted that was not checked.
 *
 * A consequence worth stating: the output is deterministic. The same model
 * always produces the same reading, so two models can be compared by their
 * descriptions, and a description never drifts between sessions.
 */

import type { Universe, UniverseStats } from "@/data/provider";
import {
  ALGORITHM_BY_KEY,
  FEATURE_BY_KEY,
  TARGET_BY_KEY,
  categoryLabel,
  type AlgorithmKey,
  type CostModel,
  type TargetKey,
} from "@/lib/constants";
import type { SelectedFeature } from "@/lib/features";

export interface AnalyzerInput {
  features: SelectedFeature[];
  target: TargetKey | null;
  algorithm: AlgorithmKey;
  algoParams: Record<string, number>;
  holdingPeriod: number;
  validation: "single" | "walkforward";
  trainWindow: number;
  testWindow: number;
  costs: CostModel;
  universe: Universe;
  stats: UniverseStats;
  /** Pairs of feature keys measured as near-duplicates, from the builder. */
  collinear: { a: string; b: string; r: number }[];
  folds: number;
}

export type FindingTone = "good" | "warn" | "bad" | "neutral";

export interface Finding {
  tone: FindingTone;
  /** Short label for the chip. */
  label: string;
  /** One sentence, with the measurement in it. */
  detail: string;
}

export interface Analysis {
  /** One-line summary, used in lists and saved with the model. */
  headline: string;
  /** The main narrative: what this model is trying to do. */
  thesis: string;
  /** Where it should work. */
  worksWhen: string;
  /** Where it should not. */
  failsWhen: string;
  findings: Finding[];
  /** Empty when the draft is too incomplete to say anything. */
  ready: boolean;
}

/* ── Feature taxonomy ───────────────────────────────────────────── */

/**
 * What each feature actually *is*, in strategy terms rather than arithmetic
 * terms. The library's own `desc` says what is computed; this says what
 * believing it commits you to.
 */
interface FeatureSense {
  /** The family of edge this feature belongs to. */
  family: "trend" | "reversion" | "microstructure" | "structural" | "flow";
  /** Phrase that fits into "…by reading X". */
  reads: string;
  /** What the model is implicitly betting on when this feature carries weight. */
  bet: string;
}

const SENSE: Record<string, FeatureSense> = {
  mom_1d: {
    family: "trend",
    reads: "yesterday's price move",
    bet: "that very short-term moves continue rather than snap back",
  },
  mom_7d: {
    family: "trend",
    reads: "the past week's drift",
    bet: "that news arrives gradually and the market underreacts to it at first",
  },
  zscore: {
    family: "reversion",
    reads: "how far price has strayed from its own recent average",
    bet: "that stretched prices pull back toward their range",
  },
  vol_rlz: {
    family: "reversion",
    reads: "how violently the price has been moving",
    bet: "that the amount of disagreement in a contract predicts how it resolves",
  },
  spread: {
    family: "microstructure",
    reads: "how wide the quoted book is",
    bet: "that illiquidity itself is informative about mispricing",
  },
  depth_imb: {
    family: "microstructure",
    reads: "which side of the book is carrying more resting size",
    bet: "that visible order flow leans the way the outcome will",
  },
  vol_turn: {
    family: "flow",
    reads: "how much of the open interest turned over today",
    bet: "that bursts of trading mark the arrival of real information",
  },
  oi_delta: {
    family: "flow",
    reads: "whether money is entering or leaving the contract",
    bet: "that new positioning precedes price",
  },
  tte: {
    family: "structural",
    reads: "how long is left until settlement",
    bet: "that mispricing has a term structure — that contracts are wrong in different ways far out than near the bell",
  },
  prior: {
    family: "structural",
    reads: "the historical YES rate of comparable contracts",
    bet: "that the base rate of a category anchors what any single contract should cost",
  },
  cross_ven: {
    family: "structural",
    reads: "the gap against the same category on the other venue",
    bet: "that one venue leads and the other follows",
  },
  fav_long: {
    family: "structural",
    reads: "how far the price sits from even money",
    bet: "on the favourite-longshot bias — that cheap contracts are systematically overpriced and expensive ones underpriced",
  },
};

const FAMILY_NAME: Record<FeatureSense["family"], string> = {
  trend: "momentum",
  reversion: "mean-reversion",
  microstructure: "microstructure",
  structural: "structural mispricing",
  flow: "order-flow",
};

/* ── Writing helpers ────────────────────────────────────────────── */

const list = (items: string[]): string => {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
};

const cents = (p: number) => `${(p * 100).toFixed(1)}¢`;
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

/** The dominant family, and whether it dominates or merely leads. */
function dominantFamily(features: SelectedFeature[]) {
  const counts = new Map<FeatureSense["family"], number>();
  for (const f of features) {
    const s = SENSE[f.key];
    if (!s) continue;
    counts.set(s.family, (counts.get(s.family) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return null;
  const [family, n] = ranked[0];
  return { family, n, share: n / features.length, mixed: ranked.length > 2 };
}

/* ── The analysis ───────────────────────────────────────────────── */

export function analyzeModel(input: AnalyzerInput): Analysis {
  const { features, target, costs, stats, universe } = input;

  if (features.length === 0 || !target) {
    return {
      headline: "Not enough of the model is defined yet.",
      thesis:
        "Pick a universe, at least one feature, and a target. The reading below fills in as you go.",
      worksWhen: "",
      failsWhen: "",
      findings: [],
      ready: false,
    };
  }

  const senses = features.map((f) => SENSE[f.key]).filter(Boolean);
  const dom = dominantFamily(features);
  const targetDef = TARGET_BY_KEY[target];
  const algo = ALGORITHM_BY_KEY[input.algorithm];

  /* ── thesis ── */

  const readsList = list(senses.map((s) => s.reads));
  const primaryBet = senses[0]?.bet ?? "an unspecified relationship";

  const scope = (() => {
    const parts: string[] = [];
    if (universe.categories.length > 0 && universe.categories.length <= 3) {
      parts.push(list(universe.categories.map(categoryLabel)).toLowerCase());
    }
    if (universe.venues.length === 1) parts.push(`${universe.venues[0]} contracts`);
    if (universe.query.trim()) parts.push(`contracts matching “${universe.query.trim()}”`);
    return parts.length > 0 ? list(parts) : `${stats.contracts.toLocaleString()} contracts`;
  })();

  const targetClause =
    target === "resolves_yes"
      ? "how a contract will actually settle"
      : target === "beats_market"
        ? `which way the price moves over the next ${input.holdingPeriod} day${input.holdingPeriod === 1 ? "" : "s"}`
        : `whether today's price is off by more than ${cents(costs.mispricedThreshold)}`;

  const thesis =
    `This model predicts ${targetClause} across ${scope}, ` +
    `by reading ${readsList}. ` +
    `Its central assumption is ${primaryBet}. ` +
    (dom && dom.share >= 0.6
      ? `The inputs are overwhelmingly ${FAMILY_NAME[dom.family]} signals, so it stands or falls on whether that one effect is present in this universe.`
      : dom?.mixed
        ? `The inputs mix several unrelated families of signal, so the estimator is being asked to discover which one matters rather than being told.`
        : `The inputs combine ${list([...new Set(senses.map((s) => FAMILY_NAME[s.family]))])} signals.`);

  /* ── regime notes ── */

  const worksWhen = (() => {
    const conds: string[] = [];
    if (dom?.family === "structural") {
      conds.push(
        "books that are persistently and systematically wrong in the same direction — thin, retail-heavy contracts where nobody is arbitraging the skew away",
      );
    }
    if (dom?.family === "trend") {
      conds.push(
        "contracts resolving on a slow drip of news, where information gets priced in over days rather than in one jump",
      );
    }
    if (dom?.family === "reversion") {
      conds.push(
        "range-bound contracts far from settlement, where sentiment overshoots and comes back",
      );
    }
    if (dom?.family === "microstructure" || dom?.family === "flow") {
      conds.push(
        "liquid contracts with enough order flow that the book actually carries information",
      );
    }
    if (costs.edgeThreshold >= 0.06) {
      conds.push(
        `a high ${cents(costs.edgeThreshold)} trigger, which means few trades but each one has room to survive costs`,
      );
    }
    if (stats.medianSpread !== null && stats.medianSpread < 0.02) {
      conds.push(
        `the tight ${cents(stats.medianSpread)} median spread in this universe, which leaves more of any edge intact`,
      );
    }
    return conds.length > 0
      ? `Expect this to work in ${list(conds)}.`
      : "There is not enough signal structure here to say where it should work.";
  })();

  const failsWhen = (() => {
    const conds: string[] = [];
    if (target === "beats_market") {
      conds.push(
        "any efficiently-priced contract — a well-priced market is a martingale, so its next move is unpredictable by construction and every trade just pays the spread",
      );
    }
    if (dom?.family === "trend") {
      conds.push("contracts that gap on scheduled announcements rather than drifting");
    }
    if (dom?.family === "reversion") {
      conds.push(
        "contracts in genuine repricing, where the move away from the mean is the news and reversion never comes",
      );
    }
    if (dom?.family === "microstructure" || dom?.family === "flow") {
      conds.push("thin contracts where the book is a handful of stale orders");
    }
    if (stats.medianSpread !== null && stats.medianSpread > costs.edgeThreshold) {
      conds.push(
        `any period where spreads stay near the ${cents(stats.medianSpread)} median measured here, which is already wider than the ${cents(costs.edgeThreshold)} edge required to trade`,
      );
    }
    if (input.holdingPeriod <= 3 && target === "beats_market") {
      conds.push("high-turnover regimes, since a short hold pays the spread often");
    }
    return conds.length > 0
      ? `It should struggle in ${list(conds)}.`
      : "No specific failure regime stands out from the configuration.";
  })();

  /* ── findings: everything measured against the real universe ── */

  const findings: Finding[] = [];

  // Sample size.
  if (stats.rows < 500) {
    findings.push({
      tone: "bad",
      label: "Thin sample",
      detail: `Only ${stats.rows.toLocaleString()} training rows across ${stats.contracts} contracts. Widen the universe or lower the row stride — a walk-forward split will leave very little in each fold.`,
    });
  } else if (stats.rows > 20_000) {
    findings.push({
      tone: "good",
      label: "Good sample",
      detail: `${stats.rows.toLocaleString()} rows across ${stats.contracts.toLocaleString()} contracts.`,
    });
  }

  // Costs versus the measured spread. The single most decisive check.
  if (stats.medianSpread !== null) {
    if (costs.edgeThreshold <= stats.medianSpread) {
      findings.push({
        tone: "bad",
        label: "Edge below spread",
        detail: `Your ${cents(costs.edgeThreshold)} edge threshold is at or below the ${cents(stats.medianSpread)} median spread measured on these contracts. Most trades it fires will be underwater the moment they fill.`,
      });
    } else if (costs.edgeThreshold < stats.medianSpread * 1.5) {
      findings.push({
        tone: "warn",
        label: "Thin margin over costs",
        detail: `A ${cents(costs.edgeThreshold)} trigger against a ${cents(stats.medianSpread)} median spread leaves little room once fees and slippage are charged.`,
      });
    } else {
      findings.push({
        tone: "good",
        label: "Edge clears spread",
        detail: `The ${cents(costs.edgeThreshold)} trigger sits comfortably above the ${cents(stats.medianSpread)} median spread here.`,
      });
    }
  }

  // Where the book is assumed rather than measured.
  if (stats.bookCoverage < 0.999) {
    const share = 1 - stats.bookCoverage;
    findings.push({
      tone: share > 0.5 ? "warn" : "neutral",
      label: "Assumed spread",
      detail: `${pct(share)} of these contracts come from a venue with no historical order book, so their fills are priced at your assumed ${cents(costs.assumedSpread)} spread rather than a measured one.`,
    });
  }

  // Label balance.
  if (stats.yesRate !== null && target === "resolves_yes") {
    if (stats.yesRate < 0.15 || stats.yesRate > 0.85) {
      findings.push({
        tone: "warn",
        label: "Imbalanced labels",
        detail: `Only ${pct(stats.yesRate)} of these contracts resolved YES. A model can score well here by always guessing the majority without learning anything.`,
      });
    }
  }

  // Collinearity, measured by the builder on the real design matrix.
  for (const c of input.collinear) {
    findings.push({
      tone: "warn",
      label: "Duplicated input",
      detail: `${FEATURE_BY_KEY[c.a]?.name ?? c.a} and ${FEATURE_BY_KEY[c.b]?.name ?? c.b} move together (r = ${c.r.toFixed(2)}). Keeping both adds variance, not information.`,
    });
  }

  // Capacity versus sample: the classic overfit setup.
  const capacity =
    input.algorithm === "stumps" ? Math.round(input.algoParams.rounds ?? 220) : features.length;
  if (input.algorithm === "stumps" && stats.rows > 0 && capacity > stats.rows / 20) {
    findings.push({
      tone: "bad",
      label: "Overfit risk",
      detail: `${capacity} boosting rounds against ${stats.rows.toLocaleString()} rows is a lot of capacity for this much data. Expect the in-sample score to beat the out-of-sample one badly.`,
    });
  }
  if (input.algorithm === "logit" && (input.algoParams.l2 ?? 0) < 0.05 && features.length > 5) {
    findings.push({
      tone: "warn",
      label: "Little regularization",
      detail: `${features.length} features with L2 at ${(input.algoParams.l2 ?? 0).toFixed(2)} will let correlated inputs trade off large opposing weights.`,
    });
  }

  // Validation rigour.
  if (input.validation === "single") {
    findings.push({
      tone: "warn",
      label: "Single split",
      detail:
        "One train/test cut gives you one sample of out-of-sample performance, which is mostly luck. Walk-forward reuses the whole history and is much harder to fool.",
    });
  } else if (input.folds < 3) {
    findings.push({
      tone: "warn",
      label: "Few folds",
      detail: `Only ${input.folds} fold${input.folds === 1 ? "" : "s"} fit inside this date range at a ${input.trainWindow}/${input.testWindow} day split. Shorten the windows for a more stable estimate.`,
    });
  }

  // Purging. Off is a genuine leak, not a preference.
  if (!costs.purgeOverlap) {
    findings.push({
      tone: "bad",
      label: "Leak: purging off",
      detail:
        "With overlap purging disabled, a contract straddling a fold boundary appears in both training and test. With the settlement target every row of a contract shares one label, so the model can memorise a contract and read its answer back out.",
    });
  }

  // Kelly.
  if (costs.kellyFraction > 0.5) {
    findings.push({
      tone: "warn",
      label: "Aggressive sizing",
      detail: `At ${costs.kellyFraction.toFixed(2)}x Kelly the equity curve will be extremely volatile, and Kelly assumes your probabilities are correct — which is the thing being tested.`,
    });
  }

  // Target-specific structural warnings.
  if (target === "beats_market") {
    const trend = senses.filter((s) => s.family === "trend").length;
    if (trend === 0) {
      findings.push({
        tone: "warn",
        label: "Target/feature mismatch",
        detail:
          "This target predicts short-horizon price direction, but none of your inputs describe recent price movement.",
      });
    }
  }
  if (target === "resolves_yes" && universe.maxDays <= 5) {
    findings.push({
      tone: "neutral",
      label: "Near-settlement only",
      detail: `Rows are restricted to the last ${universe.maxDays} days before settlement, where the price has usually already converged and there is little left to predict.`,
    });
  }

  /* ── headline ── */

  const worst = findings.some((f) => f.tone === "bad")
    ? "bad"
    : findings.some((f) => f.tone === "warn")
      ? "warn"
      : "good";

  const familyPhrase = dom ? FAMILY_NAME[dom.family] : "mixed-signal";
  const headline =
    worst === "bad"
      ? `A ${familyPhrase} model on ${targetDef.name.toLowerCase()}, with problems that will likely invalidate the result.`
      : worst === "warn"
        ? `A ${familyPhrase} model on ${targetDef.name.toLowerCase()}, workable but with caveats.`
        : `A cleanly specified ${familyPhrase} model on ${targetDef.name.toLowerCase()}, using ${algo.name.toLowerCase()}.`;

  return { headline, thesis, worksWhen, failsWhen, findings, ready: true };
}

/** Flattened to plain text, for saving alongside the model record. */
export function analysisToText(a: Analysis): string {
  if (!a.ready) return a.headline;
  return [a.thesis, a.worksWhen, a.failsWhen].filter(Boolean).join(" ");
}
