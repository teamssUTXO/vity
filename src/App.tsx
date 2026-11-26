import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { TitleBar } from "./components/TitleBar";
import { Sidebar, type View } from "./components/Sidebar";
import { useI18n } from "./i18n";
import { api, type AppStatus } from "./lib/api";
import { Mcp } from "./views/Mcp";
import { Settings } from "./views/Settings";
import { Today } from "./views/Today";
import { Upcoming } from "./views/Upcoming";

function useAppStatus() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    const load = () => api.getAppStatus().then(setStatus).catch(() => setStatus(null));
    load();
    // Refresh when the window comes back, so the status stays current.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  return status;
}

export default function App() {
  const [view, setView] = useState<View>("today");
  const status = useAppStatus();
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && isTauri()) {
        api.hideMainWindow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The tray menu asks for a view ("MCP" entry).
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = listen<View>("navigate", (e) => setView(e.payload));
    return () => {
      unlisten.then((off) => off());
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar view={view} onChange={setView} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          {view === "today" && <Today status={status} />}
          {view === "calendar" && <Upcoming title={t("nav.calendar")} step={3} />}
          {view === "alerts" && <Upcoming title={t("nav.alerts")} step={4} />}
          {view === "mcp" && <Mcp />}
          {view === "settings" && <Settings />}
        </main>
      </div>
    </div>
  );
}
