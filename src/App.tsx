import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Palette } from "./components/Palette";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { useI18n } from "./i18n";
import { api, type AppStatus } from "./lib/api";
import { DataProvider, useBump } from "./lib/data";
import { notes } from "./lib/notes";
import { RouteProvider, useRoute } from "./lib/route";
import { Mcp } from "./views/Mcp";
import { PageView } from "./views/PageView";
import { PlaceView } from "./views/PlaceView";
import { Settings } from "./views/Settings";
import { Today } from "./views/Today";
import { TrashView } from "./views/TrashView";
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

function Shell() {
  const { route, go, place } = useRoute();
  const bump = useBump();
  const status = useAppStatus();
  const { t } = useI18n();
  const [palette, setPalette] = useState(false);
  const [creatingSpace, setCreatingSpace] = useState(false);

  // Escape hides the window unless an overlay or field already handled it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && isTauri()) {
        api.hideMainWindow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // App-wide shortcuts. Capture phase so they also work while typing in the editor.
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (key === "n") {
        e.preventDefault();
        setPalette(false);
        const page = await notes.createPage(place, e.shiftKey ? "card" : "note");
        bump();
        go({ view: "page", id: page.id, place });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [place, go, bump]);

  // The tray menu asks for a view ("MCP" entry).
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = listen<string>("navigate", (e) => {
      if (e.payload === "mcp") go({ view: "mcp" });
    });
    return () => {
      unlisten.then((off) => off());
    };
  }, [go]);

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar onSearch={() => setPalette(true)} creating={creatingSpace} setCreating={setCreatingSpace} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          {route.view === "today" && <Today status={status} />}
          {route.view === "calendar" && <Upcoming title={t("nav.calendar")} step={3} />}
          {route.view === "alerts" && <Upcoming title={t("nav.alerts")} step={4} />}
          {route.view === "mcp" && <Mcp />}
          {route.view === "settings" && <Settings />}
          {route.view === "trash" && <TrashView />}
          {route.view === "place" && <PlaceView key={String(route.place)} place={route.place} />}
          {route.view === "page" && <PageView id={route.id} />}
        </main>
      </div>
      {palette && <Palette onClose={() => setPalette(false)} onNewSpace={() => setCreatingSpace(true)} />}
    </div>
  );
}

export default function App() {
  return (
    <DataProvider>
      <RouteProvider>
        <Shell />
      </RouteProvider>
    </DataProvider>
  );
}
