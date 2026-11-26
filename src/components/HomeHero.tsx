import type { CSSProperties, ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  FileText,
  Plug,
  Search,
  StickyNote,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { MODULES_OPEN, useStoredFlag } from "../lib/prefs";
import { IconButton } from "./ui";

type Feature = { id: string; icon: ReactNode; ready: boolean };

const features: Feature[] = [
  { id: "notes", icon: <FileText />, ready: true },
  { id: "search", icon: <Search />, ready: true },
  { id: "calendar", icon: <CalendarDays />, ready: true },
  { id: "alerts", icon: <Bell />, ready: false },
  { id: "sticky", icon: <StickyNote />, ready: false },
  { id: "ai", icon: <Plug />, ready: false },
];

const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

function Key({ children }: { children: ReactNode }) {
  return (
    <span className="vity-key inline-flex h-8 min-w-8 items-center justify-center rounded-lg border border-line-strong bg-white px-2.5 text-[13px] font-semibold">
      {children}
    </span>
  );
}

/** Three floating mini cards hinting at notes, day tasks and alerts. Decorative only. */
function Preview() {
  const { t } = useI18n();
  return (
    <div
      aria-hidden
      className="relative h-[224px] w-[230px] shrink-0 select-none"
    >
      <div
        className="vity-float absolute top-1 left-0 w-[200px] rotate-[-5deg] rounded-xl border border-line bg-white p-3 shadow-[0_10px_30px_rgba(0,0,0,0.08)]"
        style={delay(0)}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px] font-semibold">
            {t("home.demoPage")}
          </span>
          <span className="rounded-full bg-info-bg px-2 py-px text-[10px] font-medium text-info">
            {t("pageStatus.idea")}
          </span>
        </div>
        <div className="mt-1.5 truncate text-[11px] text-muted">
          → {t("home.demoStep")}
        </div>
        <div className="mt-2 flex gap-1">
          <span className="rounded bg-soft px-1.5 text-[10px] text-muted">
            #side-project
          </span>
        </div>
      </div>

      <div
        className="vity-float absolute top-[100px] left-8 w-[190px] rotate-[4deg] rounded-xl border border-line bg-white p-3 shadow-[0_10px_30px_rgba(0,0,0,0.08)]"
        style={delay(1200)}
      >
        <div className="text-[10px] font-medium text-faint uppercase">
          {t("home.demoToday")}
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-[12px] text-faint line-through">
          <span className="grid size-3.5 place-items-center rounded-[4px] bg-ink text-white">
            <Check className="size-2.5" strokeWidth={3} />
          </span>
          {t("home.demoTask1")}
        </div>
        <div className="mt-1 flex items-center gap-2 text-[12px]">
          <span className="size-3.5 rounded-[4px] border border-line-strong" />
          {t("home.demoTask2")}
        </div>
      </div>

      <div
        className="vity-float absolute top-[180px] left-2 flex w-[170px] rotate-[-2deg] items-center gap-2 rounded-xl bg-ink px-3 py-2.5 text-white shadow-[0_10px_30px_rgba(0,0,0,0.18)]"
        style={delay(2400)}
      >
        <Bell className="size-3.5 shrink-0" />
        <span className="truncate text-[12px] font-medium">
          {t("home.demoAlert")}
        </span>
      </div>
    </div>
  );
}

/** Top of Today: the date, what vity is about, and a glimpse of it. The user can hide it. */
export function HomeCover({
  date,
  onHide,
}: {
  date: string;
  onHide: () => void;
}) {
  const { t, rich } = useI18n();
  return (
    <section className="vity-rise relative isolate -mx-10 -mt-10 flex items-center justify-between gap-8 px-10 pt-14 pb-6">
      {/* Background effect: a dotted field that fades into the page, no box around it. */}
      <div aria-hidden className="vity-hero-bg" />
      <IconButton
        label={t("home.hideCover")}
        onClick={onHide}
        className="absolute top-4 right-4"
      >
        <X />
      </IconButton>
      <div className="flex min-w-0 flex-col">
        <span className="text-[13px] text-muted first-letter:uppercase">
          {date}
        </span>
        <h1 className="mt-3 font-head text-[44px] leading-[1.04] font-semibold tracking-[-0.03em] whitespace-pre-line">
          {t("home.headline")}
        </h1>
        <p className="mt-3 max-w-[360px] text-[15px] text-muted">
          {t("home.tagline")}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {rich("home.keys", {
            keys: (
              <span className="flex items-center gap-1.5">
                <Key>Alt</Key>
                <span className="text-faint">+</span>
                <Key>{t("key.space")}</Key>
              </span>
            ),
          })}
        </div>
      </div>
      <Preview />
    </section>
  );
}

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
