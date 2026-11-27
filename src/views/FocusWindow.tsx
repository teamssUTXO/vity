import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n";
import { alerts } from "../lib/alerts";
import { focus, type FocusItem } from "../lib/focus";

/** Time since a local `YYYY-MM-DDTHH:MM:SS`, like a call timer: "4:07", "1:02:30". */
function elapsed(local: string) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(local).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * The thin "in progress" bar opened by "Start" on an alert, at the top of the
 * screen like a phone's live activity: a live dot, the time since it started,
 * what was started, and a cross to close it. Drag it anywhere.
 */
export function FocusWindow({ alertId }: { alertId: number }) {
  const { t } = useI18n();
  const [item, setItem] = useState<FocusItem | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    void focus.get(alertId).then(setItem);
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [alertId]);

  if (!item) return null;

  return (
    <div className="flex h-full items-start justify-center p-1.5">
      <div
        data-tauri-drag-region
        data-focus={alertId}
        className="vity-focus flex h-10 w-full cursor-grab items-center gap-2.5 rounded-full border border-line bg-white pr-1.5 pl-4 shadow-[0_4px_14px_-4px_rgba(0,0,0,0.18)] active:cursor-grabbing"
      >
        <span data-tauri-drag-region aria-hidden className="vity-focus-dot size-2 shrink-0 rounded-full bg-[#22c55e]" />
        <span data-tauri-drag-region className="shrink-0 text-[12px] font-medium text-[#16a34a] tabular-nums">
          {elapsed(item.started_at)}
        </span>
        <button
          type="button"
          title={item.page_title ?? undefined}
          onClick={() => item.page_id && alerts.openPage(item.page_id)}
          className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-ink"
        >
          {item.message}
        </button>
        <button
          type="button"
          aria-label={t("focus.close")}
          title={t("focus.close")}
          data-focus-close
          onClick={() => focus.close(alertId, false)}
          className="grid size-7 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-soft hover:text-ink"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
