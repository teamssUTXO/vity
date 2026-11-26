import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import type { AppStatus } from "../lib/api";
import { PageHeader } from "./PageHeader";

function StatusRow({
  label,
  state,
  children,
}: {
  label: string;
  state: "ok" | "warn" | "neutral";
  children: ReactNode;
}) {
  const { t } = useI18n();
  const chip = {
    ok: "bg-ok-bg text-ok",
    warn: "bg-warn-bg text-warn",
    neutral: "bg-soft text-muted",
  }[state];
  const text = { ok: t("status.ok"), warn: t("status.warn"), neutral: t("status.info") }[state];
  return (
    <div className="grid grid-cols-[180px_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-3 last:border-b-0">
      <span className="text-muted">{label}</span>
      <span className="min-w-0 break-words">{children}</span>
      <span className={`rounded-full px-2.5 py-px text-xs font-medium ${chip}`}>{text}</span>
    </div>
  );
}

export function Today({ status }: { status: AppStatus | null }) {
  const { t, rich, shortcut, intl } = useI18n();
  const date = new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(),
  );

  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-8 px-10 py-10">
      <PageHeader eyebrow={date} title={t("today.title")} />

      <section className="rounded-xl border border-line px-5 py-2">
        {status ? (
          <>
            <StatusRow label={t("status.hotkey")} state={status.hotkey.registered ? "ok" : "warn"}>
              {rich(status.hotkey.registered ? "status.hotkeyOk" : "status.hotkeyConflict", {
                key: <kbd>{shortcut(status.hotkey.shortcut)}</kbd>,
              })}
            </StatusRow>
            <StatusRow label={t("status.autostart")} state={status.autostart_enabled ? "ok" : "neutral"}>
              {status.autostart_enabled
                ? t("status.autostartOn")
                : status.dev
                  ? t("status.autostartDev")
                  : t("status.autostartOff")}
            </StatusRow>
            <StatusRow label={t("status.data")} state="neutral">
              <span className="text-[13px] text-muted">{status.db_path}</span>
            </StatusRow>
          </>
        ) : (
          <p className="py-3 text-muted">{t("today.loading")}</p>
        )}
      </section>

      <p className="text-[13px] text-faint">{rich("today.hint", { esc: <kbd>{t("key.esc")}</kbd> })}</p>
    </div>
  );
}
