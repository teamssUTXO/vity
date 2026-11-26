import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * Calls a Rust command. In a plain browser (`pnpm dev`), an in-memory mock answers
 * instead so the UI can be built and checked without the desktop shell.
 * The mock is only bundled in development.
 */
export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri()) return invoke<T>(cmd, args);
  if (import.meta.env.DEV) {
    const { mockCall } = await import("./mock");
    return mockCall<T>(cmd, args ?? {});
  }
  throw new Error(`Command ${cmd} needs the desktop app`);
}
