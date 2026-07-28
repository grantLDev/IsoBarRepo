/**
 * The no-code query surface.
 *
 * One component edits one `Universe`, and it is used in both places a user
 * needs to describe a set of contracts: browsing the market explorer, and
 * defining a model's training universe. That is deliberate — a query you
 * refined while looking at real contracts is the same object the model trains
 * on, so "find the thing, then model the thing" is one continuous motion rather
 * than two disconnected screens with two different filter vocabularies.
 *
 * Every field the dataset carries is filterable without writing code, and the
 * option lists (venues, categories) are read from the loaded manifest rather
 * than a constant, so a dataset containing categories nobody anticipated still
 * exposes all of them.
 */

import { ChevronDown, RotateCcw, Search, X } from "lucide-react";
import { useMemo, useState } from "react";

import { DEFAULT_UNIVERSE, type Universe } from "@/data/provider";
import { getDataset } from "@/data/dataset";
import { categoryLabel } from "@/lib/constants";
import { fmtCompactMoney } from "@/lib/format";

/** Manifest-derived options. Safe to call: every caller is behind DataGate. */
export function useDatasetMeta() {
  return useMemo(() => {
    const { manifest } = getDataset();
    return {
      venues: manifest.venues,
      categories: manifest.categories,
      manifest,
    };
  }, []);
}

