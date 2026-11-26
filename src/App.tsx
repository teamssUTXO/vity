import { useEffect, useState } from "react";
import { TitleBar } from "./components/TitleBar";
import { Sidebar, type View } from "./components/Sidebar";
import { api, type AppStatus } from "./lib/api";

const todayLabel = () =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

function useAppStatus() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  useEffect(() => {
    const load = () => api.getAppStatus().then(setStatus).catch(() => setStatus(null));
    load();
    // Refresh when the window comes back, so the status stays current.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  return status;
}

function StatusRow({
  label,
  state,
  children,
}: {
  label: string;
  state: "ok" | "warn" | "neutral";
  children: React.ReactNode;
}) {
  const chip = {
    ok: "bg-ok-bg text-ok",
    warn: "bg-warn-bg text-warn",
    neutral: "bg-soft text-muted",
  }[state];
  const text = { ok: "Actif", warn: "À vérifier", neutral: "Info" }[state];
  return (
    <div className="grid grid-cols-[180px_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-3 last:border-b-0">
      <span className="text-muted">{label}</span>
      <span className="min-w-0 break-words">{children}</span>
      <span className={`rounded-full px-2.5 py-px text-xs font-medium ${chip}`}>{text}</span>
    </div>
  );
}

function Today({ status }: { status: AppStatus | null }) {
  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-8 px-10 py-10">
      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted first-letter:uppercase">{todayLabel()}</span>
        <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">Aujourd'hui</h1>
      </div>

      <section className="rounded-xl border border-line px-5 py-2">
        {status ? (
          <>
            <StatusRow label="Raccourci" state={status.hotkey.registered ? "ok" : "warn"}>
              {status.hotkey.registered ? (
                <>
                  <kbd>{status.hotkey_label}</kbd> ouvre et cache prod-vity
                </>
              ) : (
                status.hotkey.error
              )}
            </StatusRow>
            <StatusRow
              label="Démarrage avec Windows"
              state={status.autostart_enabled ? "ok" : "neutral"}
            >
              {status.autostart_enabled
                ? "prod-vity se lance à l'ouverture de session"
                : status.dev
                  ? "S'active dans la version installée"
                  : "Désactivé"}
            </StatusRow>
            <StatusRow label="Données" state="neutral">
              <span className="text-[13px] text-muted">{status.db_path}</span>
            </StatusRow>
          </>
        ) : (
          <p className="py-3 text-muted">Chargement…</p>
        )}
      </section>

      <p className="text-[13px] text-faint">
        <kbd>Échap</kbd> cache la fenêtre. prod-vity reste dans la zone de notification.
      </p>
    </div>
  );
}

function Upcoming({ title, step }: { title: string; step: number }) {
  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-2 px-10 py-10">
      <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{title}</h1>
      <p className="text-muted">Cette vue arrive à l'étape {step} du plan.</p>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<View>("today");
  const status = useAppStatus();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        api.hideMainWindow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar view={view} onChange={setView} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          {view === "today" && <Today status={status} />}
          {view === "calendar" && <Upcoming title="Calendrier" step={3} />}
          {view === "alerts" && <Upcoming title="Alertes" step={4} />}
        </main>
      </div>
    </div>
  );
}
