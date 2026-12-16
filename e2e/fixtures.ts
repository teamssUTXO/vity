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
  const spaces = await invoke<{ id: number; name: string }[]>(page, "spaces_list");
  for (const s of spaces.filter((x) => x.name.startsWith("e2e"))) await invoke(page, "space_delete", { id: s.id });
  const pages = await invoke<{ id: number; title: string }[]>(page, "pages_list", { scope: "all" });
  for (const p of pages.filter((x) => x.title.startsWith("e2e"))) await invoke(page, "page_trash", { id: p.id });
  const trash = await invoke<{ id: number; title: string }[]>(page, "trash_list");
  for (const p of trash.filter((x) => x.title.startsWith("e2e"))) await invoke(page, "trash_purge", { id: p.id });
  // One at a time, with the next ones of its series: those go with it.
  for (;;) {
    const sessions = await invoke<{ id: number; title: string }[]>(page, "sessions_list", { from: day(-40), to: day(40) });
    const s = sessions.find((x) => x.title.startsWith("e2e"));
    if (!s) break;
    await invoke(page, "session_delete", { id: s.id, following: true });
  }
  const upcoming = await invoke<{ id: number; message: string }[]>(page, "alerts_list");
  const answered = await invoke<{ alert_id: number | null; message: string }[]>(page, "alerts_recent", { limit: 50 });
  const ids = new Set([
    ...upcoming.filter((a) => a.message.startsWith("e2e")).map((a) => a.id),
    ...answered.filter((a) => a.message.startsWith("e2e") && a.alert_id !== null).map((a) => a.alert_id!),
  ]);
  // Deleting an alert also deletes its answers.
  for (const id of ids) await invoke(page, "alert_delete", { id });
}

/**
 * The windows of a kind on screen: "#alert" (full screen, one per screen) or "#reminder"
 * (the card). They are built hidden and shown once drawn, and a hidden one takes no
 * clicks; the primary screen's alert window stays loaded, hidden, between calls.
 */
export async function shownWindows(page: Page, hash: string) {
  const all = windows(page, hash);
  const shown = await Promise.all(
    all.map((p) =>
      p
        .evaluate(() => {
          const tauri = (window as unknown as {
            __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<boolean>; metadata: { currentWindow: { label: string } } };
          }).__TAURI_INTERNALS__;
          return tauri.invoke("plugin:window|is_visible", { label: tauri.metadata.currentWindow.label });
        })
        .catch(() => false),
    ),
  );
  return all.filter((_, i) => shown[i]);
}

/**
 * A window just shown takes clicks only a moment later (a quarter second or so):
 * clicks an empty corner until one gets through, so the next click counts.
 */
export async function takesClicks(win: Page) {
  await win.evaluate(() => {
    const w = window as { vityTook?: boolean };
    w.vityTook = false;
    document.addEventListener("mousedown", () => (w.vityTook = true), { capture: true, once: true });
  });
  await expect
    .poll(async () => {
      await win.mouse.click(1, 1);
      return win.evaluate(() => (window as { vityTook?: boolean }).vityTook);
    })
    .toBe(true);
}

/** Other windows of the app, which load the same page with a "#…": "#reminder" (the card), "#bar". */
export function windows(page: Page, hash: string) {
  return page
    .context()
    .browser()!
    .contexts()
    .flatMap((c) => c.pages())
    .filter((p) => p.url().endsWith(hash));
}

/** Local time `YYYY-MM-DDTHH:MM`, `minutes` from now. */
export const at = (minutes = 0) => {
  const d = new Date(Date.now() + minutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export type Session = { id: number; title: string; state: string; start: string | null; end: string | null; call_at: string | null };

/** A session as `session_create` takes it; `plan` fills in what a test leaves out. */
type SessionInput = { title: string; day: string; start: string | null; end: string | null; color: string | null; page_ids: number[]; alert_start: boolean; alert_end: boolean };

/** Plans a session: today, at no set time, no colour, no notes, silent, unless said otherwise. */
export function plan<T = Session>(page: Page, input: Partial<SessionInput> & { title: string }, repeat?: { weekdays: number; until: string | null }) {
  const full: SessionInput = { day: day(0), start: null, end: null, color: null, page_ids: [], alert_start: false, alert_end: false, ...input };
  return invoke<T>(page, "session_create", repeat ? { input: full, repeat } : { input: full });
}

/** A new space. */
export const newSpace = (page: Page, name: string) => invoke<{ id: number; name: string }>(page, "space_create", { name });

/** A new note, in the inbox unless a space is given. */
export const newNote = (page: Page, title: string, spaceId: number | null = null) => invoke<{ id: number; title: string }>(page, "page_create", { spaceId, title });

export const test = base.extend<{ app: Page }>({
  // The app's own window, reached over remote debugging (no new browser is launched).
  app: async ({}, use) => {
    const browser = await chromium.connectOverCDP(CDP);
    // Closing only disconnects (the app keeps running) and removes the folder Playwright
    // keeps in %TEMP% for this connection: left open, each test left half a gigabyte there.
    try {
      const page = browser
        .contexts()
        .flatMap((c) => c.pages())
        // The main window: alert and in-progress windows load the same page with a "#…".
        .find((p) => p.url().startsWith(APP) && !p.url().includes("#"));
      if (!page) throw new Error("vity window not found: start it with remote debugging (see README).");
      // Tests use the sidebar: open it, and give the user back their choice afterwards.
      const sidebar = await page.evaluate(() => {
        const was = localStorage.getItem("vity.sidebarOpen");
        localStorage.setItem("vity.sidebarOpen", "1");
        return was;
      });
      await page.reload();
      await page.locator("[data-nav=today]").waitFor();
      await use(page);
      await page.evaluate((was) => {
        if (was === null) localStorage.removeItem("vity.sidebarOpen");
        else localStorage.setItem("vity.sidebarOpen", was);
      }, sidebar);
      await page.reload();
    } finally {
      await browser.close();
    }
  },
});

export { expect };
