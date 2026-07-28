import { motion } from "framer-motion";
import { AlertTriangle, Pencil, Power } from "lucide-react";
import { useState } from "react";

import { fmtMoney, fmtMoneySigned } from "@/lib/format";
import { useStore } from "@/store/useStore";

/** Shared modal shell — reused by the live-mode switch and workspace reset. */
export function ConfirmModal({
  title,
  body,
  confirmWord,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmWord?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const ready = !confirmWord || typed === confirmWord;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onCancel} />
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18 }}
        className="fig p-7 w-full max-w-[440px] relative"
        role="dialog"
        aria-modal="true"
      >
        <AlertTriangle size={22} className="text-amber" />
        <h2 className="mt-4 display-3 text-vellum">{title}</h2>
        <p className="mt-3 text-[0.8125rem] leading-[1.5] text-vellum-dim">{body}</p>

        {confirmWord && (
          <div className="mt-6">
            <label className="field-label mono-label text-faint" htmlFor="confirm-word">
              TYPE "{confirmWord}" TO CONFIRM
            </label>
            <input
              id="confirm-word"
              className="field"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoFocus
            />
          </div>
        )}

        <div className="mt-6 flex gap-3">
          <button className="btn btn-ghost flex-1" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary flex-1" disabled={!ready} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export default function Deployments() {
  const deployments = useStore((s) => s.deployments);
  const settings = useStore((s) => s.settings);
  const toggleDeployment = useStore((s) => s.toggleDeployment);
  const haltAll = useStore((s) => s.haltAll);
  const setTradingMode = useStore((s) => s.setTradingMode);
  const pushToast = useStore((s) => s.pushToast);
  const [modal, setModal] = useState(false);

  const hasKey = Object.values(settings.apiKeys).some(Boolean);

  return (
    <div className="p-6 flex flex-col gap-6">
      <div className="fig p-5 flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4 flex-wrap">
          <span className="mono-label text-faint">TRADING MODE</span>
          <div className="h-10 border border-rule rounded flex overflow-hidden">
            {(["paper", "live"] as const).map((m) => (
              <button
                key={m}
                onClick={() => {
                  if (m === "live") {
                    if (!hasKey) {
                      pushToast("warn", "Connect a venue key in Settings before going live.");
                      return;
                    }
                    setModal(true);
                  } else {
                    setTradingMode("paper");
                  }
                }}
                className={`px-5 mono-label transition-colors ${
                  settings.tradingMode === m ? "bg-ink-3 text-amber" : "text-faint hover:text-vellum"
                }`}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
          {!hasKey && <span className="chip chip-brick">NO VENUE KEY</span>}
        </div>

        <button
          className="btn btn-danger"
          onClick={() => {
            haltAll();
            pushToast("warn", "All deployments halted.");
          }}
        >
          <Power size={15} />
          Halt all deployments
        </button>
      </div>

      {deployments.length === 0 ? (
        <div className="fig p-10 text-center">
          <div className="text-vellum">Nothing deployed.</div>
          <p className="mt-2 text-[0.8125rem] text-vellum-dim">
            Open a backtest report and send a model to paper to see it here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {deployments.map((d, i) => {
            const running = d.status === "running";
            return (
              <div key={d.id} className="fig p-5">
                <span className="fig-cap">DEPLOYMENT {String(i + 1).padStart(2, "0")}</span>

                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="display-3 text-vellum">{d.modelName}</h2>
                    <span className={`chip mt-2 ${running ? "chip-sage" : "chip-brick"}`}>
                      {running ? "RUNNING" : "HALTED"}
                    </span>
                  </div>
                  <button
                    onClick={() => toggleDeployment(d.id)}
                    role="switch"
                    aria-checked={running}
                    aria-label={`Toggle ${d.modelName}`}
                    className={`w-11 h-6 rounded-full shrink-0 flex items-center px-0.5 ${
                      running ? "bg-amber" : "bg-ink-4"
                    }`}
                    style={{ transition: "background-color 180ms cubic-bezier(0.22,1,0.36,1)" }}
                  >
                    <span
                      className="w-5 h-5 rounded-full bg-vellum block"
                      style={{
                        transform: running ? "translateX(20px)" : "translateX(0)",
                        transition: "transform 180ms cubic-bezier(0.22,1,0.36,1)",
                      }}
                    />
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    ["OPEN", String(d.positions.length), "text-vellum"],
                    ["TODAY P/L", fmtMoneySigned(d.todayPL), d.todayPL >= 0 ? "text-sage" : "text-brick"],
                    ["SINCE START", fmtMoneySigned(d.sinceStart), d.sinceStart >= 0 ? "text-sage" : "text-brick"],
                    ["EXPOSURE", fmtMoney(d.exposure, 0), "text-vellum"],
                  ].map(([label, value, tone]) => (
                    <div key={label}>
                      <div className="mono-label text-faint">{label}</div>
                      <div className={`mono-data mt-1.5 ${tone}`}>{value}</div>
                    </div>
                  ))}
                </div>

                <div className="mt-5 pt-5 border-t border-rule flex flex-col gap-3">
                  {[
                    ["MAX POSITION", fmtMoney(d.limits.maxPosition, 0)],
                    ["MAX DAILY LOSS", fmtMoney(d.limits.maxDailyLoss, 0)],
                    ["MAX CONCURRENT", String(d.limits.maxConcurrent)],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-4">
                      <span className="mono-label text-faint">{label}</span>
                      <span className="mono-data text-vellum flex items-center gap-2">
                        {value}
                        <button
                          className="text-faint hover:text-vellum transition-colors"
                          aria-label={`Edit ${label}`}
                          onClick={() => pushToast("ok", "Limits are edited in Settings.")}
                        >
                          <Pencil size={12} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>

                {d.positions.length > 0 && (
                  <div className="mt-5 overflow-x-auto">
                    <table className="tbl">
                      <thead>
                        <tr>
                          <th>Contract</th>
                          <th>Side</th>
                          <th className="text-right">Size</th>
                          <th className="text-right">Entry</th>
                          <th className="text-right">Mark</th>
                          <th className="text-right">P/L</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.positions.map((p) => (
                          <tr key={p.ticker}>
                            <td className="mono-data text-vellum">{p.ticker}</td>
                            <td>
                              <span className={`chip ${p.side === "YES" ? "chip-amber" : "chip-azure"}`}>
                                {p.side}
                              </span>
                            </td>
                            <td className="num text-vellum-dim">{fmtMoney(p.size, 0)}</td>
                            <td className="num text-vellum-dim">{Math.round(p.entry * 100)}¢</td>
                            <td className="num text-vellum-dim">{Math.round(p.mark * 100)}¢</td>
                            <td className={`num ${p.pl >= 0 ? "text-sage" : "text-brick"}`}>
                              {fmtMoneySigned(p.pl)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modal && (
        <ConfirmModal
          title="Switch to live trading?"
          body="Orders will be sent to your connected venue with real funds. Your position and daily loss limits stay in force, and the kill switch stays on this screen."
          confirmWord="LIVE"
          confirmLabel="Switch to live"
          onCancel={() => setModal(false)}
          onConfirm={() => {
            setTradingMode("live");
            setModal(false);
            pushToast("warn", "Live trading enabled.");
          }}
        />
      )}
    </div>
  );
}
