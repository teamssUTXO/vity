import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { NoteDnd } from "./components/NoteDnd";
import { Toaster } from "./components/Toaster";
import { Palette } from "./components/Palette";
import { ShortcutsDialog } from "./components/Shortcuts";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { api, type AppStatus } from "./lib/api";
import { DataProvider, useBump } from "./lib/data";
import { notes } from "./lib/notes";
import { SESSIONS_CHANGED } from "./lib/sessions";
import { RouteProvider, useRoute, type Route } from "./lib/route";
import { useShortcuts } from "./lib/shortcuts";
import { watchUpdates } from "./lib/updates";
import { CalendarView } from "./views/CalendarView";
import { Mcp } from "./views/Mcp";
import { PageView } from "./views/PageView";
import { PlaceView } from "./views/PlaceView";
import { Settings } from "./views/Settings";
import { Today } from "./views/Today";
import { TrashView } from "./views/TrashView";
import { AlertsView } from "./views/AlertsView";
import { ReviewView } from "./views/ReviewView";
import { ALERTS_CHANGED } from "./lib/alerts";
import { GuideView, useGuide } from "./onboarding/Guide";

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
  const { route, go, back, place } = useRoute();
  const bump = useBump();
  const status = useAppStatus();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [creatingSpace, setCreatingSpace] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useSidebarOpen();
  const toggleSidebar = () => setSidebarOpen(!sidebarOpen);

  // The getting-started guide: its screens cover the app (which then takes no
  // shortcut, and no focus: see Setup); its coach points at the app, sidebar
  // included, so that one shows. Not `inert`: WebView2 kept the app inert now and
  // then once it was lifted (the attribute gone, its children still unclickable).
  const guide = useGuide();
  const covered = guide.step?.kind === "screen";
  const coaching = guide.step?.kind === "coach";
  useEffect(() => {
    if (coaching) setSidebarOpen(true);
    // The search left open would hide what the next step points at.
    setPalette(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guide.step?.id]);

  // The installed build looks for its next version; a dev build never does.
  const dev = status?.dev;
  useEffect(() => (dev === false ? watchUpdates() : undefined), [dev]);

  // A new page starts at its top, and fades in.
  const main = useRef<HTMLElement>(null);
  const at = JSON.stringify(route);
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    el.scrollTop = 0;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
  }, [at]);

  // App-wide shortcuts (see lib/shortcuts): search, a new note, going places, the help.
  const to = (r: Route) => () => {
    setPalette(false);
    setHelp(false);
    go(r);
  };
  useShortcuts({
    search: () => {
      setHelp(false);
      setPalette((p) => !p);
    },
    newNote: async () => {
      setPalette(false);
      const page = await notes.createPage(place);
      bump();
      go({ view: "page", id: page.id, place });
    },
    back,
    help: () => setHelp(true),
    goToday: to({ view: "today" }),
    goCalendar: to({ view: "calendar" }),
    goAlerts: to({ view: "alerts" }),
    goReview: to({ view: "review" }),
    goInbox: to({ view: "place", place: "inbox" }),
    goSettings: to({ view: "settings" }),
  }, !covered);

  // Alerts fired or answered, sessions moved along (by the user or the clock):
  // refresh what lists them.
  useEffect(() => {
    if (!isTauri()) return;
    const offs = [ALERTS_CHANGED, SESSIONS_CHANGED].map((e) => listen(e, () => bump()));
    return () => {
      for (const off of offs) off.then((f) => f());
    };
  }, [bump]);

  // Files dropped from the system reach the page (a note takes images), so one dropped
  // where nothing takes it is refused here: left alone, it opens in the window in vity's place.
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (!files(e) || e.defaultPrevented) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "none";
    };
    const drop = (e: DragEvent) => files(e) && e.preventDefault();
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // The backend asks for a view: "mcp" (tray menu), "today" (the bar) or "page:<id>" (a reminder's note).
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = listen<string>("navigate", (e) => {
      if (e.payload === "mcp") go({ view: "mcp" });
      if (e.payload === "today") go({ view: "today" });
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
        <main ref={main} className={`min-w-0 flex-1 overflow-y-auto ${route.view === "calendar" ? "no-scrollbar" : ""}`}>
          {route.view === "today" && <Today status={status} />}
          {route.view === "calendar" && <CalendarView />}
          {route.view === "alerts" && <AlertsView />}
          {route.view === "review" && <ReviewView />}
          {route.view === "mcp" && <Mcp />}
          {route.view === "settings" && <Settings status={status} onRestartGuide={guide.restart} onShortcuts={() => setHelp(true)} />}
          {route.view === "trash" && <TrashView />}
          {route.view === "place" && <PlaceView key={String(route.place)} place={route.place} />}
          {route.view === "page" && <PageView id={route.id} />}
        </main>
      </div>
      </NoteDnd>
      {palette && (
        <Palette onClose={() => setPalette(false)} onNewSpace={() => setCreatingSpace(true)} onShortcuts={() => setHelp(true)} />
      )}
      {help && <ShortcutsDialog onClose={() => setHelp(false)} />}
      <GuideView guide={guide} hotkey={status?.hotkey} />
      <Toaster />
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
