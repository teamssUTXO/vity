import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check } from "lucide-react";
import { useI18n } from "../i18n";
import { alerts } from "../lib/alerts";
import { elapsed, focus, type FocusItem } from "../lib/focus";

/** Pixels the pointer moves before a press becomes a drag rather than a click. */
const DRAG_START = 4;
/** Widths of the bar inside its window (see `focus_window.rs`: window minus padding). */
const COMPACT = 84;
const FULL = 352;
/** Hover this long before it widens (passing over it does nothing), and the grace before it shrinks. */
const OPEN_DELAY = 120;
const CLOSE_DELAY = 240;

type Side = "left" | "center" | "right";
const JUSTIFY: Record<Side, string> = { left: "justify-start", center: "justify-center", right: "justify-end" };

/**
 * The "in progress" bar opened by "Start" on an alert, like a phone's live
 * activity. At rest it is only a live dot and the time since it started; hovered,
 * it widens to the full bar: what was started (centered; a click opens the note)
 * and a check that marks it done. Drag it from anywhere.
 */
export function FocusWindow({ alertId }: { alertId: number }) {
  const { t } = useI18n();
  const [item, setItem] = useState<FocusItem | null>(null);
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<Side>("center");
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  // Whether the pointer is on the bar; a timer settles it after the delays.
  const want = useRef(false);
  const timer = useRef(0);

  useEffect(() => {
    void focus.get(alertId).then(setItem);
    const every = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => {
      window.clearInterval(every);
      window.clearTimeout(timer.current);
    };
  }, [alertId]);

  // Once a drag ends, keep the bar inside the screen: over the taskbar, Windows
  // hides it each time the taskbar comes to the front (Start menu, Win key).
  useEffect(() => {
    if (!isTauri()) return;
    let wait = 0;
    const off = getCurrentWindow().onMoved(() => {
      window.clearTimeout(wait);
      wait = window.setTimeout(() => void focus.fit(alertId), 500);
    });
    return () => {
      window.clearTimeout(wait);
      void off.then((f) => f());
    };
  }, [alertId]);

  if (!item) return null;

  // The window grows first, then the bar widens inside it; on the way back the bar
  // shrinks first, then the window, so nothing jumps.
  const enter = () => {
    want.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const grew = await focus.expand(alertId, true);
      if (!want.current) return void focus.expand(alertId, false);
      setSide(grew);
      setOpen(true);
    }, OPEN_DELAY);
  };
  const leave = () => {
    want.current = false;
    window.clearTimeout(timer.current);
    setOpen(false);
    timer.current = window.setTimeout(() => {
      if (!want.current) void focus.expand(alertId, false);
    }, CLOSE_DELAY);
  };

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
  const openNote = () => {
    if (press.current?.dragged) return;
    if (item.page_id) void alerts.openPage(item.page_id);
  };
  const shown = `transition-opacity duration-200 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`;

  return (
    // Hover is read on the whole window, not the bar: while the window resizes, the
    // bar slides under the pointer for a frame, which must not count as leaving.
    <div onPointerEnter={enter} onPointerLeave={leave} className={`flex h-full w-full items-start p-1 ${JUSTIFY[side]}`}>
      <div
        data-focus={alertId}
        data-open={open || undefined}
        aria-label={item.message}
        onPointerDown={down}
        onPointerMove={move}
        style={{ width: open ? FULL : COMPACT }}
        className="vity-focus flex h-8 shrink-0 cursor-grab items-center overflow-hidden rounded-full border border-line bg-white shadow-[0_3px_10px_-4px_rgba(0,0,0,0.18)] transition-[width] duration-[220ms] ease-out select-none active:cursor-grabbing"
      >
        <span className="flex w-[82px] shrink-0 items-center justify-center gap-2">
          <span aria-hidden className="vity-focus-dot size-1.5 shrink-0 rounded-full bg-[#22c55e]" />
          <span className="text-[11px] font-medium text-[#16a34a] tabular-nums">{elapsed(item.started_at)}</span>
        </span>
        <span
          data-focus-text
          title={item.page_title ?? undefined}
          onClick={openNote}
          className={`min-w-0 flex-1 truncate text-center text-[12px] font-medium text-ink ${shown} ${
            item.page_id ? "cursor-pointer hover:underline" : ""
          }`}
        >
          {item.message}
        </span>
        <span className={`flex w-[82px] shrink-0 justify-end pr-1 ${shown}`}>
          <button
            type="button"
            aria-label={t("focus.done")}
            title={t("focus.done")}
            data-focus-done
            tabIndex={open ? 0 : -1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => focus.close(alertId, true)}
            className="grid size-6 place-items-center rounded-full text-faint transition-colors hover:bg-ok-bg hover:text-ok"
          >
            <Check className="size-3.5" strokeWidth={2.4} />
          </button>
        </span>
      </div>
    </div>
  );
}
