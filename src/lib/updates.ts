import { useSyncExternalStore } from "react";
import { check as fetchUpdate, type Update } from "@tauri-apps/plugin-updater";
import { call } from "./call";

/** Where vity stands with its next version. */
export type UpdateState =
  | { kind: "idle" } // not checked yet
  | { kind: "checking" }
  | { kind: "upToDate" }
  | { kind: "available"; version: string; notes: string }
  | { kind: "installing"; version: string; done: number; total: number | null }
  | { kind: "failed"; message: string };

/** `later`: "Later" was picked, the sidebar keeps quiet until the next launch. */
type Snapshot = { state: UpdateState; later: boolean };

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 60 * 60_000;

let snapshot: Snapshot = { state: { kind: "idle" }, later: false };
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

/** Asks the release server for a newer version. Once one is found, it stays found. */
export async function checkNow() {
  const { kind } = snapshot.state;
  if (kind === "checking" || kind === "available" || kind === "installing") return;
  set({ state: { kind: "checking" } });
  try {
    found = await fetchUpdate();
    set({ state: found ? { kind: "available", version: found.version, notes: found.body?.trim() ?? "" } : { kind: "upToDate" } });
  } catch (e) {
    set({ state: { kind: "failed", message: String(e) } });
  }
}

/**
 * Downloads the version found and hands over to its installer, which closes vity,
 * installs and starts it again. Rejects, the state "failed", if it goes wrong.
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
    found = null;
    set({ state: { kind: "failed", message: String(e) } });
    await call("updates_show_next", { show: false }).catch(() => {});
    throw e;
  }
}

/** Hides the sidebar's line until vity starts again. */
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
