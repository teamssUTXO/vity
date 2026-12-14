import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n";
import { GROUPS, SHORTCUTS, keyLabels, type ShortcutId } from "../lib/shortcuts";
import { IconButton, useEscape } from "./ui";

/** A shortcut's keys, one cap each. */
export function Keys({ id, className = "" }: { id: ShortcutId; className?: string }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
      {keyLabels(SHORTCUTS[id].keys).map((k) => (
        <kbd key={k} className="min-w-[22px] text-center">
          {k === "Delete" ? t("key.delete") : k}
        </kbd>
      ))}
    </span>
  );
}

/** Every shortcut, by where it works. Opened with "?", from the search or from the settings' help. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const close = useRef<HTMLButtonElement>(null);
  useEscape(onClose);
  useEffect(() => close.current?.focus(), []);
  const ids = Object.keys(SHORTCUTS) as ShortcutId[];
  return (
    <div className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/10 p-6" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        data-shortcuts
        onMouseDown={(e) => e.stopPropagation()}
        className="animate-pop flex max-h-[min(640px,80vh)] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-[0_24px_64px_rgba(0,0,0,0.14)]"
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-line pr-2 pl-5">
          <h2 id="shortcuts-title" className="font-head text-[15px] font-semibold">
            {t("shortcuts.title")}
          </h2>
          <IconButton ref={close} label={t("common.close")} onClick={onClose}>
            <X />
          </IconButton>
        </header>
        <div className="grid min-h-0 gap-x-8 gap-y-6 overflow-y-auto px-5 py-5 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g.id} className="flex flex-col gap-1">
              <h3 className="pb-1 text-[12px] font-medium text-muted">{t(g.label)}</h3>
              <dl className="flex flex-col">
                {ids
                  .filter((id) => SHORTCUTS[id].group === g.id)
                  .map((id) => (
                    <div key={id} className="flex items-center justify-between gap-4 border-b border-line/60 py-1.5 last:border-0">
                      <dt className="text-[13px]">{t(SHORTCUTS[id].label)}</dt>
                      <dd>
                        <Keys id={id} />
                      </dd>
                    </div>
                  ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
