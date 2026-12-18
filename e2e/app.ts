/**
 * The app the tests run against, started once per run (Playwright's global setup) and
 * stopped after it. It is a dev build of its own, on a fresh data folder of its own: a
 * developer's dev app, their data and their WebView2 profile are never touched, and the
 * two can run side by side.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, type Dirent } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { dirname, join, relative } from "node:path";
import { chromium, type Browser, type FullConfig, type Page } from "@playwright/test";

/** How the tests reach the app, set by the global setup for the test workers. */
const ENV = { cdp: "VITY_E2E_CDP", url: "VITY_E2E_URL", exe: "VITY_E2E_EXE", data: "VITY_DATA_DIR", clock: "VITY_CLOCK_OFFSET_MS" } as const;

/**
 * The time of day a run starts at, whatever the real hour: sessions must end the day
 * they start, and the tests plan some hours ahead. The app, its windows, `vity --mcp`
 * and the tests all take the same shift (see `now`), and the clock keeps ticking.
 */
const RUN_STARTS_AT = "08:00";

/** Milliseconds from the real clock to the run's: today at `VITY_E2E_STARTS_AT` (HH:MM) or RUN_STARTS_AT. */
function shiftToRunStart() {
  const [hours, minutes] = (process.env.VITY_E2E_STARTS_AT ?? RUN_STARTS_AT).split(":").map(Number);
  const start = new Date();
  start.setHours(hours, minutes, 0, 0);
  return start.getTime() - Date.now();
}

/** The time it is for the test app. */
export function now() {
  return new Date(Date.now() + Number(process.env[ENV.clock] ?? 0));
}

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
const BUILD_TIMEOUT = 15 * 60_000;
/** Where a build of the frontend served from the app itself loads its page (Windows). */
const PAGE_URL = "http://tauri.localhost";

export default async function globalSetup(config: FullConfig) {
  // The config file sits at the root of the repository.
  const repo = dirname(config.configFile!);
  const out = config.projects[0].outputDir;
  mkdirSync(out, { recursive: true });
  // Under test-results/, which Playwright empties before each run: a folder a crashed
  // run left behind goes with it.
  const root = mkdtempSync(join(out, "app-"));
  const data = join(root, "data");
  const cdpPort = await freePort();
  const cdp = `http://127.0.0.1:${cdpPort}`;
  const clock = String(shiftToRunStart());
  // Its own build folder: the identifier is built into the binary, and the developer's
  // running dev app holds theirs. The frontend is built once and served by the app (no
  // dev server): a page loads in a few files instead of one per module. Development
  // mode keeps what the tests read in dev only, such as the chime count.
  const target = join(repo, "src-tauri", "target", "e2e");
  const conf = join(root, "tauri.conf.json");
  writeFileSync(
    conf,
    JSON.stringify({
      identifier: IDENTIFIER,
      // Relative to src-tauri: an absolute "C:\…" would be read as a URL. Built here
      // beforehand (buildFrontend), so null drops the usual build command.
      build: { frontendDist: "target/e2e/dist", beforeBuildCommand: null },
    }),
  );

  const logPath = join(out, "app.log");
  const log = openSync(logPath, "w");
  try {
    buildFrontend(repo, join(target, "dist"), log, logPath);
    const build = spawnSync(process.execPath, [join(repo, "node_modules/@tauri-apps/cli/tauri.js"), "build", "--debug", "--no-bundle", "--ci", "--config", conf], {
      cwd: repo,
      stdio: ["ignore", log, log],
      env: { ...process.env, CARGO_TARGET_DIR: target },
      timeout: BUILD_TIMEOUT,
    });
    if (build.status !== 0) throw new Error(`Building the test app failed (exit code ${build.status}), see ${logPath}`);
  } catch (e) {
    closeSync(log);
    rmSync(root, { recursive: true, force: true });
    throw e;
  }
  const exe = join(target, "debug", "vity.exe");
  const child = spawn(exe, [], {
    cwd: repo,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      VITY_DATA_DIR: data,
      [ENV.clock]: clock,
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
    await guard(cdp, PAGE_URL, data, Number(clock));
  } catch (e) {
    stop();
    throw e;
  }
  // `vity --mcp`, started by the tests with this environment, takes the same clock.
  Object.assign(process.env, { [ENV.cdp]: cdp, [ENV.url]: PAGE_URL, [ENV.exe]: exe, [ENV.data]: data, [ENV.clock]: clock });
  return stop;
}

/**
 * Builds the frontend the test app embeds, in development mode (NODE_ENV too: without
 * it a build drops what is dev only, such as the chime count the tests read). The
 * folder is replaced only when the build differs: a new date on the same files would
 * make cargo build the app again.
 */
function buildFrontend(repo: string, dist: string, log: number, logPath: string) {
  const fresh = `${dist}-new`;
  const vite = spawnSync(process.execPath, [join(repo, "node_modules/vite/bin/vite.js"), "build", "--mode", "development", "--emptyOutDir", "--outDir", fresh], {
    cwd: repo,
    stdio: ["ignore", log, log],
    env: { ...process.env, NODE_ENV: "development" },
  });
  if (vite.status !== 0) throw new Error(`Building the test app's frontend failed (exit code ${vite.status}), see ${logPath}`);
  if (sameFiles(fresh, dist)) {
    rmSync(fresh, { recursive: true, force: true });
  } else {
    rmSync(dist, { recursive: true, force: true });
    renameSync(fresh, dist);
  }
}

/** Whether two folders hold the same files with the same bytes. */
function sameFiles(a: string, b: string): boolean {
  if (!existsSync(b)) return false;
  const list = (dir: string) => (readdirSync(dir, { recursive: true, withFileTypes: true }) as Dirent[]).filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name))).sort();
  const [left, right] = [list(a), list(b)];
  return left.length === right.length && left.every((f, i) => f === right[i] && readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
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
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`vity stopped while starting (exit code ${child.exitCode}), see ${logPath}`);
    if (await fetch(`${cdp}/json/version`).then((r) => r.ok, () => false)) return;
    if (Date.now() >= deadline) throw new Error(`vity did not start within a minute, see ${logPath}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** No test runs unless the app keeps its data in the folder made for this run, and tells the run's time. */
async function guard(cdp: string, url: string, data: string, clock: number) {
  const browser = await chromium.connectOverCDP(cdp);
  try {
    const page = await mainWindow(browser, url, 60_000);
    await page.waitForFunction(() => "__TAURI_INTERNALS__" in window);
    const { db_path } = await invoke<{ db_path: string }>(page, "get_app_status");
    const used = dirname(db_path);
    const real = (p: string) => existsSync(p) && realpathSync.native(p).toLowerCase();
    if (!db_path || !real(data) || real(used) !== real(data)) {
      throw new Error(`The test app keeps its data in "${used}", not in this run's folder "${data}": no test runs on data that is not the run's own.`);
    }
    const drift = (await page.evaluate(() => Date.now())) - (Date.now() + clock);
    if (Math.abs(drift) > 5_000) throw new Error(`The test app's clock is ${Math.round(drift / 1000)} s off the run's: it did not take the shift.`);
  } finally {
    await browser.close();
  }
}
