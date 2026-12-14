import { useEffect, useRef } from "react";
import type { MessageKey } from "../i18n/en";

type Group = "anywhere" | "goTo" | "page" | "calendar";
type Shortcut = { keys: string; label: MessageKey; group: Group };

/**
 * Every keyboard shortcut of the app, in one place: what the handlers match, what
 * the help lists and what tooltips show. `keys` is "Ctrl+K", "Alt+ArrowLeft", "N"…
 *
 * Keys with Ctrl or Alt work anywhere, even while typing. A single key never
 * fires while typing, in a menu or list, or under a modal: there it types.
 */
export const SHORTCUTS = {
  search: { keys: "Ctrl+K", label: "shortcuts.search", group: "anywhere" },
  newNote: { keys: "Ctrl+N", label: "list.newPage", group: "anywhere" },
  back: { keys: "Alt+ArrowLeft", label: "page.back", group: "anywhere" },
  help: { keys: "?", label: "shortcuts.help", group: "anywhere" },
  goToday: { keys: "Ctrl+1", label: "nav.today", group: "goTo" },
  goCalendar: { keys: "Ctrl+2", label: "nav.calendar", group: "goTo" },
  goAlerts: { keys: "Ctrl+3", label: "nav.alerts", group: "goTo" },
  goReview: { keys: "Ctrl+4", label: "nav.review", group: "goTo" },
  goInbox: { keys: "Ctrl+5", label: "nav.inbox", group: "goTo" },
  goSettings: { keys: "Ctrl+,", label: "nav.settings", group: "goTo" },
  add: { keys: "N", label: "shortcuts.add", group: "page" },
  /** Handled by the session open in its card or panel (see useSessionDraft), outside a field. */
  deleteSession: { keys: "Delete", label: "shortcuts.deleteSession", group: "page" },
  calToday: { keys: "T", label: "calendar.today", group: "calendar" },
  calPrev: { keys: "ArrowLeft", label: "calendar.prev", group: "calendar" },
  calNext: { keys: "ArrowRight", label: "calendar.next", group: "calendar" },
  calYear: { keys: "Y", label: "calendar.viewYear", group: "calendar" },
  calMonth: { keys: "M", label: "calendar.viewMonth", group: "calendar" },
  calWeek: { keys: "W", label: "calendar.viewWeek", group: "calendar" },
} as const satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;
export const GROUPS: { id: Group; label: MessageKey }[] = [
  { id: "anywhere", label: "shortcuts.anywhere" },
  { id: "goTo", label: "palette.go" },
  { id: "page", label: "shortcuts.page" },
  { id: "calendar", label: "shortcuts.periods" },
];

const parts = (keys: string) => {
  const all = keys.split("+");
  return { mods: all.slice(0, -1), key: all[all.length - 1] };
};

/** Whether a key press is this shortcut. Digits go by the key's place, so Ctrl+1 works on any layout. */
export function matches(e: KeyboardEvent, keys: string) {
  const { mods, key } = parts(keys);
  if (e.ctrlKey !== mods.includes("Ctrl") || e.altKey !== mods.includes("Alt") || e.metaKey) return false;
  if (/^\d$/.test(key)) return e.code === `Digit${key}` || e.code === `Numpad${key}`;
  // "?" and others come with Shift on some layouts: Shift only counts when asked for.
  if (mods.includes("Shift") && !e.shiftKey) return false;
  return key.length === 1 ? e.key.toLowerCase() === key.toLowerCase() : e.key === key;
}

/**
 * Where a single key does something else: typing in a field, a menu or list, a
 * box that uses its own keys (`data-own-keys`), or anything under a modal.
 */
function typing(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  if (el?.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=listbox], [role=dialog], [data-own-keys]")) return true;
  return !!document.querySelector("[aria-modal=true]");
}

/** The keys to show: "Ctrl", "K"; arrows as arrows. */
export function keyLabels(keys: string) {
  const { mods, key } = parts(keys);
  const shown: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
  return [...mods, shown[key] ?? key];
}

/** For `aria-keyshortcuts`: "Control+K". */
export const ariaKeys = (id: ShortcutId) => SHORTCUTS[id].keys.replace("Ctrl", "Control");

/** A tooltip with its shortcut: "Calendar (Ctrl+2)". */
export const withKeys = (label: string, id: ShortcutId) => `${label} (${keyLabels(SHORTCUTS[id].keys).join("+")})`;

/**
 * Runs the handlers of these shortcuts while `active`. Listens in the capture
 * phase, so Ctrl and Alt shortcuts win over fields; one handled is not typed.
 */
export function useShortcuts(handlers: Partial<Record<ShortcutId, () => void>>, active = true) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      for (const [id, run] of Object.entries(ref.current) as [ShortcutId, () => void][]) {
        const { keys } = SHORTCUTS[id];
        if (!matches(e, keys)) continue;
        if (!/Ctrl|Alt/.test(keys) && typing(e)) return;
        e.preventDefault();
        run();
        return;
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);
}
