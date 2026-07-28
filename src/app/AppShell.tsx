import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Boxes,
  ChevronRight,
  LayoutDashboard,
  LineChart,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Rocket,
  Settings as SettingsIcon,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useParams } from "react-router-dom";

import Mark from "@/components/Mark";
import { fmtMoney } from "@/lib/format";
import { useStore } from "@/store/useStore";

const NAV = [
  { to: "/app", end: true, Icon: LayoutDashboard, label: "Dashboard", title: "Dashboard" },
  { to: "/app/markets", Icon: Radar, label: "Markets", title: "Markets" },
  { to: "/app/build", Icon: Boxes, label: "Model builder", title: "Model builder" },
  { to: "/app/backtests", Icon: LineChart, label: "Backtests", title: "Backtests" },
  { to: "/app/deploy", Icon: Rocket, label: "Deployments", title: "Deployments" },
  { to: "/app/settings", Icon: SettingsIcon, label: "Settings", title: "Settings" },
];

function useScreenTitle() {
  const { pathname } = useLocation();
  const { id } = useParams();
  const runs = useStore((s) => s.runs);

  if (pathname.startsWith("/app/backtest/")) {
    const run = runs.find((r) => r.id === id);
    return run?.modelName ?? "Backtest report";
  }
  const match = [...NAV].reverse().find((n) => pathname === n.to || pathname.startsWith(n.to + "/"));
  return match?.title ?? "Dashboard";
}

function Rail({ collapsed, onClose }: { collapsed: boolean; onClose?: () => void }) {
  const toggleRail = useStore((s) => s.toggleRail);

  return (
    <div className="h-full flex flex-col bg-ink-2">
      <div className="h-16 flex items-center px-5 border-b border-rule shrink-0">
        <Mark size={16} />
        {!collapsed && (
          <span className="ml-2.5 font-sans font-bold text-[1.0625rem] tracking-[0.06em] wide text-vellum">
            ISOBAR
          </span>
        )}
        {onClose && (
          <button className="btn btn-quiet btn-sm ml-auto px-2" onClick={onClose} aria-label="Close menu">
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="flex-1 py-4 px-3 flex flex-col gap-1 overflow-y-auto scroll-thin">
        {NAV.map(({ to, end, Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onClose}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
              [
                "relative flex items-center gap-3 h-10 px-3 rounded text-[0.875rem] transition-colors duration-150",
                isActive
                  ? "bg-amber-soft text-amber before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:bg-amber"
                  : "text-vellum-dim hover:text-vellum hover:bg-ink-3",
              ].join(" ")
            }
          >
            <Icon size={16} className="shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="p-3 border-t border-rule shrink-0">
        {!collapsed && (
          <div className="fig p-3">
            <div className="mono-label text-faint">PLAN</div>
            <div className="mt-1 text-[0.8125rem] text-vellum">Observer · free</div>
            <button className="mt-3 btn btn-ghost btn-sm w-full">Upgrade</button>
          </div>
        )}
        <button className="btn btn-quiet btn-sm w-full mt-2" onClick={toggleRail}>
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </div>
  );
}

export default function AppShell() {
  const collapsed = useStore((s) => s.railCollapsed);
  const paperBalance = useStore((s) => s.paperBalance);
  const { pathname } = useLocation();
  const [drawer, setDrawer] = useState(false);
  const title = useScreenTitle();

  useEffect(() => setDrawer(false), [pathname]);

  return (
    <div className="flex h-screen overflow-hidden bg-ink">
      <aside
        className="shrink-0 border-r border-rule hidden lg:block transition-[width] duration-200"
        style={{ width: collapsed ? 64 : 240 }}
      >
        <Rail collapsed={collapsed} />
      </aside>

      <AnimatePresence>
        {drawer && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-40 lg:hidden"
              onClick={() => setDrawer(false)}
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "tween", duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 left-0 z-50 w-[240px] border-r border-rule lg:hidden"
            >
              <Rail collapsed={false} onClose={() => setDrawer(false)} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 shrink-0 border-b border-rule flex items-center justify-between px-4 sm:px-6 gap-4">
          <div className="flex items-center min-w-0">
            <button
              className="btn btn-quiet btn-sm px-2 mr-2 lg:hidden"
              onClick={() => setDrawer(true)}
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <span className="mono-label text-faint hidden sm:inline">ISOBAR</span>
            <ChevronRight size={12} className="text-faint mx-2 hidden sm:inline" />
            <span className="text-[0.9375rem] text-vellum truncate">{title}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="chip chip-sage hidden md:inline-flex">
              <span
                className="w-1.5 h-1.5 rounded-full bg-sage"
                style={{ animation: "pulse 2s ease-in-out infinite" }}
              />
              MARKETS OPEN
            </span>
            <span className="hidden sm:flex items-baseline gap-2">
              <span className="mono-label text-faint">PAPER</span>
              <span className="mono-data text-vellum">{fmtMoney(paperBalance)}</span>
            </span>
            <button
              className="w-9 h-9 rounded hover:bg-ink-3 text-vellum-dim flex items-center justify-center transition-colors"
              aria-label="Notifications"
            >
              <Bell size={16} />
            </button>
            <span className="w-7 h-7 rounded-full bg-ink-4 border border-rule2 flex items-center justify-center mono-label text-vellum">
              GK
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto scroll-thin">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
