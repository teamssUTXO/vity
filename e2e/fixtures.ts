import { spawnSync } from "node:child_process";
import { test as base, chromium, expect, type Page } from "@playwright/test";
import { invoke, mainWindow, now, testApp } from "./app";

export { expect, invoke, now };

/** Local `YYYY-MM-DD`, `offset` days from today. */
export const day = (offset = 0) => {
  const d = now();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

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
  const d = new Date(now().getTime() + minutes * 60_000);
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

/**
 * Moves the page's fake clock on (`page.clock.install()` first) a step at a time until
 * `done` holds: the timers due fire at once, so a test waits no longer than the page
 * takes to draw. CSS animations keep real time.
 */
export async function passTime(page: Page, done: () => Promise<boolean>, step = 1000) {
  await expect
    .poll(async () => {
      if (await done()) return true;
      await page.clock.runFor(step);
      return false;
    }, { intervals: [50] })
    .toBe(true);
}

/** What `vity.exe --mcp` answers these messages, on the test app's data folder. */
export function mcp(messages: object[]): { id?: number; result?: any }[] {
  // Named here, not inherited: without it a dev build falls back to the developer's data.
  const { exe, data } = testApp();
  const input = messages.map((m) => `${JSON.stringify(m)}\n`).join("");
  const run = spawnSync(exe, ["--mcp"], { input, encoding: "utf8", env: { ...process.env, VITY_DATA_DIR: data } });
  if (run.error) throw run.error;
  return run.stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/**
 * Gives the page a clipboard of its own: what the app's Cut and Copy put there, its Paste
 * takes back, and `navigator.clipboard.readText()` tells. The system's clipboard is the
 * developer's, and other programs write to it at any time.
 */
export function ownClipboard(page: Page) {
  return page.evaluate(() => {
    let held = new DataTransfer();
    document.execCommand = (command: string) => {
      if (command !== "copy" && command !== "cut") return false;
      held = new DataTransfer();
      // As the browser does: the editor fills the event's data, and a cut deletes.
      document.activeElement?.dispatchEvent(new ClipboardEvent(command, { clipboardData: held, bubbles: true, cancelable: true }));
      return true;
    };
    Object.defineProperties(navigator.clipboard, {
      read: {
        value: async () => (held.types.length ? [new ClipboardItem(Object.fromEntries(held.types.map((type) => [type, new Blob([held.getData(type)], { type })])))] : []),
      },
      readText: { value: async () => held.getData("text/plain") },
      writeText: {
        value: async (text: string) => {
          held = new DataTransfer();
          held.setData("text/plain", text);
        },
      },
    });
  });
}

/**
 * The app's global shortcut during the tests, rarely taken: a developer's dev app
 * running alongside holds the default one.
 */
const HOTKEY = "Ctrl+Alt+Shift+F10";

/**
 * The known state each test starts from, whatever the tests before left: the guide done,
 * nothing the user makes (spaces, notes, sessions, reminders), the test shortcut. The
 * data is the run's own (see app.ts), so it all goes.
 */
async function reset(page: Page) {
  if ((await invoke(page, "onboarding_get")) !== null) await invoke(page, "onboarding_finish");
  if ((await invoke<{ hotkey: { shortcut: string } }>(page, "get_app_status")).hotkey.shortcut !== HOTKEY) {
    await invoke(page, "set_hotkey", { shortcut: HOTKEY });
  }
  for (const s of await invoke<{ id: number }[]>(page, "spaces_list")) await invoke(page, "space_delete", { id: s.id });
  for (const p of await invoke<{ id: number }[]>(page, "pages_list", { scope: "all" })) await invoke(page, "page_trash", { id: p.id });
  for (const p of await invoke<{ id: number }[]>(page, "trash_list")) await invoke(page, "trash_purge", { id: p.id });
  // A series reaches far ahead: each session goes with the next ones of its series.
  for (;;) {
    const [s] = await invoke<{ id: number }[]>(page, "sessions_list", { from: day(-400), to: day(400) });
    if (!s) break;
    await invoke(page, "session_delete", { id: s.id, following: true });
  }
  const upcoming = await invoke<{ id: number }[]>(page, "alerts_list");
  const answered = await invoke<{ alert_id: number | null }[]>(page, "alerts_recent", { limit: 50 });
  // Deleting a reminder also deletes its answers.
  for (const id of new Set([...upcoming.map((a) => a.id), ...answered.flatMap((a) => (a.alert_id === null ? [] : [a.alert_id]))])) {
    await invoke(page, "alert_delete", { id });
  }
}

export const test = base.extend<{ app: Page }>({
  // The test app's main window, reached over remote debugging (no new browser is launched).
  app: async ({}, use) => {
    const { cdp, url } = testApp();
    const browser = await chromium.connectOverCDP(cdp);
    // Closing only disconnects (the app keeps running) and removes the folder Playwright
    // keeps in %TEMP% for this connection: left open, each test left half a gigabyte there.
    try {
      const page = await mainWindow(browser, url);
      await reset(page);
      // Tests use the sidebar; the page loads again on the state just reset.
      await page.evaluate(() => localStorage.setItem("vity.sidebarOpen", "1"));
      await page.reload();
      await page.locator("[data-nav=today]").waitFor();
      await use(page);
    } finally {
      await browser.close();
    }
  },
});
