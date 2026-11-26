import type { Messages } from "./en";

// Typed against the English keys: a missing or extra key fails `tsc`.
export const fr: Messages = {
  "titlebar.minimize": "Réduire",
  "titlebar.maximize": "Agrandir",
  "titlebar.hide": "Cacher (Échap)",

  "nav.today": "Aujourd'hui",
  "nav.calendar": "Calendrier",
  "nav.alerts": "Alertes",
  "nav.mcp": "MCP",
  "nav.settings": "Paramètres",
  "nav.spaces": "Espaces",
  "nav.spacesEmpty": "Tes espaces projets apparaîtront ici.",

  "today.title": "Aujourd'hui",
  "today.loading": "Chargement…",
  "today.hint": "{esc} cache la fenêtre. vity reste dans la zone de notification.",
  "status.ok": "Actif",
  "status.warn": "À vérifier",
  "status.info": "Info",
  "status.hotkey": "Raccourci",
  "status.hotkeyOk": "{key} ouvre et cache vity",
  "status.hotkeyConflict":
    "{key} est déjà utilisé par une autre application. Ferme-la ou choisis un autre raccourci.",
  "status.autostart": "Démarrage avec Windows",
  "status.autostartOn": "vity se lance à l'ouverture de session",
  "status.autostartDev": "S'active dans la version installée",
  "status.autostartOff": "Désactivé",
  "status.data": "Données",

  "upcoming.text": "Cette vue arrive à l'étape {step} du plan.",

  "mcp.badge": "Étape 6",
  "mcp.intro":
    "Le serveur MCP permettra à une IA (Claude, etc.) de piloter vity. Il n'est pas encore actif.",
  "mcp.capture.title": "Créer une fiche",
  "mcp.capture.desc": "Une idée dictée à l'IA devient une fiche rangée dans le bon espace.",
  "mcp.find.title": "Retrouver",
  "mcp.find.desc": "Chercher dans tes projets, fiches et pages.",
  "mcp.plan.title": "Planifier",
  "mcp.plan.desc": "Ajouter une tâche à un jour du calendrier.",
  "mcp.alert.title": "Programmer une alerte",
  "mcp.alert.desc": "Une alerte plein écran à la date voulue.",
  "mcp.footer":
    "La configuration à copier dans ton client IA apparaîtra ici une fois le serveur prêt.",

  "settings.title": "Paramètres",
  "settings.language": "Langue",
  "settings.languageHint": "S'applique à la fenêtre et au menu de la zone de notification.",

  "key.space": "Espace",
  "key.shift": "Maj",
  "key.esc": "Échap",
};
