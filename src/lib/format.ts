export const fmtPct = (v: number, dp = 1, signed = true) =>
  `${signed && v > 0 ? "+" : v < 0 ? "\u2212" : ""}${Math.abs(v * 100).toFixed(dp)}%`;

export const fmtNum = (v: number, dp = 2) =>
  v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

export const fmtInt = (v: number) => Math.round(v).toLocaleString("en-US");

export const fmtMoney = (v: number, dp = 2) =>
  `${v < 0 ? "\u2212" : ""}$${Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  })}`;

export const fmtMoneySigned = (v: number, dp = 2) =>
  `${v > 0 ? "+" : v < 0 ? "\u2212" : ""}$${Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  })}`;

/** $1.24M / $412K / $9,400 */
export function fmtCompactMoney(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (a >= 1_000) return `$${Math.round(v / 1_000)}K`;
  return `$${Math.round(v)}`;
}

/** 0.6231 -> "62¢" */
export const fmtCents = (p: number) => `${Math.round(p * 100)}\u00A2`;

export const fmtSignedPct = (v: number, dp = 1) =>
  `${v >= 0 ? "+" : "\u2212"}${Math.abs(v * 100).toFixed(dp)}%`;

export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const MONTH_ABBR = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
];
