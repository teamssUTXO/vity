# Security policy

vity and everything in this repository is unaudited code, written and maintained by one person.

## This is a personal project

vity is an open source side project under the MIT license. There is no bug bounty, no reward, no service level and no support commitment. Only the latest release gets fixes.

## Reporting a vulnerability

Report security problems privately through GitHub's private vulnerability reporting on this repository (Security tab > "Report a vulnerability"), not in a public issue or pull request.

Say what you found, which part (the Rust core in `src-tauri/`, the MCP server `vity.exe --mcp`, the frontend in `src/`, the updater, the installer, or the release workflow), and how to reproduce it. A note's Markdown, a backup file, a script or a failing test is ideal.

I read every report and reply on a best-effort basis. Please give me a reasonable chance to respond before you disclose publicly.

## What is most interesting

- **The updater:** a way to make vity install something not signed with the release key, or to reach it from somewhere other than this repository's releases.
- **A note reaching the app:** Markdown, a pasted table or an image that runs script in the window, calls the app's commands, or reads files outside vity's data folder (the `vity-image` scheme included).
- **Files vity reads:** a backup to import that writes outside the data folder, or replaces data before you confirmed.
- **The installer and uninstaller:** removing anything other than vity and, when asked, its own folder `%APPDATA%\vity`.
- **The release workflow:** a way to get the signing key, or to change a release build, from outside the repository.

## Out of scope

- Anyone already able to run code or read files as your Windows user: vity keeps its data unencrypted in your user folder, by design.
- The SmartScreen warning: the installer has no code signing certificate.
- Instructions hidden in a note and followed by your AI assistant: what an assistant does with what it reads is up to the assistant.
- Development builds, including the `VITY_DATA_DIR` variable they honour, and any platform other than Windows.
