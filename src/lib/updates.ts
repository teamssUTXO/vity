import { useSyncExternalStore } from "react";
import { check as fetchUpdate, type Update } from "@tauri-apps/plugin-updater";
import { call } from "./call";

/**
 * Where vity stands with its next version. With none known it is up to date: not
 * looked yet, looked, or the server out of reach (offline is not worth a word).
 * `checking`: a look is under way.
 */
export type UpdateState =
  | { kind: "upToDate"; checking: boolean }
  | { kind: "available"; version: string; notes: string }
  | { kind: "installing"; version: string; done: number; total: number | null };

/** `later`: "Later" was picked, the title bar keeps quiet until the next launch. */
type Snapshot = { state: UpdateState; later: boolean };

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 60 * 60_000;
/** A look that gets no answer: tried this many times, each given this long, a little longer apart each time. */
const TRIES = 3;
const TIMEOUT_MS = 10_000;
const RETRY_MS = 2_000;

let snapshot: Snapshot = { state: { kind: "upToDate", checking: false }, later: false };
// The version found, kept to install it.
let found: Update | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((l) => l());
}

export const useUpdates = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );

/** The saved choice: look for a new version at launch and every 6 hours. */
export const checkEnabled = () => call<boolean>("updates_check_get");
export const setCheckEnabled = (enabled: boolean) => call<boolean>("updates_check_set", { enabled });

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** The newer version on the release server, or null: none, or still no answer after a few tries. */
async function look(): Promise<Update | null> {
  for (let i = 1; ; i++) {
    try {
      return await fetchUpdate({ timeout: TIMEOUT_MS });
    } catch (e) {
      if (i === TRIES) {
        console.warn("[vity] update check", e);
        return null;
      }
      await wait(RETRY_MS * i);
    }
  }
}

/** Asks the release server for a newer version. Once one is found, it stays found. */
export async function checkNow() {
  const { state } = snapshot;
  if (state.kind !== "upToDate" || state.checking) return;
  set({ state: { kind: "upToDate", checking: true } });
  found = await look();
  set({
    state: found
      ? { kind: "available", version: found.version, notes: found.body?.trim() ?? "" }
      : { kind: "upToDate", checking: false },
  });
}

// The end-to-end tests look as an installed build does at launch: a dev build never looks by itself.
if (import.meta.env.DEV) (window as { vityCheckNow?: typeof checkNow }).vityCheckNow = checkNow;

/**
 * Downloads the version found and hands over to its installer, which closes vity,
 * installs and starts it again. If it goes wrong, the version stays found (to try
 * again) and this rejects, for the caller to say so.
 */
export async function install() {
  const { state } = snapshot;
  if (state.kind !== "available" || !found) return;
  const update = found;
  const progress = { kind: "installing" as const, version: state.version, done: 0, total: null as number | null };
  set({ state: { ...progress } });
  try {
    await call("updates_show_next", { show: true });
    await update.downloadAndInstall((e) => {
      if (e.event === "Started") progress.total = e.data.contentLength ?? null;
      if (e.event === "Progress") progress.done += e.data.chunkLength;
      set({ state: { ...progress } });
    });
  } catch (e) {
    set({ state });
    await call("updates_show_next", { show: false }).catch(() => {});
    throw e;
  }
}

/** Hides the title bar's button until vity starts again. */
export const later = () => set({ later: true });

/** Looks 30 s after launch, then every 6 hours, while the setting is on. Returns the stop. */
export function watchUpdates() {
  const tick = () => {
    checkEnabled()
      .then((on) => (on ? checkNow() : undefined))
      .catch(() => {});
  };
  const first = window.setTimeout(tick, FIRST_CHECK_MS);
  const every = window.setInterval(tick, CHECK_EVERY_MS);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(every);
  };
}
