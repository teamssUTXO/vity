import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Bell, CalendarDays, ChartNoAxesColumn, Check, Plug, X } from "lucide-react";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useData } from "../lib/data";
import { todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { useRoute, type Route } from "../lib/route";
import { sessions } from "../lib/sessions";
import type { Guide } from "./Guide";
import { CHAPTERS, STEPS, type CoachStep, type StepId, type Watch } from "./steps";

const WIDTH = 360;
const EDGE = 16;
const GAP = 14;
/** Wider than this, what is shown is a region: the coach waits in a corner. */
const REGION = 400;

type Box = { top: number; left: number; width: number; height: number };

/**
 * Follows the part of the app a step points at, as it moves or resizes, and places
 * the coach beside it (or in the bottom corner for a region, or nothing to show).
 */
function usePlacement(target: string | undefined, card: React.RefObject<HTMLElement | null>) {
  const [spot, setSpot] = useState<Box | null>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    let last = "";
    const place = () => {
      const r = target ? document.querySelector(target)?.getBoundingClientRect() : undefined;
      const seen = r && r.width > 0 && r.height > 0 ? r : undefined;
      const h = card.current?.offsetHeight ?? 0;
      const w = Math.min(WIDTH, innerWidth - 2 * EDGE);
      let top = innerHeight - EDGE - h;
      let left = innerWidth - EDGE - w;
      if (seen && seen.width <= REGION) {
        const right = seen.right + GAP + w <= innerWidth - EDGE;
        left = right ? seen.right + GAP : Math.max(EDGE, seen.left - GAP - w);
        top = Math.max(48, Math.min(seen.top - 12, innerHeight - EDGE - h));
      }
      const box = seen && { top: seen.top, left: seen.left, width: seen.width, height: seen.height };
      const key = JSON.stringify([box, top, left]);
      if (key !== last) {
        last = key;
        setSpot(box ?? null);
        setAt({ top, left });
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [target, card]);
  return { spot, at };
}

const PLACES: { icon: typeof Bell; label: MessageKey; text: MessageKey; route: Route }[] = [
  { icon: CalendarDays, label: "nav.calendar", text: "guide.placesCalendar", route: { view: "calendar" } },
  { icon: Bell, label: "nav.alerts", text: "guide.placesAlerts", route: { view: "alerts" } },
  { icon: ChartNoAxesColumn, label: "nav.review", text: "guide.placesReview", route: { view: "review" } },
];

/** More for a step than its words: places to open, a way to connect. */
function Extra({ step }: { step: CoachStep }) {
  const { t } = useI18n();
  const { route, go } = useRoute();
  if (step.id === "places") {
    return (
      <ul className="mt-3 flex flex-col gap-1">
        {PLACES.map(({ icon: Icon, label, text, route: to }) => (
          <li key={label}>
            <button
              type="button"
              data-coach-place={to.view}
              onClick={() => go(to)}
              aria-current={route.view === to.view ? "page" : undefined}
              className="-mx-2 flex w-[calc(100%+16px)] items-start gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-soft aria-[current=page]:bg-soft"
            >
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.8} />
              <span className="flex flex-col">
                <span className="text-[13.5px] font-medium">{t(label)}</span>
                <span className="text-[12.5px] text-muted">{t(text)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  }
  if (step.id === "assistant") {
    return (
      <Button className="mt-4" data-coach-connect onClick={() => go({ view: "settings", tab: "ai" })}>
        <Plug aria-hidden className="size-[14px]" />
        {t("guide.assistantConnect")}
      </Button>
    );
  }
  return null;
}

/**
 * A guide step over the app itself: a card by what it talks about, which is
 * ringed, the rest dimmed a little and still in reach. A task to do there is
 * seen done when the app shows it; it can be passed.
 */
export function Coach({ guide, paletteOpen }: { guide: Guide; paletteOpen: boolean }) {
  const step = guide.step as CoachStep;
  const { t, rich } = useI18n();
  const { route, go } = useRoute();
  const today = todayIso();
  const { data: spaces } = useData(notes.spaces, []);
  const { data: day } = useData(() => sessions.list(today, today), [today]);
  const watch: Watch | null = spaces && day ? { route, spaces: spaces.length, sessionsToday: day.length, paletteOpen } : null;

  // What the app was when the step began, and the tasks seen done (kept when coming back).
  const [base, setBase] = useState<{ id: StepId; watch: Watch } | null>(null);
  const [done, setDone] = useState<ReadonlySet<StepId>>(new Set());
  useEffect(() => {
    if (watch && base?.id !== step.id) setBase({ id: step.id, watch });
  }, [watch, base, step.id]);
  const task = step.task;
  const seenDone = !!task && !!watch && base?.id === step.id && task.done(watch, base.watch);
  useEffect(() => {
    if (seenDone) setDone((d) => new Set(d).add(step.id));
  }, [seenDone, step.id]);
  const finished = done.has(step.id) || seenDone;

  // Its place in the app, then the coach takes the focus (not later: a task done
  // while typing in a note keeps the typing there).
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step.route) go(step.route);
    card.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);
  const { spot, at } = usePlacement(step.target, card);
  // Glides from one place to the next, but appears where it belongs.
  const placed = useRef(false);
  const glide = placed.current;
  useEffect(() => {
    if (at) placed.current = true;
  }, [at]);

  const chapter = CHAPTERS.find((c) => c.id === step.chapter);
  const mine = STEPS.filter((s) => s.chapter === step.chapter);
  const keys: Record<string, ReactNode> = { ctrlN: <kbd>Ctrl N</kbd>, ctrlK: <kbd>Ctrl K</kbd> };
  const next = () => guide.goTo(guide.index + 1);
  const ring = spot && !finished;

  return (
    <>
      {ring && (
        <div
          aria-hidden
          data-coach-spot
          className="pointer-events-none fixed z-30 rounded-[14px] transition-[top,left,width,height] duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)]"
          style={{
            top: spot.top - 6,
            left: spot.left - 6,
            width: spot.width + 12,
            height: spot.height + 12,
            // The ring, then the rest of the window dimmed.
            boxShadow: "0 0 0 2px var(--color-ink), 0 0 0 100vmax rgba(10,10,10,0.12)",
          }}
        />
      )}
      <div
        ref={card}
        role="dialog"
        aria-labelledby="coach-title"
        aria-describedby="coach-body"
        tabIndex={-1}
        data-coach={step.id}
        className={`fixed z-[55] flex flex-col rounded-2xl border border-line bg-white p-5 shadow-[0_24px_64px_-8px_rgba(0,0,0,0.18)] focus-visible:outline-none ${
          glide ? "transition-[top,left] duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)]" : ""
        }`}
        style={{ width: Math.min(WIDTH, innerWidth - 2 * EDGE), top: at?.top ?? -9999, left: at?.left ?? -9999 }}
      >
        <div className="flex items-center gap-1.5 text-[12px] text-muted">
          {chapter && <span>{t(chapter.label)}</span>}
          <span aria-hidden>·</span>
          <span className="tabular-nums">{t("guide.stepOf", { n: mine.indexOf(step) + 1, total: mine.length })}</span>
          <IconButton label={t("guide.quit")} data-guide-quit onClick={() => void guide.finish(true)} className="-mt-1 -mr-2 ml-auto">
            <X />
          </IconButton>
        </div>
        <div key={step.id} className="vity-rise">
          <h2 id="coach-title" className="font-head text-[18px] font-semibold tracking-[-0.01em]">
            {t(step.title)}
          </h2>
          <p id="coach-body" className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
            {rich(step.body, keys)}
          </p>
          <Extra step={step} />
          {task && (
            <p
              aria-live="polite"
              data-coach-task={finished ? "done" : "todo"}
              className={`mt-4 flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[13px] transition-colors ${finished ? "bg-ok-bg text-ok" : "bg-soft text-ink"}`}
            >
              {finished ? (
                <Check aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2.4} />
              ) : (
                <span aria-hidden className="relative mt-[7px] flex size-2 shrink-0">
                  <span className="absolute inset-0 animate-ping rounded-full bg-ink/40" />
                  <span className="relative size-2 rounded-full bg-ink" />
                </span>
              )}
              <span>{finished ? t(task.doneLabel) : rich(task.label, keys)}</span>
            </p>
          )}
        </div>
        <div className="mt-5 flex items-center gap-2">
          <Button variant="ghost" data-guide-back className="-ml-3" onClick={() => guide.goTo(guide.index - 1)}>
            <ArrowLeft aria-hidden className="size-[14px]" />
            {t("guide.back")}
          </Button>
          <span className="flex-1" />
          {task && !finished ? (
            <Button variant="ghost" data-guide-skip onClick={next}>
              {t("guide.skipStep")}
            </Button>
          ) : (
            <Button variant="primary" data-guide-next onClick={next}>
              {t("guide.next")}
              <ArrowRight aria-hidden className="size-[14px]" />
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
