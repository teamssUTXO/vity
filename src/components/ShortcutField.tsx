import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useI18n } from "../i18n";
import { api, type HotkeyStatus } from "../lib/api";
import { Button } from "./ui";

export const DEFAULT_SHORTCUT = "Alt+Space";

const MODIFIERS = new Set(["Control", "Alt", "Shift", "Meta", "OS", "AltGraph"]);

/** Windows key codes of the keys a shortcut can use, by the name the backend reads. */
const NAMED: Record<number, string> = {
  8: "Backspace",
  9: "Tab",
  13: "Enter",
  32: "Space",
  33: "PageUp",
  34: "PageDown",
  35: "End",
  36: "Home",
  37: "ArrowLeft",
  38: "ArrowUp",
  39: "ArrowRight",
  40: "ArrowDown",
  45: "Insert",
  46: "Delete",
  186: "Semicolon",
  187: "Equal",
  188: "Comma",
  189: "Minus",
  190: "Period",
  191: "Slash",
  192: "Backquote",
  219: "BracketLeft",
  220: "Backslash",
  221: "BracketRight",
  222: "Quote",
  226: "IntlBackslash",
};

/**
 * The key of a press as the backend reads it ("K", "5", "F9", "Quote"…), or null.
 * By its Windows key code, which follows the layout like the shortcut will: on
 * AZERTY, A is A, and ² is the key Windows calls "Quote" there.
 */
function keyOf(e: KeyboardEvent) {
  const k = e.keyCode;
  if (k >= 65 && k <= 90) return String.fromCharCode(k);
  if (k >= 48 && k <= 57) return String.fromCharCode(k);
  if (k >= 112 && k <= 135) return `F${k - 111}`;
  if (k >= 96 && k <= 105) return `Numpad${k - 96}`;
  return NAMED[k] ?? null;
}

const modifiersOf = (e: KeyboardEvent) =>
  [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter((m): m is string => !!m);

/**
 * A press as a shortcut, like "Ctrl+Shift+K": "" while only modifiers are down
 * or the key is one a shortcut can't use, null when no modifier is held.
 */
function accelerator(e: KeyboardEvent): string | null {
  if (MODIFIERS.has(e.key)) return "";
  const key = keyOf(e);
  if (!key) return "";
  const mods = modifiersOf(e);
  return mods.length ? [...mods, key].join("+") : null;
}

/** Each key of a shortcut as a key cap. */
export function Keys({ accelerator }: { accelerator: string }) {
  const { shortcut } = useI18n();
  return (
    <span className="flex items-center gap-1">
      {shortcut(accelerator)
        .split(" + ")
        .map((k, i) => (
          <kbd
            key={i}
            className="inline-grid h-7 min-w-7 place-items-center rounded-md border border-line-strong bg-white px-2 font-sans text-[13px] font-medium text-ink shadow-[0_1.5px_0_var(--color-line-strong)]"
          >
            {k}
          </kbd>
        ))}
    </span>
  );
}

/**
 * Records a new show / hide shortcut: once started, the next keys pressed become
 * it. While they are typed the old shortcut lets go, so pressing it does not
 * hide the window. `held` is what is down so far.
 */
export function useShortcutRecorder(onChange: (status: HotkeyStatus) => void) {
  const { t, shortcut } = useI18n();
  const [recording, setRecording] = useState(false);
  const [held, setHeld] = useState<string[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;

  const apply = async (acc: string) => {
    try {
      changed.current(await api.setHotkey(acc));
      setError(null);
    } catch {
      setError(t("settings.shortcutFailed", { key: shortcut(acc) }));
    }
  };

  useEffect(() => {
    if (!recording) return;
    void api.pauseHotkey(true).catch(() => {});
    // Nothing keeps the focus: a key let go (Space, Enter) must not press a button.
    (document.activeElement as HTMLElement | null)?.blur();
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && !modifiersOf(e).length) return setRecording(false);
      setHeld(modifiersOf(e));
      const acc = accelerator(e);
      if (acc === "") return;
      if (acc === null) return setHint(t("settings.shortcutRecordHint"));
      // Shown as typed until the backend says how it reads it.
      setHeld(acc.split("+"));
      setRecording(false);
      void apply(acc);
    };
    const onUp = (e: KeyboardEvent) => {
      e.preventDefault();
      setHeld(modifiersOf(e));
    };
    const stop = () => setRecording(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onUp, true);
      window.removeEventListener("blur", stop);
      setHint(null);
      setHeld([]);
      // Takes the shortcut back, or the new one when it was just set.
      void api.pauseHotkey(false).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  return {
    recording,
    held,
    hint,
    error,
    start: () => {
      setError(null);
      setRecording(true);
    },
    cancel: () => setRecording(false),
    apply,
  };
}

/** The show / hide shortcut, as key caps, and "Change" (see useShortcutRecorder). */
export function ShortcutField({
  hotkey,
  labelId,
  onChange,
}: {
  hotkey: HotkeyStatus | undefined;
  labelId: string;
  onChange: (status: HotkeyStatus) => void;
}) {
  const { t } = useI18n();
  const { recording, held, hint, error, start, cancel, apply } = useShortcutRecorder(onChange);
  const current = hotkey?.shortcut ?? DEFAULT_SHORTCUT;
  const shown = hotkey?.label ?? current;

  return (
    <div className="flex flex-col items-end gap-1.5" data-shortcut-field={recording ? "recording" : "idle"}>
      <div className="flex items-center gap-2">
        {recording ? (
          <span
            aria-live="polite"
            className="flex h-8 min-w-[180px] items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed border-ink px-3 text-[13px] text-muted"
          >
            {held.length ? <Keys accelerator={`${held.join("+")}+…`} /> : t("settings.shortcutRecord")}
          </span>
        ) : (
          <Keys accelerator={shown} />
        )}
        <span aria-hidden className="mx-1 h-5 w-px bg-line-strong" />
        {recording ? (
          <Button onClick={cancel}>{t("common.cancel")}</Button>
        ) : (
          <Button
            data-shortcut-change
            aria-describedby={labelId}
            onClick={start}
          >
            {t("settings.shortcutChange")}
          </Button>
        )}
      </div>
      {/* Back to the default, as a quiet link under the keys. */}
      {!recording && current !== DEFAULT_SHORTCUT && (
        <button
          type="button"
          data-shortcut-reset
          onClick={() => void apply(DEFAULT_SHORTCUT)}
          className="flex items-center gap-1 rounded px-1 text-[12px] text-muted transition-colors hover:text-ink"
        >
          <RotateCcw aria-hidden className="size-3" />
          {t("settings.shortcutReset")}
        </button>
      )}
      {(hint || error) && (
        <span role={error ? "alert" : undefined} className={`max-w-[280px] text-right text-[12px] ${error ? "text-warn" : "text-muted"}`}>
          {error ?? hint}
        </span>
      )}
    </div>
  );
}
