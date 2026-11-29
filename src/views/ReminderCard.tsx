import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Bell, Check, FileText } from "lucide-react";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { ALERTS_CHANGED, alerts, nextTime, type Alert } from "../lib/alerts";
import { playChime } from "../lib/chime";

/** One short delay only, so putting things off costs more than doing it. */
const LATER = 5;

/**
 * A reminder that is not important: a card in the corner of the screen, on top of
 * everything but out of the way. No close button: it stays until it is done or
 * put off. Several due at once show one at a time.
 */
export function ReminderCard() {
  const { t } = useI18n();
  const [list, setList] = useState<Alert[]>([]);
  const [busy, setBusy] = useState(false);
  const chimed = useRef(new Set<string>());

  const load = useCallback(async () => {
    const fired = (await alerts.fired()).filter((a) => !a.important);
    const keys = fired.map((a) => `${a.id}@${a.updated_at}`);
    if (keys.some((k) => !chimed.current.has(k))) playChime();
    for (const k of keys) chimed.current.add(k);
    setList(fired);
  }, []);

  useEffect(() => {
    void load();
    if (!isTauri()) return;
    const off = listen(ALERTS_CHANGED, () => void load());
    return () => {
      void off.then((f) => f());
    };
  }, [load]);

  // The window opens hidden: drawn, it shows.
  useEffect(() => {
    if (list.length && isTauri()) void api.windowReady();
  }, [list]);

  const current = list[0];
  if (!current) return null;
  const act = (work: () => Promise<unknown>) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full items-end justify-end p-2 select-none">
      <section
        key={current.id}
        data-reminder={current.id}
        aria-live="assertive"
        className="vity-alert-in flex w-full flex-col gap-3 rounded-2xl border border-line bg-white px-4 py-3.5 shadow-[0_12px_32px_-14px_rgba(0,0,0,0.35)]"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.04em] text-muted uppercase">
          <Bell aria-hidden className="size-3" />
          {t("call.reminder")}
          <span className="text-faint">·</span>
          <span className="tabular-nums">{nextTime(current).slice(11, 16)}</span>
          {list.length > 1 && <span className="ml-auto font-medium text-faint normal-case">{t("call.more", { n: list.length - 1 })}</span>}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <b className="font-head text-[18px] leading-tight font-semibold tracking-[-0.015em] break-words">{current.message}</b>
          {current.page_title && (
            <span className="flex min-w-0 items-center gap-1 text-[12px] text-muted">
              <FileText aria-hidden className="size-3 shrink-0" />
              <span className="truncate">{current.page_title}</span>
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            data-reminder-done
            disabled={busy}
            onClick={act(() => alerts.done(current.id))}
            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-ink text-[13px] font-medium text-white transition-colors hover:bg-ink-hover disabled:opacity-60"
          >
            <Check className="size-3.5" strokeWidth={2.4} />
            {t("call.done")}
          </button>
          <button
            type="button"
            data-reminder-later
            disabled={busy}
            onClick={act(() => alerts.snooze(current.id, LATER))}
            className="h-9 flex-1 rounded-xl border border-line bg-white text-[13px] text-ink transition-colors hover:border-line-strong disabled:opacity-60"
          >
            {t("call.later", { n: LATER })}
          </button>
        </div>
      </section>
    </div>
  );
}
