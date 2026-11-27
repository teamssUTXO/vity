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

/**
 * The thin "in progress" bar opened by "Start" on an alert, like a phone's live
 * activity: a live dot, the time since it started, what was started (centered;
 * a click opens the note), and a check that marks it done. Drag it from anywhere.
 */
export function FocusWindow({ alertId }: { alertId: number }) {
  const { t } = useI18n();
  const [item, setItem] = useState<FocusItem | null>(null);
  const [, tick] = useState(0);
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);

  useEffect(() => {
    void focus.get(alertId).then(setItem);
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [alertId]);

  // Once a drag ends, keep the bar inside the screen: over the taskbar, Windows
  // hides it each time the taskbar comes to the front (Start menu, Win key).
  useEffect(() => {
    if (!isTauri()) return;
    let timer = 0;
    const off = getCurrentWindow().onMoved(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void focus.fit(alertId), 500);
    });
    return () => {
      window.clearTimeout(timer);
      void off.then((f) => f());
    };
  }, [alertId]);

  if (!item) return null;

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
  const open = () => {
    if (press.current?.dragged) return;
    if (item.page_id) void alerts.openPage(item.page_id);
  };

  return (
    <div className="flex h-full items-start justify-center p-1">
      <div
        data-focus={alertId}
        onPointerDown={down}
        onPointerMove={move}
        className="vity-focus flex h-8 w-full cursor-grab items-center gap-2 rounded-full border border-line bg-white pr-1 pl-3.5 shadow-[0_3px_10px_-4px_rgba(0,0,0,0.18)] select-none active:cursor-grabbing"
      >
        <span className="flex w-14 shrink-0 items-center gap-2">
          <span aria-hidden className="vity-focus-dot size-1.5 shrink-0 rounded-full bg-[#22c55e]" />
          <span className="text-[11px] font-medium text-[#16a34a] tabular-nums">{elapsed(item.started_at)}</span>
        </span>
        <span
          data-focus-text
          title={item.page_title ?? undefined}
          onClick={open}
          className={`min-w-0 flex-1 truncate text-center text-[12px] font-medium text-ink ${
            item.page_id ? "cursor-pointer hover:underline" : ""
          }`}
        >
          {item.message}
        </span>
        <span className="flex w-14 shrink-0 justify-end">
          <button
            type="button"
            aria-label={t("focus.done")}
            title={t("focus.done")}
            data-focus-done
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
