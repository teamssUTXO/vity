<p align="center">
  <img src="src-tauri/icons/icon.png" width="104" alt="vity">
</p>

<h1 align="center">vity</h1>

<p align="center">
  <b>Notes, sessions de travail et rappels pour Windows, pilotés par ton assistant IA.</b><br>
  Note une idée en une seconde, case ton travail dans ta journée, et laisse vity te dire quand commencer et quand t'arrêter.
</p>

<p align="center">
  <a href="https://github.com/teamssUTXO/vity/releases/latest"><img src="https://img.shields.io/github/v/release/teamssUTXO/vity?style=flat-square&color=0A0A0A&label=version" alt="Dernière version"></a>
  <a href="https://github.com/teamssUTXO/vity/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/teamssUTXO/vity/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square" alt="Windows 10 et 11">
  <img src="https://img.shields.io/badge/MCP-compatible-6366F1?style=flat-square" alt="Compatible MCP">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/licence-MIT-16A34A?style=flat-square" alt="Licence MIT"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Français</b>
</p>

<p align="center">
  <a href="#fonctionnalités">Fonctionnalités</a> •
  <a href="#télécharger">Télécharger</a> •
  <a href="#ton-assistant-ia-mcp">Assistant IA</a> •
  <a href="#confidentialité">Confidentialité</a> •
  <a href="CONTRIBUTING.md">Compiler</a> •
  <a href="#licence">Licence</a>
</p>

<p align="center">
  <img src="docs/readme/fr/demo.gif" width="100%" alt="vity : la journée, la semaine, une note et la page MCP">
</p>

## Fonctionnalités

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Ta journée d'un coup d'œil</h3>
      <p>La session en cours, ce qui vient ensuite et ce qui reste à caser. Démarre, fais une pause, termine : vity compte le temps.</p>
      <img src="docs/readme/fr/today.png" alt="Aujourd'hui">
    </td>
    <td width="50%" valign="top">
      <h3>Planifie en glissant</h3>
      <p>Trace une session sur la semaine, dépose une note sur un jour, déplace un bloc à une autre heure. Vues année, mois et semaine.</p>
      <img src="docs/readme/fr/week.png" alt="La semaine">
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Des notes en Markdown</h3>
      <p>Espaces, statut et tags, listes à cocher, tableaux, images. Chaque note montre les sessions qui la font avancer.</p>
      <img src="docs/readme/fr/note.png" alt="Une note">
    </td>
    <td width="50%" valign="top">
      <h3>Des rappels impossibles à rater</h3>
      <p>Un carillon doux quand une session commence, une carte dans le coin, ou tout l'écran pour ce qui compte vraiment.</p>
      <img src="docs/readme/fr/alert.png" alt="Un rappel important">
    </td>
  </tr>
</table>

### Et aussi

- **`Alt + Espace`** affiche vity par-dessus n'importe quelle app, ou le raccourci que tu choisis.
- **`Ctrl + K`** retrouve une note par ses mots et t'emmène partout.
- **Bilan** de la semaine : le temps par espace, par heure, la tenue de chaque série.
- Démarre avec Windows et attend dans la zone de notification.
- Sauvegardes en zip, images comprises.
- En français et en anglais, selon Windows.

## Télécharger

Récupère l'installeur (`vity_x.y.z_x64-setup.exe`) dans la **[dernière version](https://github.com/teamssUTXO/vity/releases/latest)**. Windows 10 et 11, sans droits administrateur.

> [!NOTE]
> L'installeur n'est pas encore signé, Windows SmartScreen peut donc t'avertir : clique sur **Informations complémentaires**, puis **Exécuter quand même**.

vity cherche tout seul les nouvelles versions et les installe quand tu le décides.

## Ton assistant IA (MCP)

<img src="docs/readme/fr/mcp.png" alt="La page MCP" width="100%">

vity embarque un serveur [MCP](https://modelcontextprotocol.io) : Claude, ou tout assistant qui parle MCP, peut noter tes idées, retrouver tes notes, planifier des sessions et poser des rappels, au même endroit que toi. vity n'a même pas besoin d'être ouvert.

**Paramètres › Assistants IA** donne la configuration exacte pour ton client. Avec Claude Code :

```powershell
claude mcp add --scope user vity -- "%LOCALAPPDATA%\vity\vity.exe" --mcp
```

<details>
<summary>Les outils que reçoit ton assistant</summary>

| Notes | Espaces | Sessions | Rappels |
| :--- | :--- | :--- | :--- |
| `create_note` `read_note` `update_note` `rewrite_note` `search_notes` `list_notes` `trash_note` | `list_spaces` `create_space` | `get_today` `list_sessions` `plan_session` `update_session` `delete_session` | `create_reminder` `list_reminders` `delete_reminder` |

</details>

La page MCP montre le dernier assistant connecté et tout ce qu'il a créé.

## Confidentialité

Tout reste sur ton PC, dans `%APPDATA%\vity`. Pas de compte, pas de cloud, pas de pistage. vity ne va sur internet que pour chercher les mises à jour sur GitHub, et tu peux le couper dans **Paramètres › Mises à jour**.

## Compiler

Tauri 2 (Rust) · React 19 · TypeScript · Tailwind CSS 4 · SQLite. Voir **[CONTRIBUTING.md](CONTRIBUTING.md)** (en anglais) pour compiler, tester et empaqueter vity.

## Feuille de route

Linux et macOS, sessions après minuit, post-it qui restent au premier plan.

## Licence

[MIT](LICENSE.md) © teamssUTXO. Une faille de sécurité ? Voir [SECURITY.md](SECURITY.md).
