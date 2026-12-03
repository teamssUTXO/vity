import { useSyncExternalStore } from "react";

/** A short word on what just happened, with a way to undo it when there is one. */
export type Toast = { id: number; label: string; undo?: () => Promise<unknown> };

let current: Toast | null = null;
let last = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Shows `label` (replacing the one shown); `undo` puts things back. */
export function toast(label: string, undo?: () => Promise<unknown>) {
  current = { id: ++last, label, undo };
  emit();
}

export function dismissToast(id: number) {
  if (current?.id !== id) return;
  current = null;
  emit();
}

export const useToast = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
