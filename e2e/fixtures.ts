import { test as base, chromium, expect, type Page } from "@playwright/test";

const CDP = "http://127.0.0.1:9222";
const APP = "http://localhost:1420";

/** Local `YYYY-MM-DD`, `offset` days from today. */
export const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

/** Calls a Rust command through the real Tauri bridge of the app. */
export async function invoke<T = unknown>(page: Page, cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(
    ([c, a]) =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } })
        .__TAURI_INTERNALS__.invoke(c as string, a),
    [cmd, args] as const,
  ) as Promise<T>;
}

/** Everything the tests create is named "e2e …" and removed here. */
export async function cleanup(page: Page) {
  const tasks = await invoke<{ id: number; title: string }[]>(page, "tasks_range", { from: "2000-01-01", to: "2099-12-31" });
  for (const t of tasks.filter((x) => x.title.startsWith("e2e"))) await invoke(page, "task_delete", { id: t.id });
  const pages = await invoke<{ id: number; title: string }[]>(page, "pages_list", { scope: "all" });
  for (const p of pages.filter((x) => x.title.startsWith("e2e"))) await invoke(page, "page_trash", { id: p.id });
  const trash = await invoke<{ id: number; title: string }[]>(page, "trash_list");
  for (const p of trash.filter((x) => x.title.startsWith("e2e"))) await invoke(page, "trash_purge", { id: p.id });
}

export const test = base.extend<{ app: Page }>({
  // The app's own window, reached over remote debugging (no new browser is launched).
  app: async ({}, use) => {
    const browser = await chromium.connectOverCDP(CDP);
    const page = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().startsWith(APP));
    if (!page) throw new Error("vity window not found: start it with remote debugging (see README).");
    await page.reload();
    await page.locator("[data-nav=today]").waitFor();
    await use(page);
  },
});

export { expect };
