# vity

Capture an idea in a second, fit your work into your day, and let vity tell you when to start and when to stop. Notes, sessions and reminders for Windows, driven by your AI assistant over MCP. Everything stays on your PC.

- `Alt + Space` (or the shortcut you pick) shows vity over any app.
- Starts with Windows and lives in the notification area.
- Looks for new versions and installs them when you say so. That is the only time vity goes online, and you can turn it off in Settings › Updates.
- Local data: `%APPDATA%\vity\vity.db` (development builds use `vity-dev.db`).
- English and French, picked from Windows at first launch.

## Development

Requirements: Rust stable (MSVC), Visual Studio Build Tools 2022, Node 20+, pnpm, WebView2.

```powershell
pnpm install
pnpm tauri dev
```

A development build keeps its data in `%APPDATA%\vity`, or in the folder `VITY_DATA_DIR` names (a full path), for example outside AppData: `$env:VITY_DATA_DIR="D:\vity-dev"; pnpm tauri dev`. An MCP client running the dev build (`src-tauri\target\debug\vity.exe --mcp`) needs the same variable in its `env`. Installed builds ignore it.

`pnpm icons` redraws every icon size from `src-tauri\icons\app-icon.svg`.

Rust core tests:

```powershell
cd src-tauri; cargo test
```

Windows installer (NSIS):

```powershell
pnpm tauri build
```

Share only the installers the Release workflow builds (`.github/workflows/release.yml`): a local build keeps your Windows user folder in the paths of Rust's error messages.

## AI assistants (MCP)

`vity.exe --mcp` is an MCP server on stdio over the same database: an AI client
starts it when it needs it, vity does not have to be open. Its tools read and
write notes, spaces, sessions and reminders; the running app shows the changes
at once. Settings › AI assistants gives the exact command, for example:

```powershell
claude mcp add --scope user vity -- "%LOCALAPPDATA%\vity\vity.exe" --mcp
```

The MCP page (sidebar) shows the last client connected and what it created.

## Stack

Tauri 2 (Rust) · React 19 + TypeScript + Vite · Tailwind CSS 4 · SQLite (rusqlite, WAL).

## Testing

- `cargo test` in `src-tauri` covers the Rust core: database, notes, sessions, reminders, backups, MCP server. Runs in CI with `pnpm build` (type check of the app and e2e, then frontend build), see `.github/workflows/ci.yml`.
- `pnpm test` (Vitest, a second or two): frontend logic with no app, the Markdown the editor writes back, the words under Today's greeting, how an image is read and kept. Runs in CI too.
- `pnpm e2e` (local only, not in CI): Playwright checks of what unit tests can't see: dragging a note onto a calendar day, how planned notes show, and full-screen alert windows (open, snooze, done). Each run builds and starts a debug app of its own (identifier `app.vity.e2e`, built in `src-tauri\target\e2e`, serving its frontend itself: no Vite server, a page loads in a few files) on a fresh data folder under `test-results\`, attaches to its WebView2 over remote debugging (no browser download), then stops it and deletes the folder. Your dev app and its data are never used, and it can stay open during a run; if the test app reports any other data folder, the run stops before the first test. The first run builds for about two minutes, later ones start in about twenty seconds.

## What's in it

- Notes: Markdown pages in spaces or the inbox, status and tags, tables and images, search, trash.
- Day planning: sessions at set times or "to fit in", drag and drop, week and month views, carry-over of missed work.
- Rings at a session's start and end, reminders as a corner card or over the whole screen.
- Review of the time spent, and a getting-started guide.
- MCP server: your AI assistant reads and writes your notes, sessions and reminders.
- Backup: export and import as a zip, with images.
- Windows installer with updates from GitHub Releases.

## Later

Linux and macOS, sessions past midnight, always-on-top sticky notes.

## License

MIT, see [LICENSE.md](LICENSE.md).
