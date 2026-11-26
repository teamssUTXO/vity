# prod-vity

Petite app Windows pour noter ses idées, planifier ses tâches au jour, recevoir des alertes plein écran et épingler des post-its. Pilotable par IA via MCP.

- `Alt + Espace` ouvre et cache la fenêtre (modifiable plus tard dans les paramètres).
- Démarre avec Windows dans la version installée, reste dans la zone de notification.
- Données locales : `%APPDATA%\prod-vity\prod-vity.db` (en développement : `prod-vity-dev.db`).

## Développement

Prérequis : Rust stable (MSVC), Visual Studio Build Tools 2022, Node 20+, pnpm, WebView2.

```powershell
pnpm install
pnpm tauri dev
```

Tests du cœur Rust :

```powershell
cd src-tauri; cargo test
```

Installeur Windows (NSIS) :

```powershell
pnpm tauri build
```

## Stack

Tauri 2 (Rust) · React 19 + TypeScript + Vite · Tailwind CSS 4 · SQLite (rusqlite, WAL).

## Plan

1. Socle : fenêtre, raccourci global, zone de notification, démarrage auto, base SQLite
2. Bloc-notes : espaces, pages, fiches, recherche
3. Calendrier : tâches au jour, report automatique (désactivable)
4. Alertes plein écran
5. Post-its toujours au-dessus
6. Serveur MCP + skill
