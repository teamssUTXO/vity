import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { useI18n } from "../i18n";
import type { HotkeyStatus } from "../lib/api";
import { useBump } from "../lib/data";
import { transition } from "../lib/motion";
import { notes } from "../lib/notes";
import { onboarding } from "../lib/onboarding";
import { useRoute, type Route } from "../lib/route";
import { toast } from "../lib/toast";
import { Coach } from "./Coach";
import { Setup } from "./Setup";
import { SCREENS, STEPS, indexOf, type Step } from "./steps";

export type Guide = {
  /** The step shown, or null when the guide is not running. */
  step: Step | null;
  index: number;
  goTo: (index: number) => void;
  /** Ends it, on the welcome page; `skipped` when left before its end. */
  finish: (skipped: boolean) => Promise<void>;
  /** From its first step (the settings). */
  restart: () => void;
};

const warn = (e: unknown) => console.warn("[vity] guide", e);

/** Time for the app to render where a step takes it, before its new look is taken. */
const SETTLE = 40;

/**
 * The guide's state: shown on the first launch, then where it was left until it
 * ends; each step reached is saved at once. Moving between steps is animated.
 */
export function useGuide(): Guide {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const [index, setIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    onboarding
      .step()
      .then((s) => s !== null && setIndex(indexOf(s)))
      .catch(warn);
  }, []);

  const goTo = useCallback(
    (i: number) => {
      const at = Math.max(0, Math.min(i, STEPS.length - 1));
      transition(at < (index ?? 0) ? "guide-prev" : "guide-next", () => flushSync(() => setIndex(at)), SETTLE);
      onboarding.setStep(STEPS[at].id).catch(warn);
    },
    [index],
  );

  const finish = useCallback(
    async (skipped: boolean) => {
      // The first end leaves the welcome page in the inbox; every end opens it.
      let to: Route = { view: "today" };
      try {
        const id = await onboarding.finish();
        const page = id === null ? null : await notes.page(id);
        if (page) to = { view: "page", id: page.id, place: page.space_id ?? "inbox" };
        bump();
      } catch (e) {
        warn(e);
      }
      transition(
        "guide-next",
        () =>
          flushSync(() => {
            setIndex(null);
            go(to);
          }),
        SETTLE,
      );
      if (skipped) toast(t("guide.skippedToast"));
    },
    [go, bump, t],
  );

  return { step: index === null ? null : STEPS[index], index: index ?? 0, goTo, finish, restart: () => goTo(0) };
}

/** The guide over the app: a whole-window screen, or a coach by the part of the app it shows. */
export function GuideView({ guide, hotkey }: { guide: Guide; hotkey: HotkeyStatus | undefined }) {
  if (!guide.step) return null;
  return guide.step.kind === "screen" ? <Setup guide={guide} hotkey={hotkey} /> : <Coach guide={guide} />;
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
