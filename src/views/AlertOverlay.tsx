import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Bell, FileText } from "lucide-react";
import { useI18n } from "../i18n";
import { ALERTS_CHANGED, alerts as api, formatWhen, nextTime, type Alert } from "../lib/alerts";
import { playChime } from "../lib/chime";

const SNOOZES = [5, 10, 30];

/** The primary screen's window ("alert-0") plays the sound and takes the keyboard. */
const isPrimary = () => !isTauri() || getCurrentWindow().label === "alert-0";

/**
 * Full-screen alert, shown on every screen by the backend until each alert on
 * screen is done or snoozed. The first alert is large; others wait below it.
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
      if (e.payload.chime && primary.current) playChime();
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
  const done = () => current && act(() => api.dismiss(current.id));
  const snooze = (m: number) => current && act(() => api.snooze(current.id, m));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") void done();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!current) return <div className="vity-alert-bg h-full" />;
  const words = { today: t("date.today"), tomorrow: t("date.tomorrow") };

  return (
    <div className="vity-alert-bg flex h-full flex-col items-center justify-center px-10 select-none" data-alert={current.id}>
      <div className="vity-alert-in flex w-full max-w-[720px] flex-col items-center gap-8 text-center">
        <span className="vity-alert-ring grid size-16 place-items-center rounded-full bg-ink text-white">
          <Bell className="size-7" strokeWidth={1.8} />
        </span>
        <div className="flex flex-col items-center gap-3">
          <span className="text-[15px] font-medium text-muted tabular-nums">{formatWhen(nextTime(current), intl, words)}</span>
          <h1 className="font-head text-[44px] leading-[1.1] font-semibold tracking-[-0.02em] break-words">
            {current.message}
          </h1>
          {current.page_title && (
            <button
              type="button"
              onClick={() => current.page_id && act(() => api.openPage(current.page_id!).then(() => api.dismiss(current.id)))}
              className="mt-1 flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[14px] text-muted hover:bg-soft hover:text-ink"
            >
              <FileText className="size-4" />
              {current.page_title}
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            autoFocus={primary.current}
            data-alert-done
            disabled={busy}
            onClick={done}
            className="h-12 min-w-[220px] rounded-xl bg-ink px-6 text-[15px] font-medium text-white transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60"
          >
            {current.recurrence ? t("alert.doneRepeat") : t("alert.done")}
          </button>
          <div className="flex items-center gap-1.5">
            <span className="mr-1 text-[13px] text-faint">{t("alert.snooze")}</span>
            {SNOOZES.map((m) => (
              <button
                key={m}
                type="button"
                disabled={busy}
                data-alert-snooze={m}
                onClick={() => snooze(m)}
                className="h-9 rounded-lg border border-line bg-white px-3 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                {t("alert.minutes", { n: m })}
              </button>
            ))}
          </div>
        </div>

        {items.length > 1 && (
          <ul className="flex w-full max-w-[420px] flex-col gap-1 border-t border-line pt-4 text-left">
            <li className="px-1 text-xs text-faint">{t("alert.waiting", { n: items.length - 1 })}</li>
            {items.slice(1).map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-lg px-1 py-1 text-[14px]">
                <span className="w-28 shrink-0 whitespace-nowrap text-faint tabular-nums">{formatWhen(nextTime(a), intl, words)}</span>
                <span className="truncate">{a.message}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-faint">{t("alert.hint")}</p>
      </div>
    </div>
  );
}
