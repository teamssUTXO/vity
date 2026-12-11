import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Bell, CalendarDays, Check, Lightbulb, ShieldCheck } from "lucide-react";
import { DEFAULT_SHORTCUT, Keys } from "../components/ShortcutField";
import { Logo } from "../components/TitleBar";
import { Button, ImportantMark, Row, Switch } from "../components/ui";
import { LOCALES, useI18n } from "../i18n";
import type { HotkeyStatus } from "../lib/api";
import { alerts } from "../lib/alerts";
import { useBump, useData } from "../lib/data";
import { todayIso } from "../lib/dates";
import { onboarding, type Profile } from "../lib/onboarding";
import { useAutostart, useBarEnabled, useCarryOver } from "../lib/settings";
import { FLAGS } from "./Flags";
import type { Guide } from "./Guide";
import { Progress } from "./Guide";
import { HotkeyPicker } from "./HotkeyPicker";
import { HabitsScene, HotkeyScene, NameScene, PracticeScene, ReadyScene, RemindersScene, WelcomeScene, type HotkeyPhase } from "./Scenes";
import { STEPS, type CoachStep } from "./steps";

/** `go`: green, and once pressed it shows its check a beat before going on. */
type Action = { label: string; run: () => void; disabled?: boolean; tone?: "go" };

/** The beat a `go` action shows its check for. */
const GO_BEAT = 420;

/** Tab goes round the screen: the app it covers takes no focus. */
function keepFocus(e: React.KeyboardEvent<HTMLElement>) {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button, input, [href], [tabindex]:not([tabindex='-1'])")].filter(
    (el) => !el.hasAttribute("disabled") && el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden",
  );
  if (!all.length) return;
  const first = all[0];
  const last = all[all.length - 1];
  const at = document.activeElement;
  const out = !e.currentTarget.contains(at);
  if (e.shiftKey && (at === first || out)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (at === last || out)) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * One whole-window step: what it is about on the left, a live picture of it on
 * the right (wide windows only). Enter goes on, outside fields and buttons.
 * Its parts are named for the move from one step to the next (styles.css).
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
  corner,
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
  /** Beside "Skip the guide", top right. */
  corner?: ReactNode;
}) {
  const { t } = useI18n();
  const { index, step } = guide;
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [going, setGoing] = useState(false);
  const run = () => {
    if (primary.tone !== "go") return primary.run();
    if (going) return;
    setGoing(true);
    setTimeout(primary.run, GO_BEAT);
  };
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
        if (e.key === "Tab") return keepFocus(e);
        if (e.key !== "Enter" || e.defaultPrevented || primary.disabled) return;
        if ((e.target as HTMLElement).closest("button, [role=switch], [role=radio], a")) return;
        e.preventDefault();
        run();
      }}
      className="@container fixed inset-x-0 top-9 bottom-0 z-[45] flex bg-white [view-transition-name:guide-frame]"
    >
      <div className="flex min-w-0 flex-1 flex-col px-8 py-7 @[960px]:px-14">
        <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-8">
          <span className="flex h-8 items-center gap-2">
            <Logo size={20} />
            <span className="font-head text-[15px] font-semibold">vity</span>
          </span>
          {step && <Progress step={step} className="w-full max-w-[360px] justify-self-center pt-3.5" />}
          <span className="flex items-center gap-3">
            {corner}
            {/* Kept in place on the last step, so the bars stay where they were. */}
            <Button
              variant="ghost"
              data-guide-quit
              className={`-mr-3 whitespace-nowrap ${step?.id === "ready" ? "invisible" : ""}`}
              onClick={() => void guide.finish(true)}
            >
              {t("guide.quit")}
            </Button>
          </span>
        </header>

        <div className="flex min-h-0 flex-1 overflow-y-auto">
          <div ref={body} className="mx-auto my-auto flex w-full max-w-[520px] flex-col gap-5 py-6 [view-transition-name:guide-body]">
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
            note && <p className="max-w-[320px] text-[12.5px] leading-snug text-muted">{note}</p>
          )}
          <span className="flex-1" />
          {skip && (
            <Button variant="ghost" data-guide-skip onClick={skip.run}>
              {skip.label}
            </Button>
          )}
          {primary.tone === "go" ? (
            <Button variant="go" data-guide-next className={`h-10 px-5 text-[14px] ${going ? "vity-go" : ""}`} onClick={run}>
              {primary.label}
              {going ? (
                <span aria-hidden className="vity-done grid size-[18px] place-items-center rounded-full bg-white text-ok">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              ) : (
                <ArrowRight aria-hidden className="size-[15px]" />
              )}
            </Button>
          ) : (
            <Button variant="primary" data-guide-next disabled={primary.disabled} className="h-9 px-4" onClick={primary.run}>
              {primary.label}
              <ArrowRight aria-hidden className="size-[14px]" />
            </Button>
          )}
        </footer>
      </div>

      <aside aria-hidden className="relative isolate hidden w-[46%] max-w-[640px] shrink-0 items-center justify-center overflow-hidden border-l border-line bg-side @[960px]:flex">
        <div className="vity-alert-dots" />
        <div className="relative [view-transition-name:guide-scene]">{scene}</div>
      </aside>
    </div>
  );
}

