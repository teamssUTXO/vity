import type { CSSProperties, ReactNode } from "react";
import { Bell, CalendarDays, ChevronRight, FileText, Plug, Search, StickyNote } from "lucide-react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { MODULES_OPEN, useStoredFlag } from "../lib/prefs";

type Feature = { id: string; icon: ReactNode; ready: boolean };

const features: Feature[] = [
  { id: "notes", icon: <FileText />, ready: true },
  { id: "search", icon: <Search />, ready: true },
  { id: "calendar", icon: <CalendarDays />, ready: true },
  { id: "alerts", icon: <Bell />, ready: true },
  { id: "sticky", icon: <StickyNote />, ready: false },
  { id: "ai", icon: <Plug />, ready: false },
];

const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

/** Each module of vity, marked ready or coming in a later step. */
export function ModuleTiles() {
  const { t } = useI18n();
  const [open, setOpen] = useStoredFlag(MODULES_OPEN);
  return (
    <section className="flex flex-col gap-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="vity-modules"
        onClick={() => setOpen(!open)}
        className="flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink"
      >
        <ChevronRight
          aria-hidden
          className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
        />
        {t("home.inside")}
      </button>
      {open && (
        <ul id="vity-modules" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {features.map((f, i) => (
            <li
              key={f.id}
              className="vity-rise flex flex-col gap-1.5 rounded-2xl border border-line px-4 py-3.5"
              style={delay(120 + i * 60)}
            >
              <span className="flex items-center justify-between">
                <span className="grid size-7 place-items-center rounded-lg bg-soft text-ink [&>svg]:size-[15px]">
                  {f.icon}
                </span>
                <span
                  className={`rounded-full px-2 py-px text-[11px] font-medium ${
                    f.ready ? "bg-ok-bg text-ok" : "bg-soft text-muted"
                  }`}
                >
                  {f.ready ? t("home.ready") : t("home.soon")}
                </span>
              </span>
              <span className="font-medium">
                {t(`home.f.${f.id}` as MessageKey)}
              </span>
              <span className="text-[13px] leading-snug text-muted">
                {t(`home.f.${f.id}.desc` as MessageKey)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
