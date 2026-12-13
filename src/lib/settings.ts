import { useEffect, useState } from "react";
import { api } from "./api";
import { bar } from "./bar";
import { notes } from "./notes";
import { useBump } from "./data";
import { sessions } from "./sessions";
import { checkEnabled, setCheckEnabled } from "./updates";

/**
 * A saved setting: its value (null while it loads, or when it can't be read) and a
 * change that shows at once, then takes what was saved, or goes back if saving fails.
 */
function useSetting<T>(load: () => Promise<T>, save: (value: T) => Promise<T>, saved?: () => void) {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    load().then(setValue).catch(() => setValue(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const change = async (next: T) => {
    const before = value;
    setValue(next);
    try {
      setValue(await save(next));
      saved?.();
    } catch {
      setValue(before);
    }
  };
  return [value, change] as const;
}

/** "Start with Windows": the saved choice, which the installed build applies. */
export const useAutostart = () => useSetting(api.getAutostart, api.setAutostart);

/** Undone sessions of past days move to today; turning it on applies right away. */
export function useCarryOver() {
  const bump = useBump();
  return useSetting(sessions.carryOverEnabled, sessions.setCarryOver, bump);
}

/** The "in progress" bar shown while a session runs. */
export const useBarEnabled = () => useSetting(bar.enabled, bar.setEnabled);

export const useBarPosition = () => useSetting(bar.position, bar.setPosition);

/** Minutes on a break before "still on a break?" rings; 0 never. */
export const usePauseReminder = () => useSetting(sessions.pauseReminder, sessions.setPauseReminder);

/** Look for a new version at launch and every 6 hours. */
export const useCheckUpdates = () => useSetting(checkEnabled, setCheckEnabled);

/** Days a note stays in the trash before it is deleted for good; 0 never. */
export const useTrashDays = () => useSetting(notes.trashDays, notes.setTrashDays);
