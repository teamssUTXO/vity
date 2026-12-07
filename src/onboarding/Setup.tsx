import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Bell, CalendarDays, Check, Lightbulb, TriangleAlert } from "lucide-react";
import { Keys, ShortcutField } from "../components/ShortcutField";
import { Logo } from "../components/TitleBar";
import { Button, Row, Section, Segmented, Switch } from "../components/ui";
import { LOCALES, useI18n } from "../i18n";
import type { HotkeyStatus } from "../lib/api";
import { useBump, useData } from "../lib/data";
import { onboarding, type Profile } from "../lib/onboarding";
import { useAutostart, useBarEnabled, useCarryOver } from "../lib/settings";
import type { Guide } from "./Guide";
import { Progress } from "./Guide";
import { HabitsScene, HotkeyScene, NameScene, ReadyScene, WelcomeScene, type HotkeyPhase } from "./Scenes";

type Action = { label: string; run: () => void; disabled?: boolean };

/**
 * One whole-window step: what it is about on the left, a live picture of it on
 * the right (wide windows only). Enter goes on, outside fields and buttons.
 */
function Frame({
  guide,
  title,
  lead,
  children,
  scene,
  primary,
  skip,
  focus = "title",
  note,
}: {
  guide: Guide;
  title: string;
  lead: ReactNode;
  children?: ReactNode;
  scene: ReactNode;
  primary: Action;
  /** Goes on without doing this step. */
  skip?: Action;
  /** What takes the focus when the step shows: its title, or its first field. */
  focus?: "title" | "field";
  /** A word in the footer, where Back is on the other steps. */
  note?: string;
}) {
  const { t } = useI18n();
  const { index, step } = guide;
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus === "field") body.current?.querySelector<HTMLElement>("input")?.focus();
    else heading.current?.focus();
  }, [focus, step]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-title"
      data-guide={step?.id}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.defaultPrevented || primary.disabled) return;
        if ((e.target as HTMLElement).closest("button, [role=switch], [role=radio], a")) return;
        e.preventDefault();
        primary.run();
      }}
      className="@container fixed inset-x-0 top-9 bottom-0 z-[45] flex bg-white"
    >
      <div className="flex min-w-0 flex-1 flex-col px-8 py-7 @[960px]:px-14">
        <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-8">
          <span className="flex h-8 items-center gap-2">
            <Logo size={20} />
            <span className="font-head text-[15px] font-semibold">vity</span>
          </span>
          <Progress index={index} className="w-full max-w-[440px] justify-self-center pt-3.5" />
          {/* Kept in place on the last step, so the bars stay where they were. */}
          <Button
            variant="ghost"
            data-guide-quit
            className={`-mr-3 whitespace-nowrap ${step?.id === "ready" ? "invisible" : ""}`}
            onClick={() => void guide.finish(true)}
          >
            {t("guide.quit")}
          </Button>
        </header>

        <div className="flex min-h-0 flex-1 overflow-y-auto">
          <div ref={body} key={step?.id} className="vity-rise mx-auto my-auto flex w-full max-w-[520px] flex-col gap-5 py-6">
            <div className="flex flex-col gap-2.5">
              <h1
                id="guide-title"
                ref={heading}
                tabIndex={-1}
                className="font-head text-[28px] leading-[1.15] font-semibold tracking-[-0.025em] focus-visible:outline-none @[960px]:text-[32px]"
              >
                {title}
              </h1>
              <div className="text-[14.5px] leading-relaxed text-muted">{lead}</div>
            </div>
            {children}
          </div>
        </div>

        <footer className="flex items-center gap-2 border-t border-line pt-5">
          {index > 0 ? (
            <Button variant="ghost" data-guide-back className="-ml-3" onClick={() => guide.goTo(index - 1)}>
              <ArrowLeft aria-hidden className="size-[14px]" />
              {t("guide.back")}
            </Button>
          ) : (
            note && <p className="max-w-[320px] text-[12.5px] leading-snug text-faint">{note}</p>
          )}
          <span className="flex-1" />
          {skip && (
            <Button variant="ghost" data-guide-skip onClick={skip.run}>
              {skip.label}
            </Button>
          )}
          <Button variant="primary" data-guide-next disabled={primary.disabled} className="h-9 px-4" onClick={primary.run}>
            {primary.label}
            <ArrowRight aria-hidden className="size-[14px]" />
          </Button>
        </footer>
      </div>

      <aside aria-hidden className="relative isolate hidden w-[46%] max-w-[640px] shrink-0 items-center justify-center overflow-hidden border-l border-line bg-side @[960px]:flex">
        <div className="vity-alert-dots" />
        <div key={step?.id} className="vity-rise relative [animation-delay:120ms]">
          {scene}
        </div>
      </aside>
    </div>
  );
}

