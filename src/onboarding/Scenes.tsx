import { Bell, CalendarDays, Check, CornerDownRight, Hash, Inbox, Lightbulb, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { Keys } from "../components/ShortcutField";
import { Logo } from "../components/TitleBar";
import { useI18n } from "../i18n";
import { greeting } from "../lib/onboarding";
import { TINT } from "../lib/sessions";

/**
 * The pictures beside the guide's screens: small, still pieces of vity drawn with
 * its own parts, so what a step talks about is seen before it is used. Decorative
 * (the screen says it all in words).
 */

const CARD = "rounded-2xl border border-line bg-white shadow-[0_24px_64px_-12px_rgba(0,0,0,0.14)]";

/** Comes in after the picture, a beat later. */
const Late = ({ delay, className = "", children }: { delay: number; className?: string; children: ReactNode }) => (
  <div className={`vity-rise absolute ${className}`} style={{ animationDelay: `${delay}ms` }}>
    {children}
  </div>
);

function Block({ title, color, top, height, time }: { title: string; color: keyof typeof TINT; top: number; height: number; time: string }) {
  return (
    <div
      className="absolute right-3 left-11 flex flex-col rounded-lg border-l-[3px] px-2 py-1 text-[10.5px] leading-tight"
      style={{ top, height, background: TINT[color].bg, borderColor: TINT[color].ink }}
    >
      <span className="truncate font-medium">{title}</span>
      <span className="text-muted tabular-nums">{time}</span>
    </div>
  );
}

/** The app in small: places, a day of sessions, an idea caught and a call coming. */
export function WelcomeScene() {
  const { t } = useI18n();
  const nav: [ReactNode, string, boolean][] = [
    [<Sun />, t("nav.today"), true],
    [<CalendarDays />, t("nav.calendar"), false],
    [<Bell />, t("nav.alerts"), false],
  ];
  return (
    <div className="relative px-10 py-14">
      <div className={`w-[380px] overflow-hidden ${CARD}`}>
        <div className="flex h-7 items-center gap-1.5 border-b border-line px-3 text-[11px] font-semibold">
          <Logo size={11} />
          vity
        </div>
        <div className="flex h-[236px]">
          <div className="flex w-[118px] flex-col gap-0.5 border-r border-line bg-side p-2 text-[10.5px]">
            {nav.map(([icon, label, on]) => (
              <span key={label} className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 [&>svg]:size-3 ${on ? "bg-soft-2 text-ink" : "text-muted"}`}>
                {icon}
                <span className="truncate">{label}</span>
              </span>
            ))}
            <span className="mt-2 px-1.5 text-[9.5px] font-medium text-faint">{t("nav.spaces")}</span>
            <span className="flex items-center gap-1.5 px-1.5 py-1 text-muted [&>svg]:size-3">
              <Inbox />
              <span className="truncate">{t("nav.inbox")}</span>
            </span>
            <span className="flex items-center gap-1.5 px-1.5 py-1 text-muted [&>svg]:size-3">
              <Hash />
              <span className="truncate">{t("guide.sampleSpace")}</span>
            </span>
          </div>
          <div className="relative flex-1">
            {["9:00", "10:00", "11:00", "12:00"].map((h, i) => (
              <span key={h} className="absolute right-0 left-0 border-t border-line text-[9px] text-faint tabular-nums" style={{ top: 12 + i * 56 }}>
                <span className="ml-1.5">{h}</span>
              </span>
            ))}
            <Block title={t("guide.sampleSession")} color="indigo" top={16} height={80} time="9:00 – 10:30" />
            <Block title={t("guide.sampleSession2")} color="teal" top={128} height={52} time="11:00 – 12:00" />
          </div>
        </div>
      </div>
      <Late delay={300} className="top-4 right-0">
        <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] ${CARD}`}>
          <Lightbulb aria-hidden className="size-3.5 text-warn" />
          <span className="font-medium">{t("guide.sampleIdea")}</span>
        </div>
      </Late>
      <Late delay={520} className="bottom-2 left-0">
        <div className={`flex w-[230px] flex-col gap-2 p-3.5 ${CARD}`}>
          <span className="text-[10.5px] font-medium text-muted">{t("guide.sampleCall")}</span>
          <span className="font-head text-[15px] font-semibold">{t("guide.sampleSession")}</span>
          <span className="w-fit rounded-md bg-ink px-2.5 py-1 text-[11px] font-medium text-white">{t("call.start")}</span>
        </div>
      </Late>
    </div>
  );
}

/** Today, greeting the name being typed. */
export function NameScene({ first }: { first: string }) {
  const { t, intl } = useI18n();
  const date = new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  return (
    <div className={`flex w-[360px] flex-col gap-1 p-6 ${CARD}`}>
      <span className="text-[13px] text-muted">{first ? t(greeting(), { name: first }) : t("guide.nameScenePlaceholder")}</span>
      <span className="font-head text-[26px] font-semibold tracking-[-0.02em]">{t("today.title")}</span>
      <span className="text-[12px] text-faint first-letter:uppercase">{date}</span>
    </div>
  );
}

export type HotkeyPhase = "waiting" | "hidden" | "done";

/** The keys, and the window going away and back. */
export function HotkeyScene({ accelerator, phase }: { accelerator: string; phase: HotkeyPhase }) {
  return (
    <div className="flex flex-col items-center gap-8">
      <div className="scale-[1.6]">
        <Keys accelerator={accelerator} />
      </div>
      <div className={`relative h-[120px] w-[180px] transition-[opacity,transform] duration-300 ${phase === "hidden" ? "scale-95 opacity-30" : ""} ${CARD}`}>
        <div className="flex h-5 items-center gap-1 border-b border-line px-2">
          <Logo size={8} />
        </div>
        <div className="flex flex-col gap-1.5 p-3">
          <span className="h-1.5 w-3/4 rounded-full bg-soft-2" />
          <span className="h-1.5 w-1/2 rounded-full bg-soft-2" />
          <span className="h-1.5 w-2/3 rounded-full bg-soft-2" />
        </div>
        {phase === "done" && (
          <span className="animate-pop absolute -right-3 -bottom-3 grid size-8 place-items-center rounded-full bg-ok text-white">
            <Check className="size-4" strokeWidth={2.6} />
          </span>
        )}
      </div>
    </div>
  );
}

/** What each habit does, shown on or off as it is set. */
export function HabitsScene({ autostart, carryOver, bar }: { autostart: boolean; carryOver: boolean; bar: boolean }) {
  const { t } = useI18n();
  const off = "opacity-35 grayscale";
  return (
    <div className="flex w-[340px] flex-col gap-5">
      <div className={`flex h-8 w-fit items-center gap-3 self-center rounded-full border border-line bg-white pr-4 pl-3 shadow-[0_3px_10px_-4px_rgba(0,0,0,0.18)] transition-opacity ${bar ? "" : off}`}>
        <span className="size-1.5 rounded-full bg-[#22c55e]" />
        <span className="text-[11px] font-medium text-[#16a34a] tabular-nums">25:13</span>
        <span className="text-[12px] font-medium">{t("guide.sampleSession")}</span>
      </div>
      <div className={`flex flex-col gap-1 rounded-xl border border-line bg-white px-3.5 py-2.5 transition-opacity ${carryOver ? "" : off}`}>
        <span className="text-[13px] font-medium">{t("guide.sampleSession2")}</span>
        <span className="flex items-center gap-1 text-[11.5px] text-warn">
          <CornerDownRight aria-hidden className="size-3" />
          {t("guide.sampleCarried")}
        </span>
      </div>
      <div className={`flex items-center gap-2.5 rounded-xl border border-line bg-white px-3.5 py-2.5 text-[12.5px] transition-opacity ${autostart ? "" : off}`}>
        <Logo size={16} />
        <span className="text-muted">{t("guide.sampleAutostart")}</span>
      </div>
    </div>
  );
}

export function ReadyScene() {
  return (
    <div className="animate-pop grid size-[120px] place-items-center rounded-[32px] bg-white shadow-[0_24px_64px_-12px_rgba(0,0,0,0.18)]">
      <Logo size={64} />
    </div>
  );
}
