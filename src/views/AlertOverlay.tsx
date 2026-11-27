import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowRight, Bell, Clock, FileText } from "lucide-react";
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
 */
export function AlertOverlay() {
  const { t, intl } = useI18n();
  const [items, setItems] = useState<Alert[]>([]);
  const [busy, setBusy] = useState(false);
  const primary = useRef(isPrimary());

  const load = useCallback(async () => setItems(await api.fired()), []);

  useEffect(() => {
    void load();
    if (primary.current) playChime();
    if (!isTauri()) return;
    const off = listen<{ chime: boolean }>(ALERTS_CHANGED, (e) => {
      void load();
      if (e.payload?.chime && primary.current) playChime();
    });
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
    <div className="relative isolate flex h-full items-center justify-center overflow-hidden bg-side px-6 select-none">
      <div aria-hidden className="vity-alert-dots" />
      {current && (
        <div key={current.id} data-alert={current.id} className="vity-alert-in flex w-full max-w-[520px] flex-col gap-3">
          <section className="rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_48px_-24px_rgba(0,0,0,0.18)]">
            <header className="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
              <span className="vity-alert-ring grid size-7 place-items-center rounded-full bg-ink text-white">
                <Bell className="size-3.5" strokeWidth={2} />
              </span>
              <span className="text-[13px] font-medium text-ink">{t("alert.itsTime")}</span>
              <span className="ml-auto flex items-center gap-1.5 text-[13px] text-muted tabular-nums">
                <Clock className="size-3.5" />
                {formatWhen(nextTime(current), intl, words)}
              </span>
            </header>

            <div className="flex flex-col gap-2 px-5 pt-5 pb-6">
              {current.page_title && (
                <button
                  type="button"
                  onClick={() => current.page_id && act(() => api.openPage(current.page_id!))}
                  className="flex w-fit items-center gap-1.5 rounded-md text-[13px] text-muted hover:text-ink"
                >
                  <FileText className="size-3.5" />
                  {current.page_title}
                </button>
              )}
              <h1 className="font-head text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] break-words">
                {current.message}
              </h1>
            </div>

            <footer className="flex flex-wrap items-center gap-2 border-t border-line bg-side/60 px-5 py-3.5">
              <button
                type="button"
                autoFocus={primary.current}
                data-alert-start
                disabled={busy}
                onClick={start}
                className="flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-[14px] font-medium text-white transition-colors hover:bg-ink-hover disabled:opacity-60"
              >
                {t("alert.start")}
                <ArrowRight className="size-4" />
              </button>
              <button
                type="button"
                data-alert-later
                disabled={busy}
                onClick={later}
                className="h-10 rounded-lg border border-line bg-white px-4 text-[14px] text-ink transition-colors hover:border-line-strong disabled:opacity-60"
              >
                {t("alert.later", { n: LATER_MINUTES })}
              </button>
              <button
                type="button"
                data-alert-done
                disabled={busy}
                onClick={done}
                className="ml-auto text-[13px] text-faint underline-offset-4 transition-colors hover:text-muted hover:underline"
              >
                {t("alert.alreadyDone")}
              </button>
            </footer>
          </section>

          {items.length > 1 && (
            <section className="rounded-2xl border border-line bg-white/80 px-5 py-3">
              <p className="pb-1.5 text-xs text-faint">{t("alert.waiting", { n: items.length - 1 })}</p>
              <ul className="flex flex-col gap-1">
                {items.slice(1).map((a) => (
                  <li key={a.id} className="flex items-center gap-3 text-[13px]">
                    <span className="w-28 shrink-0 whitespace-nowrap text-faint tabular-nums">
                      {formatWhen(nextTime(a), intl, words)}
                    </span>
                    <span className="truncate text-muted">{a.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="flex items-center justify-center gap-1.5 text-xs text-faint">
            <kbd>{t("key.enter")}</kbd>
            {t("alert.hint")}
          </p>
        </div>
      )}
    </div>
  );
}
