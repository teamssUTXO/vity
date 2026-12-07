import { invoke } from "@tauri-apps/api/core";
import type { MessageKey } from "../i18n/en";

/** Who uses vity, to greet them. Both parts may be empty. */
export type Profile = { first_name: string; last_name: string };

/** The getting-started guide's progress (see `onboarding.rs`). */
export const onboarding = {
  /** The step the guide is at, or null once it is over. */
  step: () => invoke<string | null>("onboarding_get"),
  setStep: (step: string) => invoke<void>("onboarding_set", { step }),
  /** Ends it; returns the welcome page to open (left in the inbox the first time), or null once trashed. */
  finish: () => invoke<number | null>("onboarding_finish"),
  profile: () => invoke<Profile>("profile_get"),
  setProfile: (profile: Profile) => invoke<Profile>("profile_set", { profile }),
};

/** "Good morning, {name}", by the hour. */
export function greeting(hour = new Date().getHours()): MessageKey {
  if (hour >= 5 && hour < 12) return "today.helloMorning";
  if (hour >= 12 && hour < 18) return "today.helloAfternoon";
  return "today.helloEvening";
}
