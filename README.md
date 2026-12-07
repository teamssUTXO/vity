# vity

Small Windows app to capture ideas, plan notes by day, get full-screen alerts and pin sticky notes. Drivable by AI over MCP.

- `Alt + Space` shows and hides the window (configurable later in settings).
- Starts with Windows in the installed build and lives in the notification area.
- Local data: `%APPDATA%\vity\vity.db` (development builds use `vity-dev.db`).
- English by default, French available in Settings.

## Development

Requirements: Rust stable (MSVC), Visual Studio Build Tools 2022, Node 20+, pnpm, WebView2.

```powershell
pnpm install
pnpm tauri dev
```

Rust core tests:

```powershell
cd src-tauri; cargo test
```

Windows installer (NSIS):

```powershell
pnpm tauri build
```

## AI assistants (MCP)

`vity.exe --mcp` is an MCP server on stdio over the same database: an AI client
starts it when it needs it, vity does not have to be open. Its tools read and
write notes, spaces, sessions and reminders; the running app shows the changes
at once. Settings › AI assistants gives the exact command, for example:

```powershell
claude mcp add --scope user vity -- "C:\Program Files\vity\vity.exe" --mcp
```

The MCP page (sidebar) shows the last client connected and what it created.

## Stack

Tauri 2 (Rust) · React 19 + TypeScript + Vite · Tailwind CSS 4 · SQLite (rusqlite, WAL).

## Testing

- `cargo test` in `src-tauri`: database and notes logic (planning, carry-over). Runs in CI with `pnpm build` (type check + frontend build), see `.github/workflows/ci.yml`.
- `pnpm e2e` (local only, not in CI): Playwright checks of what unit tests can't see: dragging a note onto a calendar day, how planned notes show, and full-screen alert windows (open, snooze, done). Playwright attaches to the app's WebView2 over remote debugging (no browser download): it starts `pnpm tauri dev` with the debug port itself, or reuses an app already started like this:

  ```powershell
  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222"; pnpm tauri dev
  ```

  Tests only create items named `e2e …` and remove them afterwards.

## Roadmap

1. Shell: window, global hotkey, tray, autostart, SQLite
2. Notepad: spaces, Markdown pages with optional status, next step and tags, search
3. Calendar: notes planned by day, automatic carry-over (can be disabled)
4. Full-screen alerts
5. Always-on-top sticky notes
6. MCP server + skill
7. First-run onboarding: a short animated intro shown once after install. It sets the app up and gets the user using it right away:
   - pick the language (preselected from Windows)
   - try the shortcut live: press it to move to the next screen, or choose another one
   - start with Windows, carry unfinished notes over to the next day
   - create a first space and capture a first idea
   - optionally connect an AI client over MCP
8. Windows installer (NSIS) and release
