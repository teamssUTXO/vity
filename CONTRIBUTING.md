# Contributing to vity

Thanks for your interest. Issues and pull requests are welcome: for a bigger change, open an issue first so we can agree on the shape. For a security problem, see [SECURITY.md](SECURITY.md) instead.

## Set up

Requirements: Windows, Rust stable (MSVC), Visual Studio Build Tools 2022, Node 20.19+ or 22.12+, pnpm, WebView2.

```powershell
pnpm install
pnpm tauri dev
```

A development build keeps its data in `%APPDATA%\vity` (`vity-dev.db`, apart from an installed vity's `vity.db`), or in the folder `VITY_DATA_DIR` names (a full path), for example outside AppData: `$env:VITY_DATA_DIR="D:\vity-dev"; pnpm tauri dev`. An MCP client running the dev build (`src-tauri\target\debug\vity.exe --mcp`) needs the same variable in its `env`. Installed builds ignore it.

## Test

- **`cargo test`** in `src-tauri`: the Rust core (database, notes, sessions, reminders, backups, MCP server).
- **`pnpm test`** (Vitest, a few seconds): frontend logic with no app (the Markdown the editor writes back, the day line, images, session times, shortcuts, table edits).
- **`pnpm build`**: type check of the app and the e2e tests, then the frontend build.
- **`pnpm e2e`** (Playwright, a few minutes, local only): the real app, driven over WebView2 remote debugging. Each run builds and starts a debug app of its own (identifier `app.vity.e2e`, built in `src-tauri\target\e2e`, serving its built frontend itself) on a fresh data folder under `test-results\`, then stops it and deletes the folder. Your dev app and its data are never used, and it can stay open during a run: if the test app reports any other data folder, the run stops before the first test. The first run builds for about two minutes.

CI (`.github/workflows/ci.yml`) runs `pnpm build`, `pnpm test` and `cargo test` on every push and pull request.

## Package

```powershell
pnpm tauri build
```

builds the NSIS installer. Share only the installers the Release workflow builds (`.github/workflows/release.yml`, on a `v*` tag): a local build keeps your Windows user folder in the paths of Rust's error messages.

## Assets

- `pnpm icons` redraws every icon size from `src-tauri\icons\app-icon.svg`.
- `pnpm readme:shots` takes the README's pictures from the e2e test app, filled with a made-up week (it looks best run during the day), then `python scripts/readme_media.py` (Pillow and ffmpeg needed) frames them and builds the demo GIF in `docs\readme\`.
