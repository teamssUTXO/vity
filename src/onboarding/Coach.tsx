import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { ArrowLeft, ArrowRight, Bell, Check, Move, Pause, Type, X } from "lucide-react";
import { Button, IconButton, ImportantMark } from "../components/ui";
import { useI18n } from "../i18n";
import { alerts } from "../lib/alerts";
import { BAR_HOVER, GUIDE_BAR, GUIDE_BAR_ASK } from "../lib/bar";
import { useData } from "../lib/data";
import { todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { useRoute } from "../lib/route";
import { isActive, sessions } from "../lib/sessions";
import type { Guide } from "./Guide";
import { CHAPTERS, STEPS, type CoachStep, type StepId, type Watch } from "./steps";

const WIDTH = 360;
const EDGE = 16;
const GAP = 14;
/** Wider than this, what is shown is a region: the coach waits in a corner. */
const REGION = 400;

type Box = { top: number; left: number; width: number; height: number };

/** One box around all the boxes given. */
function around(boxes: DOMRect[]): Box | undefined {
  if (!boxes.length) return undefined;
  const top = Math.min(...boxes.map((b) => b.top));
  const left = Math.min(...boxes.map((b) => b.left));
  return { top, left, width: Math.max(...boxes.map((b) => b.right)) - left, height: Math.max(...boxes.map((b) => b.bottom)) - top };
}

/**
 * Follows the parts of the app a step points at, as they move, show or resize,
 * and places the coach beside them (or in the bottom corner for a region, or
 * nothing to show).
 */
function usePlacement(targets: string[], corner: "top" | undefined, card: React.RefObject<HTMLElement | null>) {
  const [spot, setSpot] = useState<Box | null>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    let last = "";
    const place = () => {
      const seen = targets
        .map((t) => around([...document.querySelectorAll(t)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)))
        .find(Boolean);
      const h = card.current?.offsetHeight ?? 0;
      const w = Math.min(WIDTH, innerWidth - 2 * EDGE);
      let top = corner === "top" ? 48 : innerHeight - EDGE - h;
      let left = innerWidth - EDGE - w;
      if (seen && seen.width <= REGION) {
        const right = seen.left + seen.width + GAP + w <= innerWidth - EDGE;
        left = right ? seen.left + seen.width + GAP : Math.max(EDGE, seen.left - GAP - w);
        top = Math.max(48, Math.min(seen.top - 12, innerHeight - EDGE - h));
      }
      const key = JSON.stringify([seen, top, left]);
      if (key !== last) {
        last = key;
        setSpot(seen ?? null);
        setAt({ top, left });
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
    // The selectors by their text: a new list of the same ones is the same target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets.join("\n"), corner, card]);
  return { spot, at };
}

const KEYS: Record<string, ReactNode> = { ctrlN: <kbd>Ctrl N</kbd>, ctrlK: <kbd>Ctrl K</kbd> };

type Kind = "normal" | "important";

/** A reminder rung now, answered like any other: a card in the corner, or the whole screen. */
function ring(message: string, important: boolean) {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return alerts.create({ message, fire_at: `${todayIso()}T${pad(d.getHours())}:${pad(d.getMinutes())}`, recurrence: null, page_id: null, important });
}

/** More for a step than its words: reminders to try. */
function Extra({ step, finished, onTried }: { step: CoachStep; finished: boolean; onTried: (kind: Kind) => void }) {
  const { t } = useI18n();
  if (step.id === "bar") {
    if (!finished) return null;
    const actions: { icon: ReactNode; text: string }[] = [
      { icon: <Type aria-hidden className="size-3.5" />, text: t("guide.barOpenToday") },
      { icon: <Pause aria-hidden className="size-3.5" />, text: t("guide.barPause") },
      { icon: <Check aria-hidden className="size-3.5" />, text: t("guide.barDone") },
      { icon: <Move aria-hidden className="size-3.5" />, text: t("guide.barMove") },
    ];
    return (
      <ul data-guide-bar-actions className="mt-4 flex flex-col gap-2">
        {actions.map((a) => (
          <li key={a.text} className="flex items-center gap-2.5 text-[13px]">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-soft text-ink">{a.icon}</span>
            {a.text}
          </li>
        ))}
      </ul>
    );
  }
  if (step.id === "reminders") {
    const kinds: { kind: Kind; icon: ReactNode; name: string; where: string; label: string; message: string }[] = [
      {
        kind: "normal",
        icon: <Bell aria-hidden className="size-3.5" />,
        name: t("call.reminder"),
        where: t("guide.sceneCorner"),
        label: t("guide.remindersTry"),
        message: t("alerts.testMessage"),
      },
      {
        kind: "important",
        icon: <ImportantMark className="size-3.5" />,
        name: t("alerts.important"),
        where: t("guide.sceneFull"),
        label: t("guide.remindersTryImportant"),
        message: t("guide.remindersImportantMessage"),
      },
    ];
    return (
      <div className="mt-4 grid grid-cols-2 gap-2">
        {kinds.map((k) => (
          <button
            key={k.kind}
            type="button"
            data-guide-reminder={k.kind}
            aria-label={k.label}
            title={k.label}
            onClick={() =>
              void ring(k.message, k.kind === "important")
                .then(() => onTried(k.kind))
                .catch((e) => console.warn("[vity] guide", e))
            }
            className="flex flex-col items-start gap-0.5 rounded-xl border border-line bg-white px-3 py-2.5 text-left transition-colors hover:bg-soft"
          >
            <span className="flex items-center gap-1.5 text-[13px] font-medium">
              {k.icon}
              {k.name}
            </span>
            <span className="text-[12px] text-muted">{k.where}</span>
          </button>
        ))}
      </div>
    );
  }
  return null;
}

/** A page's title typed, then left: Enter to its text, or a click away. */
function useTitled() {
  const [titled, setTitled] = useState(false);
  useEffect(() => {
    const check = () => {
      const title = document.querySelector<HTMLTextAreaElement>("[data-page-title]");
      setTitled(!!title && title.value.trim() !== "" && document.activeElement !== title);
    };
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", check);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", check);
    };
  }, []);
  return titled;
}

/** Words in the open note's text (its editor), as they are typed. */
function useWritten() {
  const [written, setWritten] = useState(false);
  useEffect(() => {
    const check = () => setWritten(!!document.querySelector(".prose-vity")?.textContent?.trim());
    document.addEventListener("input", check);
    return () => document.removeEventListener("input", check);
  }, []);
  return written;
}

/** Times the "In progress" bar was opened by a hover, since the guide is shown. */
function useBarOpened() {
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    if (!isTauri()) return;
    const off = listen<boolean>(BAR_HOVER, (e) => e.payload && setOpened((n) => n + 1));
    return () => void off.then((f) => f());
  }, []);
  return opened;
}

