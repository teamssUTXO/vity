import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowRight, Bell, FileText } from "lucide-react";
import { useI18n } from "../i18n";
import { ALERTS_CHANGED, alerts as api, formatWhen, nextTime, type Alert } from "../lib/alerts";
import { playChime } from "../lib/chime";

/** One short delay only, so putting things off stays the exception. */
const LATER_MINUTES = 5;

/** The primary screen's window ("alert-0") plays the sound and takes the keyboard. */
const isPrimary = () => !isTauri() || getCurrentWindow().label === "alert-0";

/**
 * Full-screen alert, shown on every screen by the backend until each alert is
 * started, done or put off. It says "it's time to do this now": the main action is
 * to start; "already done" is a quiet link; the only delay is 5 minutes.
 * One plain screen, no card: dots come in from the edges and fade toward the text.
 */
export function AlertOverlay() {
  const { t, intl } = useI18n();
  const [items, setItems] = useState<Alert[]>([]);
  const [busy, setBusy] = useState(false);
  const primary = useRef(isPrimary());
  // Alerts already chimed for: an alert put off comes back with a new fire time.
  const chimed = useRef(new Set<string>());

  const load = useCallback(async () => {
    const list = await api.fired();
    const keys = list.map((a) => `${a.id}@${a.updated_at}`);
    const fresh = keys.some((k) => !chimed.current.has(k));
    for (const k of keys) chimed.current.add(k);
    // One chime per new alert, however many times this loads (event, StrictMode).
    if (fresh && primary.current) playChime();
    setItems(list);
  }, []);

  useEffect(() => {
    void load();
    if (!isTauri()) return;
    const off = listen(ALERTS_CHANGED, () => void load());
    return () => {
      off.then((f) => f());
    };
  }, [load]);

  const current = items[0];
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      await load();
    } finally {
      setBusy(false);
    }
  };
  const start = () => current && act(() => api.answer(current.id, "start"));
  const done = () => current && act(() => api.answer(current.id, "done"));
  const later = () => current && act(() => api.snooze(current.id, LATER_MINUTES));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") void start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const words = { today: t("date.today"), tomorrow: t("date.tomorrow") };

  return (
    <div className="relative isolate flex h-full items-center justify-center overflow-hidden bg-white px-10 select-none">
      <div aria-hidden className="vity-alert-dots" />
      {current && (
        <div
          key={current.id}
          data-alert={current.id}
          className="vity-alert-in flex w-full max-w-[680px] flex-col items-center gap-12 text-center"
        >
          <div className="flex flex-col items-center gap-6">
            <span className="vity-alert-ring grid size-12 place-items-center rounded-full bg-ink text-white">
              <Bell className="size-5" strokeWidth={1.8} />
            </span>
            <span className="text-[15px] text-muted">
              {t("alert.itsTime")}
              <span className="mx-2 text-faint">·</span>
              <span className="tabular-nums">{formatWhen(nextTime(current), intl, words)}</span>
            </span>
          </div>

          <div className="flex flex-col items-center gap-4">
            {current.page_title && (
              <button
                type="button"
                onClick={() => current.page_id && act(() => api.openPage(current.page_id!))}
                className="flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[14px] text-muted hover:bg-soft hover:text-ink"
              >
                <FileText className="size-4" />
                {current.page_title}
              </button>
            )}
            <h1 className="font-head text-[52px] leading-[1.08] font-semibold tracking-[-0.025em] break-words">
              {current.message}
            </h1>
          </div>

          <div className="flex flex-col items-center gap-5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                autoFocus={primary.current}
                data-alert-start
                disabled={busy}
                onClick={start}
                className="flex h-12 items-center gap-2 rounded-xl bg-ink px-6 text-[15px] font-medium text-white transition-colors hover:bg-ink-hover disabled:opacity-60"
              >
                {t("alert.start")}
                <ArrowRight className="size-4" />
              </button>
              <button
                type="button"
                data-alert-later
                disabled={busy}
                onClick={later}
                className="h-12 rounded-xl border border-line bg-white px-6 text-[15px] text-ink transition-colors hover:border-line-strong disabled:opacity-60"
              >
                {t("alert.later", { n: LATER_MINUTES })}
              </button>
            </div>
            <button
              type="button"
              data-alert-done
              disabled={busy}
              onClick={done}
              className="text-[13px] text-faint underline-offset-4 transition-colors hover:text-muted hover:underline"
            >
              {t("alert.alreadyDone")}
            </button>
          </div>

          {items.length > 1 && (
            <div className="flex flex-col items-center gap-1.5 text-[13px]">
              <span className="text-faint">{t("alert.waiting", { n: items.length - 1 })}</span>
              {items.slice(1).map((a) => (
                <span key={a.id} className="text-muted">
                  <span className="mr-2 text-faint tabular-nums">{formatWhen(nextTime(a), intl, words)}</span>
                  {a.message}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {current && (
        <p className="absolute bottom-8 left-0 flex w-full items-center justify-center gap-1.5 text-xs text-faint">
          <kbd>{t("key.enter")}</kbd>
          {t("alert.hint")}
        </p>
      )}
    </div>
  );
}
