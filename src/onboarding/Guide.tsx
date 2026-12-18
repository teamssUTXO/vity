import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { useI18n } from "../i18n";
import type { HotkeyStatus } from "../lib/api";
import { bar } from "../lib/bar";
import { useBump } from "../lib/data";
import { transition } from "../lib/motion";
import { notes, type Page } from "../lib/notes";
import { onboarding } from "../lib/onboarding";
import { sessions } from "../lib/sessions";
import { useRoute } from "../lib/route";
import { toast } from "../lib/toast";
import { Logo } from "../components/TitleBar";
import { Coach } from "./Coach";
import { Setup } from "./Setup";
import { SCREENS, STEPS, indexOf, isShown, landing, type Machine, type Step } from "./steps";

export type Guide = {
  /** The step shown, or null when the guide is not running. */
  step: Step | null;
  index: number;
  goTo: (index: number) => void;
  /** Ends it, on the welcome page; `skipped` when left before its end. */
  finish: (skipped: boolean) => Promise<void>;
  /** From its first step (the settings). */
  restart: () => void;
  /** The session started for the guide's sake: stopped when the guide ends. */
  started: (id: number) => void;
  /** Whether a step is part of the guide on this machine. */
  shown: (step: Step) => boolean;
  /** The welcome page's title, shown big as the guide ends, before it lands on the page. */
  outro: string | null;
};

const warn = (e: unknown) => console.warn("[vity] guide", e);

/** Time for the app to render where a step takes it, before its new look is taken. */
const SETTLE = 40;
/** How long the welcome stays big before it goes to its page. */
const OUTRO_HOLD = 1100;

/** The session started in the guide, kept over a reload or a restart until it ends. */
const STARTED = "vity.guide.session";
const remember = (id: number | null) => {
  try {
    if (id === null) localStorage.removeItem(STARTED);
    else localStorage.setItem(STARTED, String(id));
  } catch {
    // Storage unavailable: that session runs on, as any other.
  }
};
const recalled = () => {
  try {
    return Number(localStorage.getItem(STARTED)) || null;
  } catch {
    return null;
  }
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Until the page's title is there to land on (or a while has passed). */
async function pageTitle() {
  for (let i = 0; i < 30 && !document.querySelector("[data-page-title]"); i++) await sleep(50);
}

/**
 * The guide's state: shown on the first launch, then where it was left until it
 * ends; each step reached is saved at once. Moving between steps is animated.
 */
export function useGuide(): Guide {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const [index, setIndex] = useState<number | null>(null);
  const [outro, setOutro] = useState<string | null>(null);
  // Read again at each step: Settings stay in reach while the guide runs.
  const [setup, setSetup] = useState<Machine>({ bar: true });
  useEffect(() => {
    if (index === null || !isTauri()) return;
    bar
      .enabled()
      .then((on) => setSetup((s) => (s.bar === on ? s : { bar: on })))
      .catch(warn);
  }, [index]);

  useEffect(() => {
    if (!isTauri()) return;
    onboarding
      .step()
      .then((s) => s !== null && setIndex(indexOf(s)))
      .catch(warn);
  }, []);

  const goTo = useCallback(
    (i: number) => {
      const at = landing(index ?? 0, i, setup);
      transition(at < (index ?? 0) ? "guide-prev" : "guide-next", () => flushSync(() => setIndex(at)), SETTLE);
      onboarding.setStep(STEPS[at].id).catch(warn);
    },
    [index, setup],
  );

  // On a step left out (saved before the bar was turned off, say): on to the next.
  useEffect(() => {
    if (index !== null && !isShown(STEPS[index], setup)) goTo(index + 1);
  }, [index, setup, goTo]);

  const finish = useCallback(
    async (skipped: boolean) => {
      // The session it started was a try: it stops, its time still counted (unless already ended).
      const tried = recalled();
      remember(null);
      if (tried !== null) await sessions.finish(tried, false).catch(() => {});
      // Every end opens the welcome page (left again if it was deleted).
      let page: Page | null = null;
      try {
        page = await notes.page(await onboarding.finish());
        bump();
      } catch (e) {
        warn(e);
      }
      if (page) {
        // Its title big over all, the page opening behind; then the title goes to its place.
        const { title, id, space_id } = page;
        transition(
          "guide-outro",
          () =>
            flushSync(() => {
              setIndex(null);
              setOutro(title);
              go({ view: "page", id, place: space_id ?? "inbox" });
            }),
          SETTLE,
        );
        await sleep(OUTRO_HOLD);
        await pageTitle();
        transition("guide-welcome", () => flushSync(() => setOutro(null)), SETTLE);
      } else {
        transition(
          "guide-next",
          () =>
            flushSync(() => {
              setIndex(null);
              go({ view: "today" });
            }),
          SETTLE,
        );
      }
      if (skipped) toast(t("guide.skippedToast"));
    },
    [go, bump, t],
  );

  return { step: index === null ? null : STEPS[index], index: index ?? 0, goTo, finish, restart: () => goTo(0), outro, started: remember, shown: (step) => isShown(step, setup) };
}

/** The guide over the app: a whole-window screen, or a coach by the part of the app it shows. */
export function GuideView({ guide, hotkey }: { guide: Guide; hotkey: HotkeyStatus | undefined }) {
  if (guide.outro !== null) return <Outro title={guide.outro} />;
  if (!guide.step) return null;
  return guide.step.kind === "screen" ? <Setup guide={guide} hotkey={hotkey} /> : <Coach guide={guide} />;
}

/**
 * The welcome, big, as the guide ends: its title is named to land on the page's
 * own (styles.css, `guide-welcome`).
 */
function Outro({ title }: { title: string }) {
  return (
    <div data-outro className="fixed inset-x-0 top-9 bottom-0 z-[45] flex flex-col items-center justify-center gap-6 bg-white [view-transition-name:guide-outro]">
      <Logo size={40} />
      <h1 className="max-w-[80vw] text-center font-head text-[56px] leading-tight font-semibold tracking-[-0.02em] [view-transition-name:welcome-title]">
        {title}
      </h1>
    </div>
  );
}

/** Where the guide is: one bar per whole-window step, filled up to the one shown. */
export function Progress({ step, className = "" }: { step: Step; className?: string }) {
  const { t } = useI18n();
  const n = SCREENS.findIndex((s) => s.id === step.id) + 1;
  return (
    <div
      role="progressbar"
      aria-label={t("guide.progress")}
      aria-valuemin={1}
      aria-valuemax={SCREENS.length}
      aria-valuenow={n}
      aria-valuetext={t("guide.progressText", { n, total: SCREENS.length })}
      className={`flex gap-1.5 ${className}`}
    >
      {SCREENS.map((s, i) => (
        <span key={s.id} data-progress-step={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-line">
          <span
            className="block h-full rounded-full bg-ink transition-transform duration-500 ease-[cubic-bezier(0.2,0.7,0.2,1)] origin-left"
            style={{ transform: `scaleX(${i < n ? 1 : 0})` }}
          />
        </span>
      ))}
    </div>
  );
}