const PILLARS = [
  { icon: Lightbulb, title: "guide.pillarCapture", text: "guide.pillarCaptureText" },
  { icon: CalendarDays, title: "guide.pillarPlan", text: "guide.pillarPlanText" },
  { icon: Bell, title: "guide.pillarAct", text: "guide.pillarActText" },
] as const;

function Welcome({ guide, next }: { guide: Guide; next: () => void }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <Frame
      guide={guide}
      title={t("guide.welcomeTitle")}
      lead={t("guide.welcomeLead")}
      scene={<WelcomeScene />}
      primary={{ label: t("guide.start"), run: next }}
      note={t("guide.welcomeNote")}
    >
      <Segmented
        label={t("settings.language")}
        value={locale}
        size="sm"
        className="w-fit"
        options={LOCALES.map((l) => ({ value: l.code, label: <span lang={l.code}>{l.label}</span>, "data-guide-locale": l.code }))}
        // The welcome page is written in the one picked here, at the end.
        onChange={(l) => void setLocale(l)}
      />
      <ul className="flex flex-col gap-3.5">
        {PILLARS.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-line bg-white">
              <Icon aria-hidden className="size-4" strokeWidth={1.8} />
            </span>
            <span className="flex flex-col">
              <span className="font-medium">{t(title)}</span>
              <span className="text-[13px] text-muted">{t(text)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const FIELD =
  "h-11 w-full rounded-xl border border-line bg-soft px-3.5 text-[15px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-white focus-visible:outline-none";

function Name({ guide, next }: { guide: Guide; next: () => void }) {
  const { t } = useI18n();
  const bump = useBump();
  const { data: saved } = useData(onboarding.profile, []);
  const [draft, setDraft] = useState<Profile>({ first_name: "", last_name: "" });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved]);
  const save = async () => {
    try {
      await onboarding.setProfile(draft);
      bump();
      next();
    } catch (e) {
      setError(String(e));
    }
  };
  const field = (key: keyof Profile, label: string, optional = false) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium">
        {label}
        {optional && <span className="font-normal text-faint"> · {t("guide.optional")}</span>}
      </span>
      <input
        value={draft[key]}
        maxLength={60}
        autoComplete={key === "first_name" ? "given-name" : "family-name"}
        data-guide-name={key}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        className={FIELD}
      />
    </label>
  );
  return (
    <Frame
      guide={guide}
      title={t("guide.nameTitle")}
      lead={t("guide.nameLead")}
      scene={<NameScene first={draft.first_name.trim()} />}
      primary={{ label: t("guide.next"), run: () => void save() }}
      skip={{ label: t("guide.skipStep"), run: next }}
      focus="field"
    >
      <div className="grid grid-cols-1 gap-3 @[560px]:grid-cols-2">
        {field("first_name", t("guide.firstName"))}
        {field("last_name", t("guide.lastName"), true)}
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-warn">
          {error}
        </p>
      )}
    </Frame>
  );
}

/**
 * The shortcut, tried for real: it hides vity (the page stops being seen), and
 * brings it back (seen again). Either way round counts.
 */
