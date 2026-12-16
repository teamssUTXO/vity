<p align="center">
  <img src="src-tauri/icons/icon.png" width="104" alt="vity">
</p>

<h1 align="center">vity</h1>

<p align="center">
  <b>Notes, day sessions and reminders for Windows, driven by your AI assistant.</b><br>
  Capture an idea in a second, fit your work into your day, and let vity tell you when to start and when to stop.
</p>

<p align="center">
  <a href="https://github.com/teamssUTXO/vity/releases/latest"><img src="https://img.shields.io/github/v/release/teamssUTXO/vity?style=flat-square&color=0A0A0A&label=release" alt="Latest release"></a>
  <a href="https://github.com/teamssUTXO/vity/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/teamssUTXO/vity/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/MCP-ready-6366F1?style=flat-square" alt="MCP ready">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-16A34A?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#download">Download</a> •
  <a href="#your-ai-assistant-mcp">AI assistant</a> •
  <a href="#privacy">Privacy</a> •
  <a href="CONTRIBUTING.md">Build from source</a> •
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="docs/readme/en/demo.gif" width="100%" alt="vity: the day, the week, a note and the MCP page">
</p>

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Your day at a glance</h3>
      <p>The session under way, what comes next and what is still to fit in. Start, take a break, finish: vity counts the time.</p>
      <img src="docs/readme/en/today.png" alt="Today">
    </td>
    <td width="50%" valign="top">
      <h3>Plan by dragging</h3>
      <p>Draw a session on the week, drop a note on a day, move a block to another hour. Year, month and week views.</p>
      <img src="docs/readme/en/week.png" alt="The week">
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Notes in Markdown</h3>
      <p>Spaces, status and tags, checklists, tables, images. Each note shows the sessions that move it forward.</p>
      <img src="docs/readme/en/note.png" alt="A note">
    </td>
    <td width="50%" valign="top">
      <h3>Reminders you can't miss</h3>
      <p>A soft chime when a session starts, a card in the corner, or the whole screen for what really matters.</p>
      <img src="docs/readme/en/alert.png" alt="An important reminder">
    </td>
  </tr>
</table>

### And also

- **`Alt + Space`** shows vity over any app, or the shortcut you pick.
- **`Ctrl + K`** finds any note by its words and jumps anywhere.
- **Review** of the week: time per space, per hour, how each series held.
- Starts with Windows and waits in the notification area.
- Backups as a zip, images included.
- English and French, picked from Windows.

## Download

Get the installer (`vity_x.y.z_x64-setup.exe`) from the **[latest release](https://github.com/teamssUTXO/vity/releases/latest)**. Windows 10 and 11, no admin rights needed.

> [!NOTE]
> The installer is not code signed yet, so Windows SmartScreen may warn you: click **More info**, then **Run anyway**.

vity looks for new versions on its own and installs them when you say so.

## Your AI assistant (MCP)

<img src="docs/readme/en/mcp.png" alt="The MCP page" width="100%">

vity comes with an [MCP](https://modelcontextprotocol.io) server: Claude, or any assistant that speaks MCP, can write down your ideas, find your notes, plan sessions and set reminders, right where you do. vity does not even have to be open.

**Settings › AI assistants** gives the exact setup for your client. With Claude Code:

```powershell
claude mcp add --scope user vity -- "%LOCALAPPDATA%\vity\vity.exe" --mcp
```

<details>
<summary>The tools your assistant gets</summary>

| Notes | Spaces | Sessions | Reminders |
| :--- | :--- | :--- | :--- |
| `create_note` `read_note` `update_note` `rewrite_note` `search_notes` `list_notes` `trash_note` | `list_spaces` `create_space` | `get_today` `list_sessions` `plan_session` `update_session` `delete_session` | `create_reminder` `list_reminders` `delete_reminder` |

</details>

The MCP page shows the last assistant connected and everything it made.

## Privacy

Everything stays on your PC, in `%APPDATA%\vity`. No account, no cloud, no tracking. The only time vity goes online is to look for updates on GitHub, and you can turn that off in **Settings › Updates**.

## Build from source

Tauri 2 (Rust) · React 19 · TypeScript · Tailwind CSS 4 · SQLite. See **[CONTRIBUTING.md](CONTRIBUTING.md)** to build, test and package it.

## Roadmap

Linux and macOS, sessions past midnight, sticky notes that stay on top.

## License

[MIT](LICENSE.md) © teamssUTXO. Found a security issue? See [SECURITY.md](SECURITY.md).