const PILLARS = [
  { icon: Lightbulb, title: "guide.pillarCapture", text: "guide.pillarCaptureText" },
  { icon: CalendarDays, title: "guide.pillarPlan", text: "guide.pillarPlanText" },
  { icon: Bell, title: "guide.pillarAct", text: "guide.pillarActText" },
] as const;

/** The language, as flags in the corner: picked first, the welcome page is written in it. */
function Languages() {
  const { t, locale, setLocale } = useI18n();
  return (
    <span role="radiogroup" aria-label={t("settings.language")} className="flex items-center gap-1.5">
      {LOCALES.map(({ code, label }) => {
        const Flag = FLAGS[code];
        const on = code === locale;
        return (
          <button
            key={code}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            lang={code}
            data-guide-locale={code}
            onClick={() => void setLocale(code)}
            className={`size-[22px] overflow-hidden rounded-full ring-offset-2 transition-[opacity,box-shadow,filter] ${
              on ? "ring-[1.5px] ring-ink" : "opacity-60 hover:opacity-100"
            }`}
          >
            <Flag />
          </button>
        );
      })}
    </span>
  );
}

function Welcome({ guide, next }: { guide: Guide; next: () => void }) {
  const { t } = useI18n();
  return (
    <Frame
      guide={guide}
      title={t("guide.welcomeTitle")}
      lead={t("guide.welcomeLead")}
      scene={<WelcomeScene />}
      primary={{ label: t("guide.start"), run: next }}
      note={t("guide.welcomeNote")}
      corner={<Languages />}
    >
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
  "h-11 w-full rounded-xl border border-line bg-soft px-3.5 text-[15px] outline-none transition-colors placeholder:text-muted focus:border-ink focus:bg-white focus-visible:outline-none";

function Name({ guide, next }: { guide: Guide; next: () => void }) {
  const { t } = useI18n();
  const bump = useBump();
  const { data: saved } = useData(onboarding.profile, []);
  const [draft, setDraft] = useState<Profile>({ first_name: "", last_name: "" });
  const [error, setError] = useState<string | null>(null);
  // The saved name fills the fields, unless it comes after the user started typing.
  const typed = useRef(false);
  useEffect(() => {
    if (saved && !typed.current) setDraft(saved);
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
        {optional && <span className="font-normal text-muted"> · {t("guide.optional")}</span>}
      </span>
      <input
        value={draft[key]}
        maxLength={60}
        autoComplete={key === "first_name" ? "given-name" : "family-name"}
        data-guide-name={key}
        onChange={(e) => {
          typed.current = true;
          setDraft({ ...draft, [key]: e.target.value });
        }}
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
      <div data-guide-local className="flex gap-3.5 rounded-2xl border border-ok/25 bg-ok-bg/60 p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ok text-white">
          <ShieldCheck aria-hidden className="size-[18px]" strokeWidth={2} />
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-[14px] font-semibold">{t("guide.nameLocalTitle")}</span>
          <span className="text-[13px] leading-relaxed text-muted">{t("guide.nameLocalText")}</span>
        </span>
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
  const label = current?.label ?? DEFAULT_SHORTCUT;
  return (
    <Frame
      guide={guide}
      title={t("guide.hotkeyTitle")}
      lead={rich("settings.shortcutHint", { key: <kbd>{shortcut(label)}</kbd> })}
      scene={<HotkeyScene accelerator={label} done={phase === "done"} />}
      primary={{ label: t("guide.next"), run: next }}
      skip={phase === "done" ? undefined : { label: t("guide.tryLater"), run: next }}
    >
      <HotkeyPicker hotkey={current} phase={phase} onChange={setPicked} />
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

/**
 * Both kinds of reminders, tried for real: each button rings one now, a card in
 * the corner or the whole screen, to be answered like any other.
 */
function Reminders({ guide, next }: { guide: Guide; next: () => void }) {
  const { t } = useI18n();
  const [tried, setTried] = useState<"normal" | "important" | null>(null);
  const ring = async (important: boolean) => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    await alerts.create({
      message: t(important ? "guide.remindersImportantMessage" : "alerts.testMessage"),
      fire_at: `${todayIso()}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
      recurrence: null,
      page_id: null,
      important,
    });
    setTried(important ? "important" : "normal");
  };
  return (
    <Frame
      guide={guide}
      title={t("guide.remindersTitle")}
      lead={t("guide.remindersLead")}
      scene={<RemindersScene tried={tried} />}
      primary={{ label: t("guide.next"), run: next }}
    >
      <div className="flex flex-wrap gap-2">
        <Button data-guide-reminder="normal" onClick={() => void ring(false)}>
          <Bell aria-hidden className="size-3.5" />
          {t("guide.remindersTry")}
        </Button>
        <Button data-guide-reminder="important" onClick={() => void ring(true)}>
          <ImportantMark className="size-3.5" />
          {t("guide.remindersTryImportant")}
        </Button>
      </div>
    </Frame>
  );
}

/** What the guide shows next, in the app itself. */
const PRACTICE = STEPS.filter((s): s is CoachStep => s.kind === "coach" && s.chapter === "basics");

/** Between the settings and the app: all set, now to use it. */
function Practice({ guide, next, hotkey }: { guide: Guide; next: () => void; hotkey: HotkeyStatus | undefined }) {
  const { t } = useI18n();
  return (
    <Frame
      guide={guide}
      title={t("guide.practiceTitle")}
      lead={t("guide.practiceLead")}
      scene={<PracticeScene accelerator={hotkey?.label ?? DEFAULT_SHORTCUT} />}
      primary={{ label: t("guide.practiceGo"), run: next, tone: "go" }}
    >
      <ol className="flex flex-col">
        {PRACTICE.map((s, i) => (
          <li key={s.id} className="flex items-center gap-3.5 py-1.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line bg-white text-[12px] font-semibold tabular-nums">
              {i + 1}
            </span>
            <span className="text-[14px] font-medium">{t(s.title)}</span>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function Ready({ guide, hotkey }: { guide: Guide; hotkey: HotkeyStatus | undefined }) {
  const { t } = useI18n();
  const { data: profile } = useData(onboarding.profile, []);
  const name = profile?.first_name;
  const keys: [string, string][] = [
    [hotkey?.label ?? DEFAULT_SHORTCUT, t("guide.readyKeyShow")],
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
    case "reminders":
      return <Reminders guide={guide} next={next} />;
    case "practice":
      return <Practice guide={guide} next={next} hotkey={hotkey} />;
    case "ready":
      return <Ready guide={guide} hotkey={hotkey} />;
    default:
      return null;
  }
}
