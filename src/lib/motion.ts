/**
 * Runs a change inside a View Transition, so what it changes animates from the
 * old look to the new one. `motion` lands on `<html data-vt>` for the styles to
 * pick an animation (see styles.css); `settle` waits that long before the new
 * look is taken, for what renders a moment after the change.
 */
let running: ViewTransition | null = null;

export function transition(motion: string, change: () => void, settle = 0) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A hidden window paints nothing to animate; just apply the change.
  if (!document.startViewTransition || reduced || document.visibilityState !== "visible") return change();
  // A quick second change finishes the running animation instead of queueing behind it.
  running?.skipTransition();
  const root = document.documentElement;
  root.dataset.vt = motion;
  const t = document.startViewTransition(async () => {
    change();
    // A timer, not an animation frame: an occluded window never gets one.
    if (settle) await new Promise((r) => setTimeout(r, settle));
  });
  running = t;
  t.finished
    .catch(() => {})
    .finally(() => {
      if (running === t) {
        running = null;
        delete root.dataset.vt;
      }
    });
  t.ready.catch(() => {});
  t.updateCallbackDone.catch(() => {});
}
