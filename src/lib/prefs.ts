import { useState } from "react";

/** Expands the "What's inside" modules on Today (collapsed by default). */
export const MODULES_OPEN = "vity.modulesOpen";

/** A yes/no view preference remembered on this machine. */
export function useStoredFlag(key: string) {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const set = (v: boolean) => {
    setValue(v);
    try {
      localStorage.setItem(key, v ? "1" : "0");
    } catch {
      // Storage unavailable: the choice lasts until the window reloads.
    }
  };
  return [value, set] as const;
}
