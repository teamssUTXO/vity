import type { CSSProperties, ReactNode } from "react";
import { Bell, CalendarDays, Check, FileText, Plug, Search, StickyNote } from "lucide-react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

type Feature = { id: string; icon: ReactNode; ready: boolean };

const features: Feature[] = [
  { id: "notes", icon: <FileText />, ready: true },
  { id: "search", icon: <Search />, ready: true },
  { id: "calendar", icon: <CalendarDays />, ready: false },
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
    <div aria-hidden className="relative h-[224px] w-[230px] shrink-0 select-none">
      <div
        className="vity-float absolute top-1 left-0 w-[200px] rotate-[-5deg] rounded-xl border border-line bg-white p-3 shadow-[0_10px_30px_rgba(0,0,0,0.08)]"
        style={delay(0)}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px] font-semibold">{t("welcome.demoPage")}</span>
          <span className="rounded-full bg-info-bg px-2 py-px text-[10px] font-medium text-info">
            {t("pageStatus.idea")}
          </span>
        </div>
        <div className="mt-1.5 truncate text-[11px] text-muted">→ {t("welcome.demoStep")}</div>
        <div className="mt-2 flex gap-1">
          <span className="rounded bg-soft px-1.5 text-[10px] text-muted">#side-project</span>
        </div>
      </div>

      <div
        className="vity-float absolute top-[100px] left-8 w-[190px] rotate-[4deg] rounded-xl border border-line bg-white p-3 shadow-[0_10px_30px_rgba(0,0,0,0.08)]"
        style={delay(1200)}
      >
        <div className="text-[10px] font-medium text-faint uppercase">{t("welcome.demoToday")}</div>
        <div className="mt-1.5 flex items-center gap-2 text-[12px] text-faint line-through">
          <span className="grid size-3.5 place-items-center rounded-[4px] bg-ink text-white">
            <Check className="size-2.5" strokeWidth={3} />
          </span>
          {t("welcome.demoTask1")}
        </div>
        <div className="mt-1 flex items-center gap-2 text-[12px]">
          <span className="size-3.5 rounded-[4px] border border-line-strong" />
          {t("welcome.demoTask2")}
        </div>
      </div>

      <div
        className="vity-float absolute top-[180px] left-2 flex w-[170px] rotate-[-2deg] items-center gap-2 rounded-xl bg-ink px-3 py-2.5 text-white shadow-[0_10px_30px_rgba(0,0,0,0.18)]"
        style={delay(2400)}
      >
        <Bell className="size-3.5 shrink-0" />
        <span className="truncate text-[12px] font-medium">{t("welcome.demoAlert")}</span>
      </div>
    </div>
  );
}

/** Cover of the welcome page: what vity is, and what it will be. */
export function WelcomeHero() {
  const { t, rich } = useI18n();
  return (
    <div className="flex flex-col gap-3">
      <section
        className="vity-rise vity-dots relative flex items-center justify-between gap-6 overflow-hidden rounded-3xl border border-line bg-side px-8 py-9"
        aria-label="vity"
      >
        <div className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2 text-[13px] font-medium text-muted">
            <span className="grid size-5 place-items-center rounded-md bg-ink text-[11px] font-bold text-white">v</span>
            vity
          </span>
          <p className="mt-4 font-head text-[32px] leading-[1.08] font-semibold tracking-[-0.03em] whitespace-pre-line">
            {t("welcome.headline")}
          </p>
          <p className="mt-3 max-w-[340px] text-muted">{t("welcome.tagline")}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2 text-[13px] text-muted">
            {rich("welcome.keys", {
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

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={t("welcome.inside")}>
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
                {f.ready ? t("welcome.ready") : t("welcome.soon")}
              </span>
            </span>
            <span className="font-medium">{t(`welcome.f.${f.id}` as MessageKey)}</span>
            <span className="text-[13px] leading-snug text-muted">{t(`welcome.f.${f.id}.desc` as MessageKey)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
