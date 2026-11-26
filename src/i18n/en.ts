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

  // Common
  "common.cancel": "Cancel",
  "common.delete": "Delete",
  "common.restore": "Restore",
  "common.untitled": "Untitled",
  "common.justNow": "just now",
  "common.pagesOne": "1 page",
  "common.pagesOther": "{count} pages",

  // Spaces (sidebar)
  "nav.inbox": "Inbox",
  "nav.trash": "Trash",
  "nav.search": "Search",
  "nav.newSpace": "New space",
  "nav.spaceNamePlaceholder": "Space name",
  "space.options": "Options for {name}",
  "space.rename": "Rename",
  "space.delete": "Delete space",
  "space.deleteTitle": "Delete “{name}”?",
  "space.deleteBody": "Its pages move to the trash. You can restore them from there.",

  // Page lists
  "list.inboxHint": "Notes and ideas not filed in a space yet. AI captures land here.",
  "list.newNote": "New note",
  "list.newCard": "New card",
  "list.filterAll": "All",
  "list.filterNotes": "Notes",
  "list.filterCards": "Cards",
  "list.empty": "Nothing here yet.",
  "list.emptyHint": "Create a note or a card. {key} works from anywhere in the app.",
  "list.trashPage": "Move {title} to the trash",

  // Kinds and card statuses
  "kind.note": "Note",
  "kind.card": "Card",
  "cardStatus.idea": "Idea",
  "cardStatus.active": "In progress",
  "cardStatus.paused": "Paused",
  "cardStatus.done": "Done",

  // Page editor
  "page.bodyPlaceholder": "Write anything. Markdown works: # heading, - list, [ ] checkbox.",
  "page.status": "Status",
  "page.nextStep": "Next step",
  "page.nextStepPlaceholder": "The next concrete action",
  "page.date": "Date",
  "page.tags": "Tags",
  "page.tagsPlaceholder": "Add a tag",
  "page.removeTag": "Remove tag {tag}",
  "page.toCard": "Turn into card",
  "page.toNote": "Turn into note",
  "page.moveTo": "Move to",
  "page.trash": "Move to trash",
  "page.saving": "Saving…",
  "page.saved": "Saved",
  "page.saveFailed": "Not saved: {error}",
  "page.notFound": "This page no longer exists.",
  "page.back": "Back",
  "page.more": "More actions",

  // Command palette
  "palette.placeholder": "Search pages or jump to…",
  "palette.label": "Search and commands",
  "palette.pages": "Pages",
  "palette.recent": "Recent",
  "palette.actions": "Actions",
  "palette.go": "Go to",
  "palette.noResults": "No results for “{query}”",
  "palette.hint": "{enter} open · {arrows} move · {esc} close",

  // Trash
  "trash.hint": "Pages stay here until you delete them for good.",
  "trash.empty": "The trash is empty.",
  "trash.emptyAll": "Empty trash",
  "trash.emptyTitle": "Empty the trash?",
  "trash.emptyBody": "Every page in the trash will be deleted for good. This can't be undone.",
  "trash.deleteForever": "Delete forever",
  "trash.deleteTitle": "Delete “{title}” for good?",
  "trash.deleteBody": "This can't be undone.",
  "trash.deletedAgo": "Deleted {ago}",

  // Keys
  "key.space": "Space",
  "key.shift": "Shift",
  "key.esc": "Esc",
  "key.enter": "Enter",
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;
