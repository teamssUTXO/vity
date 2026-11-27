import { useEffect, useState } from "react";
import { Check, FileText, X } from "lucide-react";
import { useI18n } from "../i18n";
import { alerts } from "../lib/alerts";
import { focus, type FocusItem } from "../lib/focus";

/** Minutes since a local `YYYY-MM-DDTHH:MM:SS` time. */
const minutesSince = (local: string) => Math.max(0, Math.floor((Date.now() - new Date(local).getTime()) / 60_000));

/**
 * The small "in progress" window opened by "Start" on an alert: a sticky note of
 * what the user is doing, always on top, until they close it or mark it done.
 * The window is transparent; this card is all there is to see. Drag it anywhere.
 */
export function FocusWindow({ alertId }: { alertId: number }) {
  const { t } = useI18n();
  const [item, setItem] = useState<FocusItem | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    void focus.get(alertId).then(setItem);
    const timer = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [alertId]);

  if (!item) return null;
  const minutes = minutesSince(item.started_at);

  return (
    <div className="h-full p-2">
      <div
        data-tauri-drag-region
        data-focus={alertId}
        className="vity-focus flex h-full cursor-grab flex-col rounded-xl border border-[#ecdf9f] bg-[#fff8d2] px-3.5 py-3 shadow-[0_6px_16px_-6px_rgba(0,0,0,0.25)] active:cursor-grabbing"
      >
        <div data-tauri-drag-region className="flex items-center gap-2 text-[11px] text-[#8a7a2c]">
          <span data-tauri-drag-region className="vity-focus-dot size-1.5 rounded-full bg-[#c9a514]" />
          <span data-tauri-drag-region>
            {minutes < 1 ? t("focus.justStarted") : t("focus.since", { n: minutes })}
          </span>
          <button
            type="button"
            aria-label={t("focus.close")}
            title={t("focus.close")}
            data-focus-close
            onClick={() => focus.close(alertId, false)}
            className="-mr-1 ml-auto grid size-6 place-items-center rounded-md text-[#8a7a2c] hover:bg-[#f3e7a8]"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <p data-tauri-drag-region className="mt-1 line-clamp-2 text-[14px] leading-snug font-medium text-[#3d3611]">
          {item.message}
        </p>
        <div className="mt-auto flex items-center gap-3 pt-1 text-[12px]">
          {item.page_id && (
            <button
              type="button"
              onClick={() => alerts.openPage(item.page_id!)}
              className="flex min-w-0 items-center gap-1 text-[#8a7a2c] hover:text-[#3d3611]"
            >
              <FileText className="size-3 shrink-0" />
              <span className="truncate">{item.page_title}</span>
            </button>
          )}
          <button
            type="button"
            data-focus-done
            onClick={() => focus.close(alertId, true)}
            className="ml-auto flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[#8a7a2c] hover:bg-[#f3e7a8] hover:text-[#3d3611]"
          >
            <Check className="size-3" />
            {t("focus.done")}
          </button>
        </div>
      </div>
    </div>
  );
}
