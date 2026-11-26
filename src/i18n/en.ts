// English is the source language: every key must exist here first.
// Placeholders use {name} and are filled by t(key, { name }).
export const en = {
  // Window chrome
  "titlebar.minimize": "Minimize",
  "titlebar.maximize": "Maximize",
  "titlebar.hide": "Hide (Esc)",

  // Navigation
  "nav.today": "Today",
  "nav.calendar": "Calendar",
  "nav.alerts": "Alerts",
  "nav.mcp": "MCP",
  "nav.settings": "Settings",
  "nav.spaces": "Spaces",
  "nav.spacesEmpty": "Your project spaces will show up here.",

  // Today
  "today.title": "Today",
  "today.loading": "Loading…",
  "today.hint": "{esc} hides the window. vity stays in the notification area.",
  "status.ok": "Active",
  "status.warn": "Check",
  "status.info": "Info",
  "status.hotkey": "Shortcut",
  "status.hotkeyOk": "{key} shows and hides vity",
  "status.hotkeyConflict":
    "{key} is already used by another app. Close it or pick another shortcut.",
  "status.autostart": "Start with Windows",
  "status.autostartOn": "vity starts when you sign in",
  "status.autostartDev": "Turns on in the installed version",
  "status.autostartOff": "Off",
  "status.data": "Data",

  // Placeholder views
  "upcoming.text": "This view arrives in step {step} of the plan.",

  // MCP
  "mcp.badge": "Step 6",
  "mcp.intro": "The MCP server will let an AI (Claude, etc.) drive vity. It is not active yet.",
  "mcp.capture.title": "Create an idea card",
  "mcp.capture.desc": "An idea you tell the AI becomes a card filed in the right space.",
  "mcp.find.title": "Find",
  "mcp.find.desc": "Search across your projects, cards and pages.",
  "mcp.plan.title": "Plan",
  "mcp.plan.desc": "Add a task to a day in the calendar.",
  "mcp.alert.title": "Schedule an alert",
  "mcp.alert.desc": "A full-screen alert at the time you want.",
  "mcp.footer": "The config to paste into your AI client will appear here once the server is ready.",

  // Settings
  "settings.title": "Settings",
  "settings.language": "Language",
  "settings.languageHint": "Applies to the window and the tray menu.",

  // Keys
  "key.space": "Space",
  "key.shift": "Shift",
  "key.esc": "Esc",
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;
