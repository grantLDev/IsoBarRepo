import { Download, Trash2 } from "lucide-react";
import { useState } from "react";

import { ConfirmModal } from "@/app/Deployments";
import { useDatasetMeta } from "@/components/QueryBuilder";
import { useStore } from "@/store/useStore";

const TIMEZONES = [
  "America/Detroit",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "UTC",
];

export default function Settings() {
  const settings = useStore((s) => s.settings);
  const saveSettings = useStore((s) => s.saveSettings);
  const resetWorkspace = useStore((s) => s.resetWorkspace);
  const pushToast = useStore((s) => s.pushToast);
  // Venues come from the loaded dataset, so the key list matches the venues
  // this workspace actually has history for.
  const { venues } = useDatasetMeta();

  const [limits, setLimits] = useState({
    maxPosition: settings.maxPosition,
    maxDailyLoss: settings.maxDailyLoss,
    maxConcurrent: settings.maxConcurrent,
  });
  const [keys, setKeys] = useState<Record<string, string>>(settings.apiKeys);
  const [modal, setModal] = useState(false);

  const exportAll = () => {
    const blob = new Blob([JSON.stringify(useStore.getState(), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "isobar-workspace.json";
    a.click();
    URL.revokeObjectURL(url);
    pushToast("ok", "Workspace exported.");
  };

  return (
    <div className="p-6">
      <div className="max-w-[720px] flex flex-col gap-5">
        <div className="fig p-6">
          <h2 className="display-3 text-vellum mb-5">Workspace</h2>
          <div className="flex flex-col gap-4">
            <div>
              <label className="field-label mono-label text-faint" htmlFor="display-name">DISPLAY NAME</label>
              <input
                id="display-name"
                className="field"
                value={settings.displayName}
                onChange={(e) => saveSettings({ displayName: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label mono-label text-faint" htmlFor="workspace">WORKSPACE</label>
              <input
                id="workspace"
                className="field"
                value={settings.workspace}
                onChange={(e) => saveSettings({ workspace: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label mono-label text-faint" htmlFor="timezone">TIMEZONE</label>
              <select
                id="timezone"
                className="field"
                value={settings.timezone}
                onChange={(e) => saveSettings({ timezone: e.target.value })}
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="fig p-6">
          <span className="fig-cap">KEYS</span>
          <h2 className="display-3 text-vellum mb-5">Venue keys</h2>
          <div className="flex flex-col gap-3">
            {venues.map((v) => (
              <div key={v} className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
                <span className="text-[0.8125rem] text-vellum w-[100px] shrink-0">{v}</span>
                <input
                  type="password"
                  className="field"
                  placeholder="Not connected"
                  value={keys[v] ?? ""}
                  onChange={(e) => setKeys({ ...keys, [v]: e.target.value })}
                  aria-label={`${v} API key`}
                />
                <button
                  className="btn btn-ghost btn-sm shrink-0"
                  onClick={() => {
                    saveSettings({ apiKeys: { ...settings.apiKeys, [v]: keys[v] ?? "" } });
                    pushToast(keys[v] ? "ok" : "warn", keys[v] ? `${v} connected.` : `Enter a ${v} key first.`);
                  }}
                >
                  Connect
                </button>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[0.8125rem] leading-[1.5] text-faint">
            Keys are stored in this browser only and never leave the device.
          </p>
        </div>

        <div className="fig p-6">
          <h2 className="display-3 text-vellum mb-5">Risk limits</h2>
          <div className="flex flex-col gap-4">
            {[
              ["MAX POSITION ($)", "maxPosition"],
              ["MAX DAILY LOSS ($)", "maxDailyLoss"],
              ["MAX CONCURRENT DEPLOYMENTS", "maxConcurrent"],
            ].map(([label, key]) => (
              <div key={key}>
                <label className="field-label mono-label text-faint" htmlFor={key}>{label}</label>
                <input
                  id={key}
                  type="number"
                  className="field"
                  value={limits[key as keyof typeof limits]}
                  onChange={(e) => setLimits({ ...limits, [key]: Number(e.target.value) })}
                />
              </div>
            ))}
          </div>
          <button
            className="btn btn-primary btn-sm mt-5"
            onClick={() => {
              saveSettings(limits);
              pushToast("ok", "Limits saved.");
            }}
          >
            Save limits
          </button>
        </div>

        <div className="fig p-6">
          <h2 className="display-3 text-vellum mb-5">Data</h2>
          <div className="flex flex-col gap-3">
            <button className="btn btn-ghost w-full" onClick={exportAll}>
              <Download size={14} />
              Export everything as JSON
            </button>
            <button className="btn btn-danger w-full" onClick={() => setModal(true)}>
              <Trash2 size={14} />
              Reset workspace
            </button>
          </div>
        </div>
      </div>

      {modal && (
        <ConfirmModal
          title="Reset this workspace?"
          body="This clears every model, run, and deployment in this browser. It cannot be undone."
          confirmWord="RESET"
          confirmLabel="Reset workspace"
          onCancel={() => setModal(false)}
          onConfirm={() => {
            resetWorkspace();
            setModal(false);
            pushToast("warn", "Workspace reset.");
          }}
        />
      )}
    </div>
  );
}
