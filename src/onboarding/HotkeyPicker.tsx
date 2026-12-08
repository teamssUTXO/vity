import { Check, Keyboard, TriangleAlert } from "lucide-react";
import { DEFAULT_SHORTCUT, useShortcutRecorder } from "../components/ShortcutField";
import { Button } from "../components/ui";
import { useI18n } from "../i18n";
import type { HotkeyStatus } from "../lib/api";
import type { HotkeyPhase } from "./Scenes";

/** Free on most computers, for someone who wants another one without thinking about it. */
const IDEAS = ["Ctrl+Shift+Space", "Alt+Q", "Ctrl+Alt+V"];

/** A shortcut's keys, big. */
function BigKeys({ keys, tone }: { keys: string[]; tone: "ink" | "ok" | "muted" }) {
  const color = tone === "ok" ? "border-ok/40 text-ok" : tone === "muted" ? "border-line-strong text-muted" : "border-line-strong text-ink";
  return (
    <span className="flex items-center gap-2">
      {keys.map((k, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span className="text-[15px] text-faint">+</span>}
          <kbd
            className={`inline-grid h-12 min-w-12 place-items-center rounded-xl border-[1.5px] bg-white px-3.5 font-sans text-[18px] font-semibold shadow-[0_3px_0_var(--color-line-strong)] transition-colors ${color}`}
          >
            {k}
          </kbd>
        </span>
      ))}
    </span>
  );
}

/**
 * The show / hide shortcut for someone new: the keys big, how to try them, and
 * a clear way to pick others (the settings keep their compact field).
 */
export function HotkeyPicker({
  hotkey,
  phase,
  onChange,
}: {
  hotkey: HotkeyStatus | undefined;
  phase: HotkeyPhase;
  onChange: (status: HotkeyStatus) => void;
}) {
  const { t, rich, shortcut } = useI18n();
  const { recording, held, hint, error, start, cancel, apply } = useShortcutRecorder(onChange);
  const label = hotkey?.label ?? DEFAULT_SHORTCUT;
  const free = hotkey?.registered !== false;
  const keys = (acc: string) => shortcut(acc).split(" + ");
  const done = phase === "done";

  return (
    <div className="overflow-hidden rounded-2xl border border-line" data-guide-picker={recording ? "recording" : "idle"}>
      <div className="flex items-center justify-between px-4 pt-3.5">
        <span className="flex items-center gap-2 text-[12.5px] font-medium text-muted">
          <Keyboard aria-hidden className="size-3.5" />
          {t("guide.hotkeyYours")}
        </span>
        {recording ? (
          <Button variant="ghost" className="-mr-2" onClick={cancel}>
            {t("common.cancel")}
          </Button>
        ) : (
          <Button variant="ghost" className="-mr-2" data-shortcut-change onClick={start}>
            {t("guide.hotkeyChangeButton")}
          </Button>
        )}
      </div>

      <div aria-live="polite" className="grid min-h-[112px] place-items-center px-4 py-4">
        {recording ? (
          <div className="flex w-full flex-col items-center gap-2 rounded-xl border-[1.5px] border-dashed border-ink/50 px-4 py-4">
            {held.length ? <BigKeys keys={[...held.flatMap(keys), "…"]} tone="muted" /> : <span className="text-[15px] font-medium">{t("guide.hotkeyRecording")}</span>}
            <span className="text-[12.5px] text-muted">{hint ?? t("guide.hotkeyRecordingHint")}</span>
          </div>
        ) : (
          <BigKeys keys={keys(label)} tone={done ? "ok" : "ink"} />
        )}
      </div>

      {recording ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-soft px-4 py-3">
          <span className="text-[12.5px] text-muted">{t("guide.hotkeyIdeas")}</span>
          {IDEAS.map((acc) => (
            <button
              key={acc}
              type="button"
              data-guide-idea={acc}
              onClick={() => {
                cancel();
                void apply(acc);
              }}
              className="rounded-lg border border-line bg-white px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:border-faint"
            >
              {shortcut(acc)}
            </button>
          ))}
        </div>
      ) : (
        <p
          data-guide-hotkey={phase}
          className={`flex items-start gap-2.5 px-4 py-3 text-[13.5px] transition-colors duration-300 ${
            error || !free ? "bg-warn-bg text-warn" : done ? "bg-ok-bg text-ok" : "bg-soft text-ink"
          }`}
        >
          {error || !free ? (
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          ) : done ? (
            <Check aria-hidden className="animate-pop mt-0.5 size-4 shrink-0" strokeWidth={2.4} />
          ) : (
            <span aria-hidden className="relative mt-[7px] flex size-2 shrink-0">
              <span className="absolute inset-0 animate-ping rounded-full bg-ink/40" />
              <span className="relative size-2 rounded-full bg-ink" />
            </span>
          )}
          <span>
            {error ??
              (!free ? t("settings.shortcutConflict") : done ? t("guide.hotkeyDone") : rich("guide.hotkeyTry", { key: <kbd>{shortcut(label)}</kbd> }))}
          </span>
        </p>
      )}
    </div>
  );
}
