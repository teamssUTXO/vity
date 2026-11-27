import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { NoteDnd } from "./components/NoteDnd";
import { Palette } from "./components/Palette";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { api, type AppStatus } from "./lib/api";
import { DataProvider, useBump } from "./lib/data";
import { todayIso } from "./lib/dates";
import { notes } from "./lib/notes";
import { RouteProvider, useRoute } from "./lib/route";
import { CalendarView } from "./views/CalendarView";
import { Mcp } from "./views/Mcp";
import { PageView } from "./views/PageView";
import { PlaceView } from "./views/PlaceView";
import { Settings } from "./views/Settings";
import { Today } from "./views/Today";
import { TrashView } from "./views/TrashView";
import { AlertsView } from "./views/AlertsView";
import { ALERTS_CHANGED } from "./lib/alerts";
import { FOCUS_CHANGED } from "./lib/focus";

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

const SIDEBAR_KEY = "vity.sidebarOpen";

/** Sidebar visibility, remembered on this machine (a view preference, not data). */
function useSidebarOpen() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== "0";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, open ? "1" : "0");
    } catch {
      // Storage unavailable: the choice just isn't remembered.
    }
  }, [open]);
  return [open, setOpen] as const;
}

function Shell() {
  const { route, go, place } = useRoute();
  const bump = useBump();
  const status = useAppStatus();
  const [palette, setPalette] = useState(false);
  const [creatingSpace, setCreatingSpace] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useSidebarOpen();
  const toggleSidebar = () => setSidebarOpen(!sidebarOpen);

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
        const page = await notes.createPage(place);
        bump();
        go({ view: "page", id: page.id, place });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [place, go, bump]);

  // Carry unfinished notes of past days over to today: at start, when the window comes back,
  // and every few minutes so a window left open overnight catches up.
  useEffect(() => {
    let lastDay = "";
    const run = () => {
      const today = todayIso();
      if (today === lastDay) return;
      notes
        .carryOver(today)
        .then((moved) => {
          lastDay = today;
          if (moved > 0) bump();
        })
        .catch(() => {});
    };
    run();
    const timer = window.setInterval(run, 5 * 60_000);
    window.addEventListener("focus", run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", run);
    };
  }, [bump]);

  // Alerts fired, done or snoozed: refresh what lists them.
  useEffect(() => {
    if (!isTauri()) return;
    const offs = [listen(ALERTS_CHANGED, () => bump()), listen(FOCUS_CHANGED, () => bump())];
    return () => {
      for (const off of offs) off.then((f) => f());
    };
  }, [bump]);

  // The backend asks for a view: "mcp" (tray menu) or "page:<id>" (an alert's note).
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = listen<string>("navigate", (e) => {
      if (e.payload === "mcp") go({ view: "mcp" });
      const page = /^page:(\d+)$/.exec(e.payload);
      if (page) go({ view: "page", id: Number(page[1]), place: "inbox" });
    });
    return () => {
      unlisten.then((off) => off());
    };
  }, [go]);

  return (
    <div className="flex h-full flex-col">
      <TitleBar sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
      {/* Notes dragged from any list can be dropped on calendar days or sidebar spaces. */}
      <NoteDnd>
      <div className="flex min-h-0 flex-1">
        <div
          inert={!sidebarOpen}
          className={`flex shrink-0 overflow-hidden transition-[width] duration-200 ease-out ${
            sidebarOpen ? "w-[232px]" : "w-0"
          }`}
        >
          <Sidebar
            onSearch={() => setPalette(true)}
            creating={creatingSpace}
            setCreating={(v) => {
              if (v) setSidebarOpen(true);
              setCreatingSpace(v);
            }}
          />
        </div>
        <main className="min-w-0 flex-1 overflow-y-auto">
          {route.view === "today" && <Today status={status} />}
          {route.view === "calendar" && <CalendarView />}
          {route.view === "alerts" && <AlertsView />}
          {route.view === "mcp" && <Mcp />}
          {route.view === "settings" && <Settings status={status} />}
          {route.view === "trash" && <TrashView />}
          {route.view === "place" && <PlaceView key={String(route.place)} place={route.place} />}
          {route.view === "page" && <PageView id={route.id} />}
        </main>
      </div>
      </NoteDnd>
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
