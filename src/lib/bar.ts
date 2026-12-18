import { call } from "./call";

/** Where the "in progress" bar appears by default. */
export const BAR_POSITIONS = ["top-center", "top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type BarPosition = (typeof BAR_POSITIONS)[number];
export type BarSide = "left" | "center" | "right";

/** Sent by the backend when the pointer comes over the bar, or leaves it (to the bar, and to the guide). */
export const BAR_HOVER = "bar-hover";

/** Sent by the guide while it points at the bar (true), and once it has gone on (false). */
export const GUIDE_BAR = "guide-bar";
/** Sent by the bar once it listens: the guide, if it points at it, says so again. */
export const GUIDE_BAR_ASK = "guide-bar-ask";

export const bar = {
  enabled: () => call<boolean>("bar_enabled_get"),
  setEnabled: (enabled: boolean) => call<boolean>("bar_enabled_set", { enabled }),
  position: () => call<BarPosition>("bar_position_get"),
  setPosition: (position: BarPosition) => call<BarPosition>("bar_position_set", { position }),
  /** The side of the screen it is on: it widens from there. */
  side: () => call<BarSide>("bar_side"),
  /** After a drag: moves the bar back inside the screen, off the taskbar. */
  fit: () => call<void>("bar_fit"),
};