/* ── Small controls ─────────────────────────────────────────────── */

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`h-8 px-3 border rounded mono-label transition-colors ${
        active
          ? "border-amber text-amber bg-amber-soft"
          : "border-rule text-vellum-dim hover:border-rule2"
      }`}
    >
      {children}
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="h-9 border border-rule rounded flex overflow-hidden">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`flex-1 px-3 mono-label whitespace-nowrap transition-colors ${
            value === o.value ? "bg-ink-3 text-amber" : "text-faint hover:text-vellum"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="field-label mono-label text-faint">{label}</div>
      {children}
    </div>
  );
}

/** Two numeric bounds where the upper one may be "no limit". */
function RangeInputs({
  min,
  max,
  onMin,
  onMax,
  step = 1,
  placeholder = "no limit",
}: {
  min: number;
  max: number | null;
  onMin: (v: number) => void;
  onMax: (v: number | null) => void;
  step?: number;
  placeholder?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="number"
        className="field"
        value={min}
        min={0}
        step={step}
        onChange={(e) => onMin(Math.max(0, Number(e.target.value) || 0))}
        aria-label="Minimum"
      />
      <span className="text-faint shrink-0">—</span>
      <input
        type="number"
        className="field"
        value={max ?? ""}
        min={0}
        step={step}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value.trim();
          onMax(v === "" ? null : Math.max(0, Number(v) || 0));
        }}
        aria-label="Maximum"
      />
    </div>
  );
}

/* ── The builder ────────────────────────────────────────────────── */

export interface QueryBuilderProps {
  value: Universe;
  onChange: (patch: Partial<Universe>) => void;
  /**
   * Row filters (days to resolution, price band, stride) only mean something
   * when the query is feeding a training panel. The explorer hides them.
   */
  showRowFilters?: boolean;
  /** Result count rendered inline in the header. */
  resultCount?: number;
}

export default function QueryBuilder({
  value: u,
  onChange,
  showRowFilters = false,
  resultCount,
}: QueryBuilderProps) {
  const { venues, categories } = useDatasetMeta();
  const [expanded, setExpanded] = useState(false);

  const toggleIn = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  /**
   * How many filters are actually doing something, so the "more filters"
   * affordance can say whether hiding them is hiding anything.
   */
  const activeCount = useMemo(() => {
    const d = DEFAULT_UNIVERSE;
    let n = 0;
    if (u.venues.length) n++;
    if (u.categories.length) n++;
    if (u.status !== d.status) n++;
    if (u.outcome !== d.outcome) n++;
    if (u.minLiquidity !== d.minLiquidity || u.maxLiquidity !== d.maxLiquidity) n++;
    if (u.minVolume !== d.minVolume || u.maxVolume !== d.maxVolume) n++;
    if (u.minBars !== d.minBars) n++;
    if (u.settledFrom || u.settledTo) n++;
    if (showRowFilters) {
      if (u.minDays !== d.minDays || u.maxDays !== d.maxDays) n++;
      if (u.minPrice !== d.minPrice || u.maxPrice !== d.maxPrice) n++;
      if (u.rowStride !== d.rowStride) n++;
    }
    return n;
  }, [u, showRowFilters]);

  return (
    <div className="fig p-4">
      {/* ── always-visible row ── */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none"
          />
          <input
            className="field w-full pl-9 pr-9"
            placeholder="Search questions, tickers, categories…"
            value={u.query}
            onChange={(e) => onChange({ query: e.target.value })}
            aria-label="Search contracts"
          />
          {u.query && (
            <button
              onClick={() => onChange({ query: "" })}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-faint hover:text-vellum"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="w-[200px]">
          <Segmented
            value={u.status}
            onChange={(status) => onChange({ status })}
            options={[
              { value: "settled", label: "SETTLED" },
              { value: "open", label: "OPEN" },
              { value: "all", label: "ALL" },
            ]}
          />
        </div>

        <button
          onClick={() => setExpanded((e) => !e)}
          className="btn btn-quiet btn-sm"
          aria-expanded={expanded}
        >
          Filters
          {activeCount > 0 && (
            <span className="ml-1 px-1.5 rounded bg-amber-soft text-amber mono-label">
              {activeCount}
            </span>
          )}
          <ChevronDown
            size={14}
            className={`transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>

        {activeCount > 0 && (
          <button
            onClick={() =>
              onChange({
                ...DEFAULT_UNIVERSE,
                // The text box is the one thing a "clear filters" action
                // should leave alone; wiping what someone just typed is
                // never what they meant.
                query: u.query,
              })
            }
            className="btn btn-quiet btn-sm"
            title="Reset every filter"
          >
            <RotateCcw size={13} />
            Reset
          </button>
        )}

        {resultCount !== undefined && (
          <span className="ml-auto mono-label text-faint whitespace-nowrap">
            {resultCount.toLocaleString()} CONTRACTS
          </span>
        )}
      </div>

      {/* ── expanded filters ── */}
      {expanded && (
        <div className="mt-5 pt-5 border-t border-rule grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          <Field label="VENUE">
            <div className="flex flex-wrap gap-2">
              {venues.map((v) => (
                <Chip
                  key={v}
                  active={u.venues.includes(v)}
                  onClick={() => onChange({ venues: toggleIn(u.venues, v) })}
                >
                  {v}
                </Chip>
              ))}
            </div>
          </Field>

          <Field label="OUTCOME">
            <Segmented
              value={u.outcome}
              onChange={(outcome) => onChange({ outcome })}
              options={[
                { value: "all", label: "EITHER" },
                { value: "yes", label: "RESOLVED YES" },
                { value: "no", label: "RESOLVED NO" },
              ]}
            />
          </Field>

          <Field label="MINIMUM BARS OF HISTORY">
            <input
              type="number"
              className="field"
              min={2}
              value={u.minBars}
              onChange={(e) => onChange({ minBars: Math.max(2, Number(e.target.value) || 2) })}
              aria-label="Minimum bars"
            />
          </Field>

          <div className="md:col-span-2 xl:col-span-3">
            <Field label={`CATEGORY${u.categories.length ? ` · ${u.categories.length} SELECTED` : ""}`}>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <Chip
                    key={c}
                    active={u.categories.includes(c)}
                    onClick={() => onChange({ categories: toggleIn(u.categories, c) })}
                  >
                    {categoryLabel(c)}
                  </Chip>
                ))}
              </div>
            </Field>
          </div>

          <Field label={`LIQUIDITY · ${fmtCompactMoney(u.minLiquidity)}+`}>
            <RangeInputs
              min={u.minLiquidity}
              max={u.maxLiquidity}
              step={10_000}
              onMin={(minLiquidity) => onChange({ minLiquidity })}
              onMax={(maxLiquidity) => onChange({ maxLiquidity })}
            />
          </Field>

          <Field label={`LIFETIME VOLUME · ${fmtCompactMoney(u.minVolume)}+`}>
            <RangeInputs
              min={u.minVolume}
              max={u.maxVolume}
              step={10_000}
              onMin={(minVolume) => onChange({ minVolume })}
              onMax={(maxVolume) => onChange({ maxVolume })}
            />
          </Field>

          <Field label="SETTLED BETWEEN">
            <div className="flex items-center gap-2">
              <input
                type="date"
                className="field"
                value={u.settledFrom ?? ""}
                onChange={(e) => onChange({ settledFrom: e.target.value || null })}
                aria-label="Settled from"
              />
              <span className="text-faint shrink-0">—</span>
              <input
                type="date"
                className="field"
                value={u.settledTo ?? ""}
                onChange={(e) => onChange({ settledTo: e.target.value || null })}
                aria-label="Settled to"
              />
            </div>
          </Field>

          {showRowFilters && (
            <>
              <div className="md:col-span-2 xl:col-span-3 pt-4 mt-1 border-t border-rule">
                <div className="mono-label text-amber">ROW FILTERS</div>
                <p className="mt-1.5 text-[0.75rem] leading-[1.5] text-faint max-w-[640px]">
                  These do not change which contracts are in the universe — they choose
                  which <em>bars</em> of each contract become training rows. A contract can
                  match every filter above and still contribute nothing.
                </p>
              </div>

              <Field label="DAYS TO RESOLUTION">
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    className="field"
                    min={0}
                    value={u.minDays}
                    onChange={(e) => onChange({ minDays: Math.max(0, Number(e.target.value) || 0) })}
                    aria-label="Minimum days to resolution"
                  />
                  <span className="text-faint shrink-0">—</span>
                  <input
                    type="number"
                    className="field"
                    min={1}
                    value={u.maxDays}
                    onChange={(e) => onChange({ maxDays: Math.max(1, Number(e.target.value) || 1) })}
                    aria-label="Maximum days to resolution"
                  />
                </div>
              </Field>

              <Field
                label={`PRICE BAND · ${Math.round(u.minPrice * 100)}¢ – ${Math.round(u.maxPrice * 100)}¢`}
              >
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0.01}
                    max={0.99}
                    step={0.01}
                    value={u.minPrice}
                    onChange={(e) =>
                      onChange({ minPrice: Math.min(Number(e.target.value), u.maxPrice) })
                    }
                    className="flex-1 min-w-0"
                    aria-label="Minimum price"
                  />
                  <input
                    type="range"
                    min={0.01}
                    max={0.99}
                    step={0.01}
                    value={u.maxPrice}
                    onChange={(e) =>
                      onChange({ maxPrice: Math.max(Number(e.target.value), u.minPrice) })
                    }
                    className="flex-1 min-w-0"
                    aria-label="Maximum price"
                  />
                </div>
              </Field>

              <Field label={`ROW STRIDE · EVERY ${u.rowStride} DAY${u.rowStride === 1 ? "" : "S"}`}>
                <input
                  type="range"
                  min={1}
                  max={14}
                  step={1}
                  value={u.rowStride}
                  onChange={(e) => onChange({ rowStride: Number(e.target.value) })}
                  className="w-full"
                  aria-label="Row stride"
                />
              </Field>
            </>
          )}
        </div>
      )}
    </div>
  );
}