function useHotkeyTried() {
  const [phase, setPhase] = useState<HotkeyPhase>("waiting");
  useEffect(() => {
    const seen = () => setPhase((p) => (document.visibilityState === "hidden" ? (p === "done" ? p : "hidden") : p === "hidden" ? "done" : p));
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);
  return phase;
}

function Hotkey({ guide, next, hotkey }: { guide: Guide; next: () => void; hotkey: HotkeyStatus | undefined }) {
  const { t, rich, shortcut } = useI18n();
  const phase = useHotkeyTried();
  const [picked, setPicked] = useState<HotkeyStatus | null>(null);
  const current = picked ?? hotkey;
  const label = current?.label ?? "Alt+Space";
  const free = current?.registered !== false;
  return (
    <Frame
      guide={guide}
      title={t("guide.hotkeyTitle")}
      lead={rich("guide.hotkeyLead", { key: <kbd>{shortcut(label)}</kbd> })}
      scene={<HotkeyScene accelerator={label} phase={phase} />}
      primary={{ label: t("guide.next"), run: next }}
      skip={phase === "done" ? undefined : { label: t("guide.tryLater"), run: next }}
    >
      <p
        aria-live="polite"
        data-guide-hotkey={phase}
        className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-[13.5px] ${
          phase === "done" ? "bg-ok-bg text-ok" : free ? "bg-soft text-ink" : "bg-warn-bg text-warn"
        }`}
      >
        {phase === "done" ? (
          <Check aria-hidden className="size-4 shrink-0" strokeWidth={2.4} />
        ) : free ? (
          <span aria-hidden className="relative flex size-2 shrink-0">
            <span className="absolute inset-0 animate-ping rounded-full bg-ink/40" />
            <span className="relative size-2 rounded-full bg-ink" />
          </span>
        ) : (
          <TriangleAlert aria-hidden className="size-4 shrink-0" />
        )}
        {phase === "done"
          ? t("guide.hotkeyDone")
          : !free
            ? t("settings.shortcutConflict")
            : rich("guide.hotkeyTry", { key: <kbd>{shortcut(label)}</kbd> })}
      </p>
      <Section title={t("guide.hotkeyChange")}>
        <Row label={t("settings.shortcut")} hint={t("settings.shortcutHint")} control={({ labelId }) => <ShortcutField hotkey={current} labelId={labelId} onChange={setPicked} />} />
      </Section>
    </Frame>
  );
}

function Habits({ guide, next }: { guide: Guide; next: () => void }) {
  const { t } = useI18n();
  const [autostart, setAutostart] = useAutostart();
  const [carryOver, setCarryOver] = useCarryOver();
  const [bar, setBar] = useBarEnabled();
  const toggle = (label: string, hint: string, value: boolean | null, set: (v: boolean) => void) => (
    <Row
      label={label}
      hint={hint}
      control={({ labelId, hintId }) => (
        <Switch checked={!!value} disabled={value === null} onChange={set} aria-labelledby={labelId} aria-describedby={hintId} />
      )}
    />
  );
  return (
    <Frame
      guide={guide}
      title={t("guide.habitsTitle")}
      lead={t("guide.habitsLead")}
      scene={<HabitsScene autostart={!!autostart} carryOver={!!carryOver} bar={!!bar} />}
      primary={{ label: t("guide.next"), run: next }}
    >
      <div className="divide-y divide-line rounded-2xl border border-line">
        {toggle(t("settings.autostart"), t("settings.autostartHint"), autostart, setAutostart)}
        {toggle(t("guide.carryOver"), t("guide.carryOverHint"), carryOver, setCarryOver)}
        {toggle(t("guide.bar"), t("guide.barHint"), bar, setBar)}
      </div>
    </Frame>
  );
}

function Ready({ guide, hotkey }: { guide: Guide; hotkey: HotkeyStatus | undefined }) {
  const { t } = useI18n();
  const { data: profile } = useData(onboarding.profile, []);
  const name = profile?.first_name;
  const keys: [string, string][] = [
    [hotkey?.label ?? "Alt+Space", t("guide.readyKeyShow")],
    ["Ctrl+N", t("list.newPage")],
    ["Ctrl+K", t("shortcuts.search")],
    ["?", t("shortcuts.help")],
  ];
  return (
    <Frame
      guide={guide}
      title={name ? t("guide.readyTitleName", { name }) : t("guide.readyTitle")}
      lead={t("guide.readyLead")}
      scene={<ReadyScene />}
      primary={{ label: t("guide.finish"), run: () => void guide.finish(false) }}
    >
      <dl className="divide-y divide-line rounded-2xl border border-line">
        {keys.map(([acc, what]) => (
          <div key={acc} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <dt className="text-[13.5px]">{what}</dt>
            <dd>
              <Keys accelerator={acc} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] text-muted">{t("guide.readyNote")}</p>
    </Frame>
  );
}

/** The whole-window steps of the guide. */
export function Setup({ guide, hotkey }: { guide: Guide; hotkey: HotkeyStatus | undefined }) {
  const next = () => guide.goTo(guide.index + 1);
  switch (guide.step?.id) {
    case "welcome":
      return <Welcome guide={guide} next={next} />;
    case "name":
      return <Name guide={guide} next={next} />;
    case "hotkey":
      return <Hotkey guide={guide} next={next} hotkey={hotkey} />;
    case "habits":
      return <Habits guide={guide} next={next} />;
    case "ready":
      return <Ready guide={guide} hotkey={hotkey} />;
    default:
      return null;
  }
}
