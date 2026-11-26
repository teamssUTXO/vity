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
  "today.hint": "{esc} hides the window. vity stays in the notification area.",
  "today.nextSteps": "Next steps",
  "today.nextStepsEmpty": "Nothing due today.",
  "today.nextStepsHint": "Give a page a next step with a date and it shows up here on that day.",
  "today.overdue": "Late",
  "today.calendarSoon": "Day tasks and carry-over arrive with the calendar.",
  "today.hotkeyConflict": "{key} is already used by another app, so it can't open vity. Close that app or restart vity.",
  "status.hotkeyConflict":
    "{key} is already used by another app. Close it or pick another shortcut.",

  // Placeholder views
  "upcoming.text": "This view arrives in step {step} of the plan.",

  // MCP
  "mcp.badge": "Step 6",
  "mcp.intro": "The MCP server will let an AI (Claude, etc.) drive vity. It is not active yet.",
  "mcp.capture.title": "Capture an idea",
  "mcp.capture.desc": "An idea you tell the AI becomes a page in your inbox, marked as an idea.",
  "mcp.find.title": "Find",
  "mcp.find.desc": "Search across your spaces and pages.",
  "mcp.plan.title": "Plan",
  "mcp.plan.desc": "Add a task to a day in the calendar.",
  "mcp.alert.title": "Schedule an alert",
  "mcp.alert.desc": "A full-screen alert at the time you want.",
  "mcp.footer": "The config to paste into your AI client will appear here once the server is ready.",

  // Settings
  "settings.title": "Settings",
  "settings.language": "Language",
  "settings.languageHint": "Applies to the window and the tray menu.",
  "settings.tabGeneral": "General",
  "settings.tabAi": "AI assistants",
  "settings.sectionGeneral": "General",
  "settings.sectionShortcut": "Shortcut",
  "settings.sectionStartup": "Startup",
  "settings.sectionData": "Your data",
  "settings.shortcut": "Show and hide vity",
  "settings.shortcutHint": "Works from any app.",
  "settings.shortcutConflict": "Used by another app. Close it and restart vity.",
  "settings.autostart": "Start with Windows",
  "settings.autostartHint": "vity waits in the notification area when you sign in.",
  "settings.autostartDev": "Takes effect in the installed version.",
  "settings.dataFolder": "Data folder",
  "settings.openFolder": "Open folder",
  "settings.version": "Version",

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
  "list.inboxHint": "Pages not filed in a space yet. AI captures land here.",
  "list.newPage": "New page",
  "list.filterAll": "All",
  "list.empty": "Nothing here yet.",
  "list.emptyHint": "Create a page. {key} works from anywhere in the app.",
  "list.trashPage": "Move {title} to the trash",

  // Page statuses
  "pageStatus.idea": "Idea",
  "pageStatus.active": "In progress",
  "pageStatus.paused": "Paused",
  "pageStatus.done": "Done",

  // Page editor
  "page.bodyPlaceholder": "Write anything. The lightbulb above lists the Markdown shortcuts.",
  "page.status": "Status",
  "page.nextStep": "Next step",
  "page.nextStepPlaceholder": "The next concrete action",
  "page.date": "Date",
  "page.tags": "Tags",
  "page.tagsPlaceholder": "Add a tag",
  "page.removeTag": "Remove tag {tag}",
  "page.addStatus": "Status",
  "page.noStatus": "No status",
  "page.addNextStep": "Next step",
  "page.addTag": "Tag",
  "page.properties": "Properties",
  "date.pick": "Pick a date",
  "date.today": "Today",
  "date.tomorrow": "Tomorrow",
  "date.nextWeek": "Next Monday",
  "date.clear": "Clear date",
  "tips.open": "Markdown shortcuts",
  "tips.lines": "At the start of a line",
  "tips.inline": "Around words",
  "tips.h1": "Heading",
  "tips.h2": "Subheading",
  "tips.bullet": "Bullet list",
  "tips.numbered": "Numbered list",
  "tips.task": "Checkbox",
  "tips.quote": "Quote",
  "tips.codeBlock": "Code block",
  "tips.divider": "Divider",
  "tips.bold": "Bold",
  "tips.italic": "Italic",
  "tips.strike": "Strikethrough",
  "tips.code": "Code",
  "tips.footer": "Formatting appears as you type. Backspace right after undoes it.",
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
