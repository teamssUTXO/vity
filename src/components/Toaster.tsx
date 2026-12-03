import { useEffect } from "react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { dismissToast, useToast } from "../lib/toast";

const SHOWN_MS = 6000;

/** The toast of the moment, at the bottom of the window; it goes after a few seconds. */
export function Toaster() {
  const { t } = useI18n();
  const bump = useBump();
  const shown = useToast();
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => dismissToast(shown.id), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return (
    <div aria-live="polite" data-toaster className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex justify-center px-6">
      {shown && (
        <div
          key={shown.id}
          data-toast
          className="animate-pop pointer-events-auto flex max-w-[560px] items-center gap-3 rounded-xl bg-ink py-2 pr-2 pl-4 text-[13px] text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,0.45)]"
        >
          <span className="min-w-0 truncate">{shown.label}</span>
          {shown.undo && (
            <button
              type="button"
              data-toast-undo
              onClick={() => {
                const undo = shown.undo!;
                dismissToast(shown.id);
                undo()
                  .catch((e) => console.warn("[vity] undo", e))
                  .finally(bump);
              }}
              className="shrink-0 rounded-md bg-white/10 px-2.5 py-1 font-medium transition-colors hover:bg-white/20"
            >
              {t("toast.undo")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
