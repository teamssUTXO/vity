<p align="center">
  <img src="src-tauri/icons/icon.png" width="104" alt="vity">
</p>

<h1 align="center">vity</h1>

<p align="center">
  <b>Notes, sessions de travail et rappels pour Windows, pilotés par votre IA.</b><br>
  Notez une idée en une seconde, placez votre travail dans votre journée, et laissez vity vous dire quand commencer et quand arrêter.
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
  <a href="#votre-ia-mcp">IA</a> •
  <a href="#confidentialité">Confidentialité</a> •
  <a href="CONTRIBUTING.md">Compiler</a> •
  <a href="#licence">Licence</a>
</p>

<p align="center">
  <img src="docs/readme/fr/demo.gif" width="100%" alt="vity : la journée, la semaine, une note et la page MCP">
</p>

## Fonctionnalités

<details open>
  <summary><b>Captures d'écran</b></summary>
  <table>
    <tr>
      <td width="50%" valign="top">
        <h3>Votre journée d'un coup d'œil</h3>
        <p>La session en cours, ce qui vient ensuite et ce qui reste à caser. Démarrez, faites une pause, terminez : vity compte le temps.</p>
        <img src="docs/readme/fr/today.png" alt="Aujourd'hui">
      </td>
      <td width="50%" valign="top">
        <h3>Planifiez en glissant</h3>
        <p>Tracez une session sur la semaine, déposez une note sur un jour, déplacez un bloc à une autre heure. Vues année, mois et semaine.</p>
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
</details>

### Et aussi

- **`Alt + Espace`** affiche vity par-dessus n'importe quelle app, ou le raccourci de votre choix.
- **`Ctrl + K`** retrouve une note par ses mots et vous emmène partout.
- **Bilan** de la semaine : le temps par espace, par heure, la tenue de chaque série.
- Démarre avec Windows et attend dans la zone de notification.
- Sauvegardes en zip, images comprises.
- En français et en anglais, selon Windows.

## Télécharger

Récupérez l'installeur (`vity_x.y.z_x64-setup.exe`) dans la **[dernière version](https://github.com/teamssUTXO/vity/releases/latest)**. Windows 10 et 11, sans droits administrateur.

> [!NOTE]
> L'installeur n'est pas encore signé, Windows SmartScreen peut donc vous avertir : cliquez sur **Informations complémentaires**, puis **Exécuter quand même**.

vity vous prévient dès qu'une nouvelle version sort, et l'installe quand vous le décidez.

## Votre IA (MCP)

<img src="docs/readme/fr/mcp.png" alt="La page MCP" width="100%">

vity embarque un serveur [MCP](https://modelcontextprotocol.io) : Claude, ou toute IA compatible MCP, peut noter vos idées, retrouver vos notes, planifier vos sessions et créer vos rappels, directement dans l'app. vity n'a même pas besoin d'être ouvert.

**Paramètres › IA** donne la configuration exacte pour votre client. Avec Claude Code :

```powershell
claude mcp add --scope user vity -- "%LOCALAPPDATA%\vity\vity.exe" --mcp
```

<details>
<summary>Les outils que reçoit votre IA</summary>

| Notes | Espaces | Sessions | Rappels |
| :--- | :--- | :--- | :--- |
| `create_note` `read_note` `update_note` `rewrite_note` `search_notes` `list_notes` `trash_note` | `list_spaces` `create_space` | `get_today` `list_sessions` `plan_session` `update_session` `delete_session` | `create_reminder` `list_reminders` `delete_reminder` |

</details>

La page MCP montre la dernière IA connectée et tout ce qu'elle a créé.

## Confidentialité

Tout reste sur votre PC, dans `%APPDATA%\vity`. Pas de compte, pas de cloud, pas de pistage. vity ne va sur internet que pour chercher les mises à jour sur GitHub, et vous pouvez le couper dans **Paramètres › Mises à jour**.

## Compiler

Tauri 2 (Rust) · React 19 · TypeScript · Tailwind CSS 4 · SQLite.

Voir **[CONTRIBUTING.md](CONTRIBUTING.md)** (en anglais) pour compiler, tester et empaqueter vity.

## Licence

[MIT](LICENSE.md) © teamssUTXO. Une faille de sécurité ? Voir [SECURITY.md](SECURITY.md).
