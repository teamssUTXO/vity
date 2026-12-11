import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  Check,
  CloudOff,
  CornerDownRight,
  Hash,
  Inbox,
  Keyboard,
  Laptop,
  Lightbulb,
  Lock,
  SlidersHorizontal,
  Sun,
  UserRound,
  UserX,
} from "lucide-react";
import { Keys } from "../components/ShortcutField";
import { Logo } from "../components/TitleBar";
import { useI18n } from "../i18n";
import { useData } from "../lib/data";
import { todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { greeting, onboarding } from "../lib/onboarding";
import { useAutostart, useBarEnabled, useCarryOver } from "../lib/settings";
import { TINT, sessions } from "../lib/sessions";

/**
 * The pictures beside the guide's screens: small pieces of vity drawn with its
 * own parts, some playing what the step talks about, so it is seen before it is
 * used. Decorative (the screen says it all in words).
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
            <span className="mt-2 px-1.5 text-[9.5px] font-medium text-muted">{t("nav.spaces")}</span>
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
              <span key={h} className="absolute right-0 left-0 border-t border-line text-[9px] text-muted tabular-nums" style={{ top: 12 + i * 56 }}>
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

/** Today greeting the name being typed, and where that name (like the rest) lives. */
export function NameScene({ first }: { first: string }) {
  const { t, intl } = useI18n();
  const date = new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  return (
    <div className="relative px-12 py-16">
      <div className={`flex w-[340px] flex-col p-6 ${CARD}`}>
        <span className="flex h-5 items-center text-[13px] text-muted">
          {t(greeting(), { name: first || "…" })}
          <span className="vity-caret ml-px h-4 w-px bg-ink" />
        </span>
        <span className="font-head text-[26px] font-semibold tracking-[-0.02em]">{t("today.title")}</span>
        <span className="text-[12px] text-muted first-letter:uppercase">{date}</span>
        <div className="mt-5 flex flex-col gap-2">
          <Row color="indigo" title={t("guide.sampleSession")} time="9:00" />
          <Row color="teal" title={t("guide.sampleSession2")} time="18:30" />
        </div>
      </div>
      <Late delay={260} className="top-3 -right-2">
        <div className={`flex items-center gap-2.5 rounded-xl px-3 py-2 ${CARD}`}>
          <span className="grid size-7 place-items-center rounded-lg bg-ok-bg text-ok">
            <Laptop aria-hidden className="size-4" strokeWidth={1.8} />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[12px] font-medium">{t("guide.sceneLocal")}</span>
            <span className="flex items-center gap-1 text-[10.5px] text-ok">
              <Lock aria-hidden className="size-2.5" strokeWidth={2.4} />
              vity.db
            </span>
          </span>
        </div>
      </Late>
      <Late delay={480} className="bottom-4 -left-2 flex gap-2">
        {[
          [<CloudOff key="c" />, t("guide.sceneNoCloud")],
          [<UserX key="u" />, t("guide.sceneNoAccount")],
        ].map(([icon, label], i) => (
          <span key={i} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium text-muted [&>svg]:size-3.5 ${CARD}`}>
            {icon}
            {label}
          </span>
        ))}
      </Late>
    </div>
  );
}

function Row({ color, title, time }: { color: keyof typeof TINT; title: string; time: string }) {
  return (
    <span className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px]" style={{ background: TINT[color].bg }}>
      <span className="h-4 w-[3px] rounded-full" style={{ background: TINT[color].ink }} />
      <span className="flex-1 truncate font-medium">{title}</span>
      <span className="text-muted tabular-nums">{time}</span>
    </span>
  );
}

export type HotkeyPhase = "waiting" | "hidden" | "done";

/**
 * The habit, played over and over: another app in front, the keys, vity comes
 * and goes, the idea lands in it. Once tried for real, it says so.
 */
export function HotkeyScene({ accelerator, done }: { accelerator: string; done: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center gap-7">
      <div className="relative h-[250px] w-[380px]">
        {/* The other app, under everything. */}
        <div className={`absolute inset-0 flex flex-col overflow-hidden ${CARD}`}>
          <div className="flex h-7 items-center gap-1.5 border-b border-line px-3">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2 rounded-full bg-line-strong" />
            ))}
            <span className="ml-3 h-3.5 flex-1 rounded-full bg-soft" />
          </div>
          <div className="flex flex-col gap-2 p-5">
            <span className="text-[11px] font-medium text-muted">{t("guide.sampleOtherApp")}</span>
            <span className="h-2 w-4/5 rounded-full bg-soft-2" />
            <span className="h-2 w-3/5 rounded-full bg-soft-2" />
            <span className="h-2 w-2/3 rounded-full bg-soft-2" />
          </div>
        </div>
        <span className={`vity-hk-idea absolute top-[78px] left-[52px] flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${CARD}`}>
          <Lightbulb aria-hidden className="size-3.5 text-warn" />
          {t("guide.sampleIdea")}
        </span>
        {/* vity, coming and going. */}
        <div className={`vity-hk-window absolute right-6 bottom-6 w-[210px] overflow-hidden ${CARD}`}>
          <div className="flex h-6 items-center gap-1.5 border-b border-line px-2.5 text-[10px] font-semibold">
            <Logo size={9} />
            vity
          </div>
          <div className="flex flex-col gap-1.5 p-3">
            <span className="h-1.5 w-3/4 rounded-full bg-soft-2" />
            <span className="h-1.5 w-1/2 rounded-full bg-soft-2" />
            <span className="vity-hk-line flex h-4 items-center gap-1 text-[10px] font-medium">
              <Lightbulb aria-hidden className="size-3 shrink-0 text-warn" />
              <span className="truncate">{t("guide.sampleIdea")}</span>
            </span>
          </div>
        </div>
        {done && (
          <span className="animate-pop absolute -right-3 -bottom-3 grid size-9 place-items-center rounded-full bg-ok text-white shadow-[0_8px_20px_-6px_rgba(0,0,0,0.3)]">
            <Check className="size-4" strokeWidth={2.6} />
          </span>
        )}
      </div>
      <div className="vity-hk-keys scale-[1.35]">
        <Keys accelerator={accelerator} />
      </div>
    </div>
  );
}

/**
 * What each habit does, played as it is set: the bar counting the time worked,
 * yesterday's session moving to today, vity coming up with Windows. Off, each
 * stands still and grey; flipped, it says so with a small pop.
 */
export function HabitsScene({ autostart, carryOver, bar }: { autostart: boolean; carryOver: boolean; bar: boolean }) {
  const { t } = useI18n();
  const off = "opacity-40 grayscale";
  const elapsed = useTicking(25 * 60 + 13, bar);
  return (
    <div className={`relative flex h-[300px] w-[400px] flex-col overflow-hidden ${CARD}`}>
      {/* The bar, at the top of the screen. */}
      <div className="flex h-12 items-start justify-center">
        <div
          key={`bar-${bar}`}
          className={`animate-pop mt-2.5 flex h-7 items-center gap-2.5 rounded-full border border-line bg-white pr-3.5 pl-2.5 shadow-[0_3px_10px_-4px_rgba(0,0,0,0.18)] ${bar ? "" : off}`}
        >
          <span className={`size-1.5 rounded-full bg-[#22c55e] ${bar ? "animate-pulse" : ""}`} />
          <span className="text-[11px] font-medium text-[#16a34a] tabular-nums">{clock(elapsed)}</span>
          <span className="text-[11.5px] font-medium">{t("guide.sampleSession")}</span>
        </div>
      </div>

      {/* Yesterday, today: what was not done comes along. */}
      <div key={`carry-${carryOver}`} className="animate-pop relative grid flex-1 grid-cols-2 gap-3 px-5">
        <Day label={t("guide.sceneYesterday")}>
          <span className="flex items-center gap-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-[11.5px] text-muted line-through">
            <Check aria-hidden className="size-3" strokeWidth={2.4} />
            {t("guide.sampleDone")}
          </span>
        </Day>
        <Day label={t("today.title")}>
          <span className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium" style={{ background: TINT.indigo.bg }}>
            <span className="h-3 w-[3px] rounded-full" style={{ background: TINT.indigo.ink }} />
            {t("guide.sampleSession")}
          </span>
        </Day>
        <div
          className={`absolute top-[72px] left-[30px] flex w-[154px] flex-col gap-0.5 rounded-lg border border-line bg-white px-2.5 py-1.5 shadow-[0_6px_16px_-8px_rgba(0,0,0,0.2)] ${
            carryOver ? "vity-carry" : off
          }`}
        >
          <span className="text-[11.5px] font-medium">{t("guide.sampleSession2")}</span>
          <span className="vity-carry-mark flex items-center gap-1 text-[10px] text-warn">
            <CornerDownRight aria-hidden className="size-2.5" />
            {t("guide.sampleCarried")}
          </span>
        </div>
      </div>

      {/* The taskbar, where vity shows up as Windows starts. */}
      <div className="mt-4 flex h-11 items-center justify-center gap-2 border-t border-line bg-side">
        <span className="grid size-7 place-items-center rounded-md text-[#0078d4]">
          <WindowsMark />
        </span>
        <span className="size-5 rounded-md bg-line" />
        <span className="size-5 rounded-md bg-line" />
        <span key={`auto-${autostart}`} className={`grid size-7 place-items-center rounded-md ${autostart ? "vity-boot bg-white shadow-sm" : "border border-dashed border-line-strong"}`}>
          {autostart && <Logo size={15} />}
        </span>
      </div>
    </div>
  );
}

/** A reminder in the corner, and an important one over the whole screen; the one just tried stands out. */
export function RemindersScene({ tried }: { tried: "normal" | "important" | null }) {
  const { t } = useI18n();
  const screen = (on: boolean) => `relative flex h-[132px] flex-col overflow-hidden ${CARD} ${on ? "ring-2 ring-ink/80" : ""}`;
  return (
    <div className="flex w-[400px] flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium text-muted">{t("guide.sceneCorner")}</span>
        <div key={`normal-${tried === "normal"}`} className={screen(tried === "normal")}>
          <div className="flex-1 bg-side/60" />
          <div className="animate-pop absolute right-3 bottom-3 flex w-[176px] flex-col gap-0.5 rounded-xl border border-line bg-white px-3 py-2 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.25)]">
            <span className="flex items-center gap-1.5 text-[10px] text-muted">
              <Bell aria-hidden className="size-3" />
              {t("call.reminder")}
            </span>
            <span className="text-[12px] font-medium">{t("alerts.testMessage")}</span>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium text-muted">{t("guide.sceneFull")}</span>
        <div key={`important-${tried === "important"}`} className={screen(tried === "important")}>
          {/* White, like the screen it shows: the whole screen is the reminder. */}
          <div className="animate-pop flex flex-1 flex-col items-center justify-center gap-1 bg-white">
            <span className="text-[10px] text-muted">{t("call.importantReminder")}</span>
            <span className="font-head text-[17px] font-semibold tracking-[-0.02em]">{t("guide.remindersImportantMessage")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Day({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-side p-2.5">
      <span className="h-4 text-[10.5px] font-medium text-muted">{label}</span>
      {children}
    </div>
  );
}

/** Seconds counted from `from`, one by one while `on`. */
function useTicking(from: number, on: boolean) {
  const [s, setS] = useState(from);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setS((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return s;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const WindowsMark = () => (
  <svg viewBox="0 0 16 16" className="size-3.5" fill="currentColor" aria-hidden>
    <path d="M0 0h7.5v7.5H0zM8.5 0H16v7.5H8.5zM0 8.5h7.5V16H0zM8.5 8.5H16V16H8.5z" />
  </svg>
);

/**
 * All that was set, ticked one after the other, then the whole of it: the
 * guide's screens are done, the app comes next.
 */
export function PracticeScene({ accelerator }: { accelerator: string }) {
  const { t } = useI18n();
  const { data: profile } = useData(onboarding.profile, []);
  const habits = [useAutostart()[0], useCarryOver()[0], useBarEnabled()[0]].filter(Boolean).length;
  const rows: [ReactNode, string, ReactNode][] = [
    [<UserRound />, t("guide.firstName"), profile?.first_name || "—"],
    [<Keyboard />, t("guide.sceneShortcut"), <Keys accelerator={accelerator} />],
    [<SlidersHorizontal />, t("guide.sceneHabits"), t("guide.sceneHabitsOn", { n: habits })],
  ];
  return (
    <div className="relative px-10 py-14">
      <div className={`flex w-[340px] flex-col ${CARD}`}>
        <div className="flex items-center gap-2 border-b border-line px-5 py-3.5 text-[13px] font-semibold">
          <Logo size={14} />
          {t("guide.sceneSetUp")}
        </div>
        <ul className="flex flex-col px-5 py-2">
          {rows.map(([icon, label, value], i) => (
            <li key={label} className="flex items-center gap-3 border-b border-line/60 py-3 last:border-0">
              <span className="text-muted [&>svg]:size-4">{icon}</span>
              <span className="flex flex-1 flex-col leading-tight">
                <span className="text-[11px] text-muted">{label}</span>
                <span className="text-[13px] font-medium">{value}</span>
              </span>
              <span
                className="vity-done grid size-5 place-items-center rounded-full bg-ok text-white"
                style={{ "--d": `${300 + i * 280}ms` } as CSSProperties}
              >
                <Check className="size-3" strokeWidth={3} />
              </span>
            </li>
          ))}
        </ul>
      </div>
      <span
        className="vity-done vity-burst absolute right-4 bottom-6 grid size-12 place-items-center rounded-full bg-ok text-white shadow-[0_10px_24px_-8px_rgba(21,128,61,0.6)]"
        style={{ "--d": "1200ms" } as CSSProperties}
      >
        <Check className="size-6" strokeWidth={3} />
      </span>
    </div>
  );
}

/**
 * What the user made on the way, around vity: their space, their session of
 * the day, their last note (examples where there is none), floating in.
 */
export function ReadyScene() {
  const { t } = useI18n();
  const today = todayIso();
  const { data: spaces } = useData(notes.spaces, []);
  const { data: day } = useData(() => sessions.list(today, today), [today]);
  const { data: pages } = useData(() => notes.pages("all"), []);
  const space = spaces?.at(-1);
  const session = day?.at(-1);
  const note = pages?.[0];
  const tint = TINT[session?.color ?? session?.space_color ?? space?.color ?? "indigo"];
  return (
    <div className="relative h-[340px] w-[420px]">
      <div className="absolute inset-0 grid place-items-center">
        <span className="vity-halo absolute size-[112px] rounded-[32px] border-2 border-ink/15" />
        <span className="vity-halo absolute size-[112px] rounded-[32px] border-2 border-ink/15" style={{ animationDelay: "1.4s" }} />
        <span className="animate-pop relative grid size-[112px] place-items-center rounded-[32px] bg-white shadow-[0_24px_64px_-12px_rgba(0,0,0,0.18)]">
          <Logo size={58} />
        </span>
      </div>
      <Float delay={200} className="top-8 left-0">
        <span className={`flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-medium ${CARD}`}>
          <Hash aria-hidden className="size-3.5" style={{ color: TINT[space?.color ?? "indigo"].ink }} />
          {space?.name ?? t("guide.sampleSpace")}
        </span>
      </Float>
      <Float delay={420} className="top-[150px] right-0">
        <span className={`flex w-[148px] flex-col gap-0.5 rounded-xl border-l-[3px] px-3 py-2 ${CARD}`} style={{ borderLeftColor: tint.ink }}>
          <span className="truncate text-[12.5px] font-medium">{session?.title || t("guide.sampleSession")}</span>
          <span className="text-[11px] text-muted tabular-nums">{session ? (session.start ?? t("guide.sceneNoTime")) : "9:00"}</span>
        </span>
      </Float>
      <Float delay={640} className="bottom-4 left-6">
        <span className={`flex w-[190px] items-start gap-2 rounded-xl px-3 py-2.5 ${CARD}`}>
          <Lightbulb aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-[12.5px] font-medium">{note?.title || t("guide.sampleIdea")}</span>
            <span className="h-1.5 w-4/5 rounded-full bg-soft-2" />
          </span>
        </span>
      </Float>
    </div>
  );
}

/** Rises in after `delay`, then floats gently. */
const Float = ({ delay, className, children }: { delay: number; className: string; children: ReactNode }) => (
  <div className={`vity-rise absolute ${className}`} style={{ animationDelay: `${delay}ms` }}>
    <div className="vity-float" style={{ animationDelay: `${delay * 3}ms` }}>
      {children}
    </div>
  </div>
);
