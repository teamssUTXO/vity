import { useEffect, useRef, useState } from "react";
import { Keyboard, RotateCcw } from "lucide-react";
import { useI18n } from "../i18n";
import { api, type HotkeyStatus } from "../lib/api";
import { IconButton } from "./ui";

export const DEFAULT_SHORTCUT = "Alt+Space";

const MODIFIERS = new Set(["Control", "Alt", "Shift", "Meta", "OS"]);
const NAMED = /^(F\d{1,2}|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right)|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|Numpad\w+)$/;

/** The key of a press as the backend reads it ("K", "5", "F9", "Space"…), or null. */
function keyOf(code: string) {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return digit[1];
  return NAMED.test(code) ? code : null;
}

/**
 * A press as a shortcut, like "Ctrl+Shift+K": "" while only modifiers are down
 * or the key is one a shortcut can't use, null when no modifier is held.
 */
function accelerator(e: KeyboardEvent): string | null {
  if (MODIFIERS.has(e.key)) return "";
  const key = keyOf(e.code);
  if (!key) return "";
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  return mods.length ? [...mods, key].join("+") : null;
}

/**
 * The show / hide shortcut: click, then press the new keys. While they are typed
 * the old shortcut lets go, so pressing it does not hide the window.
 */
export function ShortcutField({
  hotkey,
  labelId,
  onChange,
}: {
  hotkey: HotkeyStatus | undefined;
  labelId: string;
  onChange: (status: HotkeyStatus) => void;
}) {
  const { t, shortcut } = useI18n();
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = hotkey?.shortcut ?? DEFAULT_SHORTCUT;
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
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return setRecording(false);
      const acc = accelerator(e);
      if (acc === "") return;
      if (acc === null) return setHint(t("settings.shortcutRecordHint"));
      setRecording(false);
      void apply(acc);
    };
    const stop = () => setRecording(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", stop);
      setHint(null);
      // Takes the shortcut back, or the new one when it was just set.
      void api.pauseHotkey(false).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1">
        {current !== DEFAULT_SHORTCUT && !recording && (
          <IconButton label={t("settings.shortcutReset", { key: shortcut(DEFAULT_SHORTCUT) })} onClick={() => void apply(DEFAULT_SHORTCUT)}>
            <RotateCcw />
          </IconButton>
        )}
        <button
          type="button"
          data-shortcut-field
          aria-labelledby={labelId}
          aria-pressed={recording}
          onClick={() => {
            setError(null);
            setRecording((r) => !r);
          }}
          className={`inline-flex h-8 min-w-[132px] items-center justify-center gap-2 rounded-lg border px-3 text-[13px] transition-colors ${
            recording ? "border-ink bg-white text-muted shadow-[0_0_0_3px_var(--color-line)]" : "border-line bg-white text-ink hover:bg-soft"
          }`}
        >
          <Keyboard aria-hidden className="size-[14px] text-faint" />
          {recording ? t("settings.shortcutRecord") : <kbd className="text-[13px]">{shortcut(current)}</kbd>}
        </button>
      </div>
      {(hint || error) && (
        <span role={error ? "alert" : undefined} className={`max-w-[260px] text-right text-[12px] ${error ? "text-warn" : "text-muted"}`}>
          {error ?? hint}
        </span>
      )}
    </div>
  );
}
