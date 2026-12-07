import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useI18n } from "../i18n";
import type { HotkeyStatus } from "../lib/api";
import { useBump } from "../lib/data";
import { onboarding } from "../lib/onboarding";
import { useRoute } from "../lib/route";
import { toast } from "../lib/toast";
import { Coach } from "./Coach";
import { Setup } from "./Setup";
import { CHAPTERS, STEPS, indexOf, type Step } from "./steps";

export type Guide = {
  /** The step shown, or null when the guide is not running. */
  step: Step | null;
  index: number;
  goTo: (index: number) => void;
  /** Ends it; `skipped` when left before its end. */
  finish: (skipped: boolean) => Promise<void>;
  /** From its first step (the settings). */
  restart: () => void;
};

const warn = (e: unknown) => console.warn("[vity] guide", e);

/**
 * The guide's state: shown on the first launch, then where it was left until it
 * ends; each step reached is saved at once.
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

  const goTo = useCallback((i: number) => {
    const at = Math.max(0, Math.min(i, STEPS.length - 1));
    setIndex(at);
    onboarding.setStep(STEPS[at].id).catch(warn);
  }, []);

  const finish = useCallback(
    async (skipped: boolean) => {
      setIndex(null);
      go({ view: "today" });
      try {
        // The first end leaves the welcome page in the inbox.
        await onboarding.finish();
        bump();
      } catch (e) {
        warn(e);
      }
      if (skipped) toast(t("guide.skippedToast"));
    },
    [go, bump, t],
  );

  return { step: index === null ? null : STEPS[index], index: index ?? 0, goTo, finish, restart: () => goTo(0) };
}

/** The guide over the app: a whole-window screen, or a coach by the part of the app it shows. */
export function GuideView({ guide, paletteOpen, hotkey }: { guide: Guide; paletteOpen: boolean; hotkey: HotkeyStatus | undefined }) {
  if (!guide.step) return null;
  return guide.step.kind === "screen" ? <Setup guide={guide} hotkey={hotkey} /> : <Coach guide={guide} paletteOpen={paletteOpen} />;
}

/** Where the guide is: its chapters as bars, filled as it goes. */
export function Progress({ index, className = "" }: { index: number; className?: string }) {
  const { t } = useI18n();
  const step = STEPS[index];
  const chapter = CHAPTERS.find((c) => c.id === step.chapter);
  return (
    <div
      role="progressbar"
      aria-label={t("guide.progress")}
      aria-valuemin={1}
      aria-valuemax={STEPS.length}
      aria-valuenow={index + 1}
      aria-valuetext={t("guide.progressText", { n: index + 1, total: STEPS.length, chapter: chapter ? t(chapter.label) : t("guide.chapterReady") })}
      className={`flex gap-1.5 ${className}`}
    >
      {CHAPTERS.map((c) => {
        const own = STEPS.map((s, i) => ({ s, i })).filter(({ s }) => s.chapter === c.id);
        const reached = own.filter(({ i }) => i <= index).length;
        return (
          <span key={c.id} className="flex min-w-0 flex-1 flex-col gap-1.5" data-chapter={c.id}>
            <span className="h-1 overflow-hidden rounded-full bg-line">
              <span
                className="block h-full rounded-full bg-ink transition-[width] duration-500 ease-[cubic-bezier(0.2,0.7,0.2,1)]"
                style={{ width: `${(reached / own.length) * 100}%` }}
              />
            </span>
            {/* The chapter it is in, named under its bar (the others stay quiet). */}
            <span aria-hidden className="h-4 text-[11.5px] font-medium whitespace-nowrap">
              {c.id === step.chapter && t(c.label)}
            </span>
          </span>
        );
      })}
    </div>
  );
}
