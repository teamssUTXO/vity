/**
 * The app the tests run against, started once per run (Playwright's global setup) and
 * stopped after it. It is a dev build of its own, on a fresh data folder of its own: a
 * developer's dev app, their data and their WebView2 profile are never touched, and the
 * two can run side by side.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { chromium, type Browser, type FullConfig, type Page } from "@playwright/test";

/** How the tests reach the app, set by the global setup for the test workers. */
const ENV = { cdp: "VITY_E2E_CDP", url: "VITY_E2E_URL", exe: "VITY_E2E_EXE", data: "VITY_DATA_DIR" } as const;

/** The test app's address (remote debugging), page origin, executable and data folder. */
export function testApp() {
  const [cdp, url, exe, data] = [ENV.cdp, ENV.url, ENV.exe, ENV.data].map((name) => process.env[name]);
  if (!cdp || !url || !exe || !data) throw new Error("No test app: run the tests with `pnpm e2e`, which starts one.");
  return { cdp, url, exe, data };
}

/** Calls a Rust command through the real Tauri bridge of the app. */
export async function invoke<T = unknown>(page: Page, cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(
    ([c, a]) =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } })
        .__TAURI_INTERNALS__.invoke(c as string, a),
    [cmd, args] as const,
  ) as Promise<T>;
}

/** The main window: the alert, card and bar windows load the same page with a "#…". */
export async function mainWindow(browser: Browser, url: string, timeout = 0): Promise<Page> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const page = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().startsWith(url) && !p.url().includes("#"));
    if (page) return page;
    if (Date.now() >= deadline) throw new Error(`vity's main window not found at ${url}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Its identifier keeps it apart from a developer's dev app (one instance per identifier). */
const IDENTIFIER = "app.vity.e2e";
/** Building it from scratch, on a first run, takes minutes. */
const START_TIMEOUT = 15 * 60_000;

export default async function globalSetup(config: FullConfig) {
  // The config file sits at the root of the repository.
  const repo = dirname(config.configFile!);
  const out = config.projects[0].outputDir;
  mkdirSync(out, { recursive: true });
  // Under test-results/, which Playwright empties before each run: a folder a crashed
  // run left behind goes with it.
  const root = mkdtempSync(join(out, "app-"));
  const data = join(root, "data");
  const [vitePort, cdpPort] = await Promise.all([freePort(), freePort()]);
  const url = `http://localhost:${vitePort}`;
  const cdp = `http://127.0.0.1:${cdpPort}`;
  // Its own build folder: the identifier and dev URL are built into the binary, and the
  // developer's running dev app holds theirs.
  const target = join(repo, "src-tauri", "target", "e2e");
  const conf = join(root, "tauri.conf.json");
  writeFileSync(conf, JSON.stringify({ identifier: IDENTIFIER, build: { devUrl: url, beforeDevCommand: `pnpm dev --port ${vitePort}` } }));

  const logPath = join(out, "app.log");
  const log = openSync(logPath, "w");
  const child = spawn(process.execPath, [join(repo, "node_modules/@tauri-apps/cli/tauri.js"), "dev", "--no-watch", "--config", conf], {
    cwd: repo,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      CARGO_TARGET_DIR: target,
      VITY_DATA_DIR: data,
      WEBVIEW2_USER_DATA_FOLDER: join(root, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${cdpPort}`,
    },
  });
  closeSync(log);

  const stop = () => {
    // Only the process tree this run started.
    if (child.exitCode === null) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  };
  try {
    await debuggable(cdp, child, logPath);
    await guard(cdp, url, data);
  } catch (e) {
    stop();
    throw e;
  }
  Object.assign(process.env, { [ENV.cdp]: cdp, [ENV.url]: url, [ENV.exe]: join(target, "debug", "vity.exe"), [ENV.data]: data });
  return stop;
}

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer()
      .on("error", reject)
      .listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        server.close(() => resolve(port));
      });
  });
}

/** Waits for the app's remote debugging to answer, or for its start to fail. */
async function debuggable(cdp: string, child: ChildProcess, logPath: string) {
  const deadline = Date.now() + START_TIMEOUT;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`vity stopped while starting (exit code ${child.exitCode}), see ${logPath}`);
    if (await fetch(`${cdp}/json/version`).then((r) => r.ok, () => false)) return;
    if (Date.now() >= deadline) throw new Error(`vity did not start within ${START_TIMEOUT / 60_000} minutes, see ${logPath}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** No test runs unless the app says its data is in the folder made for this run. */
async function guard(cdp: string, url: string, data: string) {
  const browser = await chromium.connectOverCDP(cdp);
  try {
    const page = await mainWindow(browser, url, 60_000);
    await page.waitForFunction(() => "__TAURI_INTERNALS__" in window);
    const { db_path } = await invoke<{ db_path: string }>(page, "get_app_status");
    const used = dirname(db_path);
    const same = (a: string, b: string) => realpathSync.native(a).toLowerCase() === realpathSync.native(b).toLowerCase();
    if (!db_path || !same(used, data)) {
      throw new Error(`The test app keeps its data in "${used}", not in this run's folder "${data}": no test runs on data that is not the run's own.`);
    }
  } finally {
    await browser.close();
  }
}
