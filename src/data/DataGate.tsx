/**
 * The hard fail.
 *
 * Every screen that reads market data renders inside this gate. If the dataset
 * has not been fetched, or fails to parse, the app stops here and explains how
 * to get one — it does not fall back to generated data. That is the whole point
 * of the rewrite: a workbench that silently substitutes a random walk when the
 * real book is missing will happily report a Sharpe of 1.6 on a strategy that
 * has never touched a real price, and the user has no way to tell.
 *
 * The failure screen is therefore a first-class part of the product rather than
 * an error boundary afterthought: it names the exact command, states what it
 * will fetch, and links the free sources.
 */

import { AlertTriangle, Database, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { DatasetError, loadDataset } from "@/data/dataset";

type State =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "error"; title: string; detail: string };

const FETCH_CMD = "npm run data:fetch";

export default function DataGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });

    loadDataset().then(
      () => {
        if (!cancelled) setState({ kind: "ready" });
      },
      (err: unknown) => {
        if (cancelled) return;
        if (err instanceof DatasetError) {
          setState({ kind: "error", title: err.message, detail: err.detail });
        } else {
          setState({
            kind: "error",
            title: "The dataset could not be loaded.",
            detail: (err as Error).message,
          });
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (state.kind === "ready") return <>{children}</>;

  if (state.kind === "loading") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6">
        <Loader2 size={22} className="text-amber animate-spin" />
        <div className="mono-label text-faint">LOADING MARKET HISTORY</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="fig p-8 max-w-[680px] w-full">
        <span className="fig-cap">NO DATA</span>

        <div className="flex items-start gap-3">
          <AlertTriangle size={20} className="text-amber shrink-0 mt-1" />
          <div className="min-w-0">
            <h1 className="display-3 text-vellum">{state.title}</h1>
            <p className="mt-2 text-[0.875rem] leading-[1.6] text-vellum-dim">{state.detail}</p>
          </div>
        </div>

        <div className="mt-7 pt-6 border-t border-rule">
          <div className="mono-label text-faint">FETCH REAL MARKET HISTORY</div>
          <pre className="mt-3 p-4 bg-ink border border-rule rounded font-mono text-[0.8125rem] text-vellum overflow-x-auto">
            {FETCH_CMD}
          </pre>
          <p className="mt-3 text-[0.8125rem] leading-[1.6] text-vellum-dim">
            Downloads settled contracts and their daily price history from the free public
            Kalshi and Polymarket read APIs, then writes them to{" "}
            <code className="text-vellum">public/data</code>. Expect 20&ndash;60 minutes — price
            history is one request per contract and the endpoints are rate-limited. For a
            faster start, <code className="text-vellum">--source kalshi --limit 400</code> is
            the only free feed that carries a historical bid/ask.
          </p>
        </div>

        <div className="mt-6 pt-6 border-t border-rule">
          <div className="mono-label text-faint">OR IMPORT A BULK DUMP</div>
          <p className="mt-3 text-[0.8125rem] leading-[1.6] text-vellum-dim">
            If the APIs are blocked on your network, these free datasets can be imported with{" "}
            <code className="text-vellum">--source local</code>:
          </p>
          <ul className="mt-3 flex flex-col gap-1.5 text-[0.8125rem] text-vellum-dim">
            {[
              ["Jon-Becker/prediction-market-analysis", "MIT · Polymarket + Kalshi · 36 GiB"],
              ["SII-WANGZJ/Polymarket_data", "MIT · on-chain, via HuggingFace"],
              ["manja316/polymarket-historical-data", "CC-BY-4.0 · markets.csv is free"],
            ].map(([repo, note]) => (
              <li key={repo} className="flex flex-wrap gap-x-2">
                <code className="text-vellum">{repo}</code>
                <span className="text-faint">{note}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[0.75rem] leading-[1.6] text-faint">
            Run <code className="text-vellum-dim">npm run data:fetch -- --help</code> for the
            full option list, and <code className="text-vellum-dim">npm run data:check</code> to
            validate a dataset once it is built.
          </p>
        </div>

        <div className="mt-7 flex items-center gap-3">
          <button className="btn btn-primary" onClick={() => setAttempt((a) => a + 1)}>
            <Database size={16} />
            Retry
          </button>
          <span className="mono-label text-faint">
            ISOBAR WILL NOT SIMULATE DATA IT DOES NOT HAVE
          </span>
        </div>
      </div>
    </div>
  );
}
