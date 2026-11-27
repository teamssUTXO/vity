import { useEffect, useState } from "react";
import { Check, FileText, Square } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { elapsed, focus, type FocusItem } from "../lib/focus";
import { useRoute } from "../lib/route";

/** Re-renders every second, for live timers. */
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
}

function NowItem({ item, big }: { item: FocusItem; big: boolean }) {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  useTick();
  const end = async (done: boolean) => {
    await focus.close(item.alert_id, done);
    bump();
  };
  return (
    <div data-now={item.alert_id} className={`flex items-center gap-6 ${big ? "py-1" : "border-t border-line pt-4"}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h2
          className={`font-head font-semibold tracking-[-0.02em] break-words ${
            big ? "text-[34px] leading-[1.1]" : "text-[18px] leading-tight"
          }`}
        >
          {item.message}
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
          <span className="font-medium text-[#16a34a] tabular-nums">{elapsed(item.started_at)}</span>
          {item.page_id && item.page_title && (
            <button
              type="button"
              onClick={() => go({ view: "page", id: item.page_id!, place: "inbox" })}
              className="flex items-center gap-1.5 hover:text-ink"
            >
              <FileText className="size-3.5" />
              {item.page_title}
            </button>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          data-now-done
          onClick={() => end(true)}
          className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-medium text-white transition-colors hover:bg-ink-hover"
        >
          <Check className="size-4" />
          {t("now.done")}
        </button>
        <button
          type="button"
          data-now-stop
          onClick={() => end(false)}
          title={t("now.stopHint")}
          className="flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-[14px] text-ink transition-colors hover:border-line-strong"
        >
          <Square className="size-3.5" />
          {t("now.stop")}
        </button>
      </div>
    </div>
  );
}

/**
 * What the user started from an alert, in large, at the top of Today: the same
 * items as the thin bar, with a live timer, the linked note, "done" and "stop".
 */
export function NowPlaying() {
  const { t } = useI18n();
  const { data: items } = useData(focus.list, []);
  if (!items?.length) return null;
  return (
    <section className="vity-now relative overflow-hidden rounded-2xl border border-line bg-white px-6 pt-5 pb-6">
      <div aria-hidden className="vity-now-glow" />
      <div className="mb-4 flex items-center gap-2 text-[13px] font-medium text-[#16a34a]">
        <span className="vity-focus-dot size-2 rounded-full bg-[#22c55e]" />
        {t("now.title")}
      </div>
      <div className="flex flex-col gap-4">
        {items.map((item, i) => (
          <NowItem key={item.alert_id} item={item} big={i === 0} />
        ))}
      </div>
    </section>
  );
}
