import { useEffect, useRef, useState } from "react";
import { CircleArrowUp } from "lucide-react";
import { useI18n } from "../i18n";
import { toast } from "../lib/toast";
import { install, later, useUpdates, type UpdateState } from "../lib/updates";
import { Button, useEscape } from "./ui";

/** "Downloading… 45 %", the share once the size is known. */
export function useProgressText() {
  const { t, intl } = useI18n();
  return (s: Extract<UpdateState, { kind: "installing" }>) => {
    const share = s.total ? new Intl.NumberFormat(intl, { style: "percent" }).format(Math.min(1, s.done / s.total)) : "";
    return t("updates.downloading", { progress: share }).trim();
  };
}

/**
 * The version found: its notes, and a choice. Installing downloads it with its
 * progress shown, then its installer closes vity and starts it again.
 */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { state } = useUpdates();
  const progressText = useProgressText();
  const go = useRef<HTMLButtonElement>(null);
  const installing = state.kind === "installing";
  useEscape(onClose, !installing);
  useEffect(() => go.current?.focus(), []);
  const shown = state.kind === "available" || installing;
  useEffect(() => {
    if (!shown) onClose();
  }, [shown, onClose]);
  if (!shown) return null;

  return (
    <div className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/20 p-6" onMouseDown={() => !installing && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-title"
        data-update-dialog
        onMouseDown={(e) => e.stopPropagation()}
        className="animate-pop flex max-h-[min(560px,80vh)] w-full max-w-[440px] flex-col rounded-2xl bg-white p-5 shadow-[0_20px_60px_rgba(0,0,0,0.15)]"
      >
        <h2 id="update-title" className="font-head text-[17px] font-semibold">
          {t("updates.available", { version: state.version })}
        </h2>
        {state.kind === "available" && state.notes && (
          <p className="mt-2 min-h-0 overflow-y-auto text-muted whitespace-pre-line">{state.notes}</p>
        )}
        {installing && (
          <div className="mt-3 flex flex-col gap-2" role="status">
            <span className="text-[13px] text-muted">{progressText(state)}</span>
            <div className="h-1 overflow-hidden rounded-full bg-soft-2">
              <div
                className="h-full rounded-full bg-ink transition-[width]"
                style={{ width: state.total ? `${Math.min(100, (state.done / state.total) * 100)}%` : "0%" }}
              />
            </div>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button
            disabled={installing}
            onClick={() => {
              later();
              onClose();
            }}
          >
            {t("updates.later")}
          </Button>
          <Button
            ref={go}
            variant="primary"
            disabled={installing}
            onClick={() => install().catch((e) => toast(t("common.failed", { error: String(e) })))}
          >
            {t("updates.install")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * In the title bar, at the right before the window's buttons, once a newer version
 * is found: opens its dialog. "Later" hides it until vity starts again.
 */
export function UpdateButton() {
  const { t } = useI18n();
  const { state, later: hidden } = useUpdates();
  const [open, setOpen] = useState(false);
  return (
    <>
      {(state.kind === "available" || state.kind === "installing") && !hidden && (
        <button
          type="button"
          data-update-button
          onClick={() => setOpen(true)}
          className="mr-3 flex h-6 items-center gap-1.5 rounded-md border border-line bg-white px-2 text-[12px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-soft"
        >
          <CircleArrowUp aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
          {t("updates.available", { version: state.version })}
        </button>
      )}
      {open && <UpdateDialog onClose={() => setOpen(false)} />}
    </>
  );
}
