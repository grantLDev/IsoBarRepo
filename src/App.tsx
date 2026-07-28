import { Navigate, Route, Routes } from "react-router-dom";
import Landing from "@/landing/Landing";
import AppShell from "@/app/AppShell";
import Dashboard from "@/app/Dashboard";
import Markets from "@/app/Markets";
import ModelBuilder from "@/app/ModelBuilder";
import BacktestIndex from "@/app/BacktestIndex";
import BacktestReport from "@/app/BacktestReport";
import Deployments from "@/app/Deployments";
import Settings from "@/app/Settings";
import Toasts from "@/components/Toasts";

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="markets" element={<Markets />} />
          <Route path="build" element={<ModelBuilder />} />
          <Route path="backtests" element={<BacktestIndex />} />
          <Route path="backtest/:id" element={<BacktestReport />} />
          <Route path="deploy" element={<Deployments />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
    </>
  );
}