/**
 * A guide step over the app itself: a card by what it talks about, which is
 * ringed, the rest dimmed a little and still in reach. A task to do there is
 * ticked once the app shows it done, and the user goes on; it can be passed.
 */
export function Coach({ guide }: { guide: Guide }) {
  const step = guide.step as CoachStep;
  const { t, rich } = useI18n();
  const { route, go } = useRoute();
  const today = todayIso();
  const { data: spaces } = useData(notes.spaces, []);
  const { data: day } = useData(() => sessions.list(today, today), [today]);
  const page = route.view === "page" ? route.id : null;
  const { data: planned } = useData(() => (page === null ? Promise.resolve([]) : sessions.forPage(page)), [page]);
  const titled = useTitled();
  const barOpened = useBarOpened();
  const written = useWritten();
  const [tried, setTried] = useState<ReadonlySet<Kind>>(new Set());
  const watch: Watch | null =
    spaces && day && planned
      ? { route, spaces: spaces.length, noteSessions: planned.length, active: day.find(isActive)?.id ?? null, titled, tried: tried.size, barOpened, written }
      : null;

  // What the app was when the step began, and the tasks seen done (kept when coming back).
  const [base, setBase] = useState<{ id: StepId; watch: Watch } | null>(null);
  const [done, setDone] = useState<ReadonlySet<StepId>>(new Set());
  useEffect(() => {
    if (watch && base?.id !== step.id) setBase({ id: step.id, watch });
  }, [watch, base, step.id]);
  const task = step.task;
  const seenDone = !!task && !!watch && base?.id === step.id && task.done(watch, base.watch);
  const finished = done.has(step.id) || seenDone;

  const { index, goTo, started } = guide;
  useEffect(() => {
    if (!seenDone || done.has(step.id)) return;
    setDone((d) => new Set(d).add(step.id));
    if (step.id === "start" && watch?.active) started(watch.active);
    if (step.advance) goTo(index + 1);
  }, [seenDone, done, step.id, step.advance, watch?.active, started, goTo, index]);

  // The bar is its own window: it rings itself while this step points at it.
  useEffect(() => {
    if (step.id !== "bar" || !isTauri()) return;
    void emit(GUIDE_BAR, true);
    // A bar that opens after this asks.
    const asked = listen(GUIDE_BAR_ASK, () => void emit(GUIDE_BAR, true));
    return () => {
      void asked.then((off) => off());
      void emit(GUIDE_BAR, false);
    };
  }, [step.id]);

  // Its place in the app, then the focus: to the field its task is typed in, else the coach.
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const to = step.route?.(route, spaces?.at(-1)?.id);
    if (to) go(to);
    const field = step.focus ? document.querySelector<HTMLElement>(step.focus) : null;
    (field ?? card.current)?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);
  const targets =
    typeof step.target === "function" ? step.target({ today: day ?? [], lastSpace: spaces?.at(-1)?.id, done: finished }) : (step.target ?? []);
  const { spot, at } = usePlacement(targets, step.corner, card);

  const chapter = CHAPTERS.find((c) => c.id === step.chapter);
  const mine = STEPS.filter((s) => s.kind === "coach" && s.chapter === step.chapter && guide.shown(s));
  const next = () => goTo(index + 1);

  return (
    <>
      {spot && (
        <div
          aria-hidden
          data-coach-spot
          // Glides by itself (its dimming would stretch in a view transition).
          className="pointer-events-none fixed z-30 rounded-[14px] transition-[top,left,width,height] duration-[420ms] ease-[cubic-bezier(0.2,0.7,0.2,1)]"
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
        className="fixed z-[55] flex flex-col rounded-2xl border border-line bg-white p-5 shadow-[0_24px_64px_-8px_rgba(0,0,0,0.18)] [view-transition-name:guide-card] focus-visible:outline-none"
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
        <h2 id="coach-title" className="font-head text-[18px] font-semibold tracking-[-0.01em]">
          {t(step.title)}
        </h2>
        <p id="coach-body" className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
          {rich(step.body, KEYS)}
        </p>
        <Extra step={step} finished={finished} onTried={(kind) => setTried((k) => new Set(k).add(kind))} />
        {task && (
          <p
            aria-live="polite"
            data-coach-task={finished ? "done" : "todo"}
            className={`mt-4 flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[13px] transition-colors duration-300 ${finished ? "bg-ok-bg font-medium text-ok" : "bg-soft text-ink"}`}
          >
            {finished ? (
              <span aria-hidden className="vity-done grid size-5 shrink-0 place-items-center rounded-full bg-ok text-white">
                <Check className="size-3" strokeWidth={3} />
              </span>
            ) : (
              <span aria-hidden className="relative mt-[7px] flex size-2 shrink-0">
                <span className="absolute inset-0 animate-ping rounded-full bg-ink/40" />
                <span className="relative size-2 rounded-full bg-ink" />
              </span>
            )}
            <span className={finished ? "mt-px" : ""}>{finished ? t("guide.taskDone") : rich(task.label, KEYS)}</span>
          </p>
        )}
        <div className="mt-5 flex items-center gap-2">
          <Button variant="ghost" data-guide-back className="-ml-3" onClick={() => goTo(index - 1)}>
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
