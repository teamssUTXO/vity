import type { CSSProperties, ReactNode } from "react";
import { Bell, CalendarDays, FileText, Plug, Search, StickyNote } from "lucide-react";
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

/** Top of Today: the date and what vity is about. */
export function HomeCover({ date }: { date: string }) {
  const { t, rich } = useI18n();
  return (
    <section className="vity-rise vity-dots relative overflow-hidden rounded-3xl border border-line bg-side px-8 py-8">
      <div className="flex min-w-0 flex-col">
        <span className="text-[13px] text-muted first-letter:uppercase">{date}</span>
        <h1 className="mt-3 font-head text-[32px] leading-[1.08] font-semibold tracking-[-0.03em] whitespace-pre-line">
          {t("home.headline")}
        </h1>
        <p className="mt-3 max-w-[340px] text-muted">{t("home.tagline")}</p>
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
    </section>
  );
}

/** Each module of vity, marked ready or coming in a later step. */
export function ModuleTiles() {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-[13px] font-medium text-muted">{t("home.inside")}</h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
            <span className="font-medium">{t(`home.f.${f.id}` as MessageKey)}</span>
            <span className="text-[13px] leading-snug text-muted">{t(`home.f.${f.id}.desc` as MessageKey)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
