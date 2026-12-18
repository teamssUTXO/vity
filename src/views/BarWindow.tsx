import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, Pause, Play } from "lucide-react";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { alerts } from "../lib/alerts";
import { BAR_HOVER, GUIDE_BAR, GUIDE_BAR_ASK, bar, type BarSide } from "../lib/bar";
import { SESSIONS_CHANGED, clock, nowMin, sessions, toMin, workedSecs, type Session } from "../lib/sessions";

/** Pixels the pointer moves before a press becomes a drag rather than a click. */
const DRAG_START = 4;
/** Widths of the bar inside its window (see `bar_window.rs`). */
const COMPACT = 84;
const FULL = 352;
/** Hover this long before it widens (passing over it does nothing), and the grace before it folds. */
const OPEN_DELAY = 120;
const CLOSE_DELAY = 240;
/** Past its end, the timer blinks this long, then stays orange. */
const BLINK_SECS = 120;

const JUSTIFY: Record<BarSide, string> = { left: "justify-start", center: "justify-center", right: "justify-end" };

/**
 * The "in progress" bar, like a phone's live activity: the session running now.
 * At rest it is only a live dot and the time worked; hovered, it widens to the
 * full bar: its title (a click opens Today), pause or resume, and done. On a break
 * it turns orange and counts the break; past its end, the time worked blinks
 * orange for two minutes, then stays orange. Drag it from anywhere.
 */
export function BarWindow() {
  const { t } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<BarSide>("center");
  // The guide points at it: ringed like what the guide shows in the app.
  const [pointed, setPointed] = useState(false);
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const timer = useRef(0);
  // Widens after a short hover (passing over it does nothing), folds after a grace.
  const hover = (on: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(on), on ? OPEN_DELAY : CLOSE_DELAY);
  };

  useEffect(() => {
    const load = () => void sessions.active().then(setSession);
    load();
    void bar.side().then(setSide);
    const every = window.setInterval(() => tick((n) => n + 1), 1000);
    if (!isTauri()) return () => window.clearInterval(every);
    const offs = [
      listen(SESSIONS_CHANGED, load),
      // The backend watches the pointer: around the bar, the window lets it through
      // and gets no pointer events of its own.
      listen<boolean>(BAR_HOVER, (e) => hover(e.payload)),
      listen<boolean>(GUIDE_BAR, (e) => setPointed(e.payload)).then((off) => (void emit(GUIDE_BAR_ASK), off)),
    ];
    return () => {
      window.clearInterval(every);
      window.clearTimeout(timer.current);
      for (const off of offs) void off.then((f) => f());
    };
  }, []);

  // Once a drag ends, keep the bar inside the screen (over the taskbar, Windows hides
  // it each time the taskbar comes to the front), and widen from its new side.
  useEffect(() => {
    if (!isTauri()) return;
    let wait = 0;
    const off = getCurrentWindow().onMoved(() => {
      window.clearTimeout(wait);
      wait = window.setTimeout(() => {
        void bar.fit();
        void bar.side().then(setSide);
      }, 500);
    });
    return () => {
      window.clearTimeout(wait);
      void off.then((f) => f());
    };
  }, []);

  // The window opens hidden: drawn, it shows.
  useEffect(() => {
    if (session && isTauri()) void api.windowReady();
  }, [session]);

  if (!session) return null;

  const paused = session.state === "paused";
  const end = session.end ? toMin(session.end) : null;
  const overSecs = end === null ? -1 : (nowMin() - end) * 60;
  const warm = paused || overSecs >= 0;
  const pausedFor = paused && session.last_run_end ? (Date.now() - new Date(session.last_run_end).getTime()) / 1000 : 0;
  const shown = `transition-opacity duration-200 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`;

  const down = (e: PointerEvent) => {
    press.current = e.button === 0 ? { x: e.screenX, y: e.screenY, dragged: false } : null;
  };
  const move = (e: PointerEvent) => {
    const p = press.current;
    if (!p || p.dragged || !(e.buttons & 1)) return;
    if (Math.hypot(e.screenX - p.x, e.screenY - p.y) >= DRAG_START) {
      p.dragged = true;
      if (isTauri()) void getCurrentWindow().startDragging();
    }
  };
  const act = (work: Promise<unknown>) => void work.then(() => sessions.active().then(setSession));

  return (
    <div className={`flex h-full w-full items-start p-1 ${JUSTIFY[side]}`}>
      <div
        data-bar={session.id}
        data-open={open || undefined}
        data-state={session.state}
        data-pointed={pointed || undefined}
        aria-label={session.title}
        onPointerEnter={() => hover(true)}
        onPointerLeave={() => hover(false)}
        onPointerDown={down}
        onPointerMove={move}
        style={{ width: open ? FULL : COMPACT }}
        className={`vity-focus flex h-8 shrink-0 cursor-grab items-center overflow-hidden rounded-full border border-line bg-white shadow-[0_3px_10px_-4px_rgba(0,0,0,0.18)] transition-[width] duration-[240ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] select-none active:cursor-grabbing ${pointed ? "outline-2 outline-offset-1 outline-ink" : ""}`}
      >
        <span className="flex w-[82px] shrink-0 items-center justify-center gap-2">
          <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${warm ? "bg-warn" : "bg-[#22c55e]"}`} />
          <span
            data-bar-timer
            className={`text-[11px] font-medium tabular-nums ${warm ? "text-warn" : "text-[#16a34a]"} ${
              !paused && overSecs >= 0 && overSecs < BLINK_SECS ? "vity-blink" : ""
            }`}
          >
            {paused ? clock(pausedFor) : clock(workedSecs(session))}
          </span>
        </span>
        <span
          data-bar-title
          onClick={() => !press.current?.dragged && void alerts.openToday()}
          className={`min-w-0 flex-1 cursor-pointer truncate text-center text-[12px] font-medium text-ink hover:underline ${shown}`}
        >
          {session.title}
        </span>
        <span className={`flex w-[82px] shrink-0 items-center justify-end gap-0.5 pr-1 ${shown}`}>
          <button
            type="button"
            aria-label={paused ? t("now.resume") : t("now.pause")}
            title={paused ? t("now.resume") : t("now.pause")}
            data-bar-pause
            tabIndex={open ? 0 : -1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => act(paused ? sessions.resume(session.id) : sessions.pause(session.id))}
            className="grid size-6 place-items-center rounded-full text-muted transition-colors hover:bg-soft hover:text-ink"
          >
            {paused ? <Play className="size-3" fill="currentColor" /> : <Pause className="size-3" fill="currentColor" />}
          </button>
          <button
            type="button"
            aria-label={t("now.done")}
            title={t("now.done")}
            data-bar-done
            tabIndex={open ? 0 : -1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => act(sessions.finish(session.id, true))}
            className="grid size-6 place-items-center rounded-full text-muted transition-colors hover:bg-ok-bg hover:text-ok"
          >
            <Check className="size-3.5" strokeWidth={2.4} />
          </button>
        </span>
      </div>
    </div>
  );
}
