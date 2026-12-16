import { expect, test } from "vitest";
import { ariaKeys, keyLabels, matches, SHORTCUTS, withKeys } from "./shortcuts";

// Which key presses are which shortcut, and how they are shown: no app needed.

const press = (key: string, more: Partial<KeyboardEvent> = {}) =>
  ({ key, code: "", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...more }) as KeyboardEvent;

test("a shortcut takes its modifiers, no more and no fewer", () => {
  expect(matches(press("k", { ctrlKey: true }), "Ctrl+K")).toBe(true);
  // Caps Lock on.
  expect(matches(press("K", { ctrlKey: true }), "Ctrl+K")).toBe(true);
  expect(matches(press("k"), "Ctrl+K")).toBe(false);
  expect(matches(press("k", { ctrlKey: true, altKey: true }), "Ctrl+K")).toBe(false);
  expect(matches(press("k", { ctrlKey: true, metaKey: true }), "Ctrl+K")).toBe(false);
  expect(matches(press("ArrowLeft", { altKey: true }), "Alt+ArrowLeft")).toBe(true);
  expect(matches(press("ArrowLeft"), "Alt+ArrowLeft")).toBe(false);
  expect(matches(press("n"), "N")).toBe(true);
  expect(matches(press("n", { ctrlKey: true }), "N")).toBe(false);
});

test("a digit goes by the key's place, so Ctrl+1 works on a French keyboard", () => {
  expect(matches(press("&", { ctrlKey: true, code: "Digit1" }), "Ctrl+1")).toBe(true);
  expect(matches(press("1", { ctrlKey: true, code: "Numpad1" }), "Ctrl+1")).toBe(true);
  expect(matches(press("1", { ctrlKey: true, code: "Digit2" }), "Ctrl+1")).toBe(false);
});

test("Shift counts only when the shortcut asks for it", () => {
  // "?" comes with Shift on most layouts.
  expect(matches(press("?", { shiftKey: true }), "?")).toBe(true);
  expect(matches(press("?"), "?")).toBe(true);
  expect(matches(press("N", { shiftKey: true }), "Shift+N")).toBe(true);
  expect(matches(press("n"), "Shift+N")).toBe(false);
});

test("a shortcut shows its keys, arrows as arrows", () => {
  expect(keyLabels("Ctrl+K")).toEqual(["Ctrl", "K"]);
  expect(keyLabels("Alt+ArrowLeft")).toEqual(["Alt", "←"]);
  expect(withKeys("Calendar", "goCalendar")).toBe("Calendar (Ctrl+2)");
  expect(ariaKeys("search")).toBe("Control+K");
});

test("no two shortcuts share their keys", () => {
  const keys = Object.values(SHORTCUTS).map((s) => s.keys.toLowerCase());
  expect(new Set(keys).size).toBe(keys.length);
});
