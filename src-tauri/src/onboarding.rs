//! The first launch and the guide that walks a new user through vity.
//!
//! The guide's progress is one setting: the step to show next, or `done`. A new
//! database starts it from the beginning, in the language of Windows; a database
//! set up before the guide existed starts it done (it can be run again from the
//! settings). The guide knows its own steps: here they are just names.
//!
//! The welcome page is left in the inbox when the guide ends, in the language
//! picked there, pinned to the sidebar, and opened. It is never translated again: from then on it is
//! the user's page. Deleted, the next end of the guide leaves a new one.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::Db;
use crate::db;
use crate::hotkey;
use crate::i18n::{self, Locale};
use crate::notes::{self, Result};

const STEP_KEY: &str = "onboarding";
const DONE: &str = "done";
/// The guide's first step (`STEPS[0]` in `src/onboarding/steps.ts`), where a new
/// database starts it. A made-up name could become a step's id one day.
const FROM_THE_START: &str = "welcome";
const WELCOME_KEY: &str = "welcome_page";
const FIRST_NAME_KEY: &str = "first_name";
const LAST_NAME_KEY: &str = "last_name";
const NAME_MAX: usize = 60;

/// Maps a BCP 47 tag such as `fr-FR` to a supported UI language.
pub fn locale_from_tag(tag: &str) -> Locale {
    Locale::parse(tag.split(['-', '_']).next().unwrap_or(""))
}

fn welcome(locale: Locale) -> (&'static str, &'static str) {
    match locale {
        Locale::En => ("Welcome to vity", include_str!("../welcome/en.md")),
        Locale::Fr => ("Bienvenue dans vity", include_str!("../welcome/fr.md")),
    }
}

/// The show / hide shortcut as the welcome page writes keys ("Ctrl N"): the one
/// set when the page is left, as the keyboard types it, escaped for Markdown.
/// It is not updated afterwards: the page is the user's by then.
fn shortcut_text(shortcut: &str, locale: Locale) -> String {
    let mut text = String::new();
    for c in i18n::shortcut_label(&hotkey::label(shortcut), locale).replace(" + ", " ").chars() {
        if r"\`*_[]<>#~|!".contains(c) {
            text.push('\\');
        }
        text.push(c);
    }
    text
}

/// At each launch: the first one sets the language from Windows and starts the guide.
pub fn run(conn: &Connection, os_tag: Option<&str>) -> Result<()> {
    if db::get_setting(conn, STEP_KEY)?.is_some() {
        return Ok(());
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    if db::get_setting(&tx, WELCOME_KEY)?.is_some() {
        // Set up before the guide existed: nothing to walk through again.
        db::set_setting(&tx, STEP_KEY, DONE)?;
    } else {
        let locale = os_tag.map(locale_from_tag).unwrap_or_default();
        db::set_setting(&tx, "locale", locale.code())?;
        db::set_setting(&tx, STEP_KEY, FROM_THE_START)?;
    }
    tx.commit().map_err(|e| e.to_string())
}

/// The step the guide is at, or `None` once it is over.
pub fn step(conn: &Connection) -> Result<Option<String>> {
    Ok(db::get_setting(conn, STEP_KEY)?.filter(|s| s != DONE))
}

/// Where the guide is, so it picks up there after a restart; any step name
/// starts it again (from the settings).
pub fn set_step(conn: &Connection, step: &str) -> Result<()> {
    let step = step.trim();
    if step.is_empty() || step == DONE || step.len() > 40 {
        return Err(format!("Unknown guide step {step:?}"));
    }
    db::set_setting(conn, STEP_KEY, step)
}

/// Ends the guide, finished or skipped, and returns the welcome page to open
/// after it. The first end leaves it in the inbox, in the current language; a
/// later end opens it again, or leaves a new one if the user has deleted it.
pub fn finish(conn: &Connection) -> Result<i64> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    db::set_setting(&tx, STEP_KEY, DONE)?;
    let kept = db::get_setting(&tx, WELCOME_KEY)?
        .and_then(|id| id.parse().ok())
        .filter(|&id| notes::get_page(&tx, id).is_ok());
    let id = match kept {
        Some(id) => id,
        None => {
            let locale = Locale::parse(&db::get_setting(&tx, "locale")?.unwrap_or_default());
            let shortcut = db::get_setting(&tx, "hotkey")?.unwrap_or_else(|| db::DEFAULT_HOTKEY.into());
            let (title, template) = welcome(locale);
            let content = template.trim().replace("{shortcut}", &shortcut_text(&shortcut, locale));
            let page = notes::create_page(&tx, None, title, &content, "vity")?;
            // Pinned, so it is found again in the sidebar; the user can unpin it.
            notes::pin_page(&tx, page.id, true)?;
            db::set_setting(&tx, WELCOME_KEY, &page.id.to_string())?;
            page.id
        }
    };
    tx.commit().map_err(|e| e.to_string())?;
    Ok(id)
}

/// Who uses vity, to greet them. Both parts may be empty.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Profile {
    pub first_name: String,
    pub last_name: String,
}

pub fn profile(conn: &Connection) -> Result<Profile> {
    Ok(Profile {
        first_name: db::get_setting(conn, FIRST_NAME_KEY)?.unwrap_or_default(),
        last_name: db::get_setting(conn, LAST_NAME_KEY)?.unwrap_or_default(),
    })
}

pub fn set_profile(conn: &Connection, p: &Profile) -> Result<Profile> {
    let clean = |s: &str| -> Result<String> {
        let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
        if s.chars().count() > NAME_MAX {
            return Err(format!("A name has at most {NAME_MAX} characters"));
        }
        Ok(s)
    };
    let p = Profile { first_name: clean(&p.first_name)?, last_name: clean(&p.last_name)? };
    db::set_setting(conn, FIRST_NAME_KEY, &p.first_name)?;
    db::set_setting(conn, LAST_NAME_KEY, &p.last_name)?;
    Ok(p)
}

fn with<T>(db: &State<Db>, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

#[tauri::command]
pub fn onboarding_get(db: State<Db>) -> Result<Option<String>> {
    with(&db, step)
}

#[tauri::command]
pub fn onboarding_set(db: State<Db>, step: String) -> Result<()> {
    with(&db, |c| set_step(c, &step))
}

#[tauri::command]
pub fn onboarding_finish(db: State<Db>) -> Result<i64> {
    with(&db, finish)
}

#[tauri::command]
pub fn profile_get(db: State<Db>) -> Result<Profile> {
    with(&db, profile)
}

#[tauri::command]
pub fn profile_set(db: State<Db>, profile: Profile) -> Result<Profile> {
    with(&db, |c| set_profile(c, &profile))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        db::migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn os_tags_map_to_ui_languages() {
        assert_eq!(locale_from_tag("fr-FR"), Locale::Fr);
        assert_eq!(locale_from_tag("fr_CA"), Locale::Fr);
        assert_eq!(locale_from_tag("en-US"), Locale::En);
        assert_eq!(locale_from_tag("de-DE"), Locale::En);
    }

    #[test]
    fn a_new_database_starts_the_guide_in_the_language_of_windows() {
        let conn = fresh();
        run(&conn, Some("fr-FR")).unwrap();
        assert_eq!(step(&conn).unwrap().as_deref(), Some(FROM_THE_START));
        assert_eq!(db::get_setting(&conn, "locale").unwrap().as_deref(), Some("fr"));
        assert!(notes::list_pages(&conn, notes::Scope::Inbox).unwrap().is_empty(), "the welcome page waits for the end");

        // Picked up where it was left, whatever Windows says next time.
        set_step(&conn, "hotkey").unwrap();
        run(&conn, Some("en-US")).unwrap();
        assert_eq!(step(&conn).unwrap().as_deref(), Some("hotkey"));
        assert_eq!(db::get_setting(&conn, "locale").unwrap().as_deref(), Some("fr"));
    }

    #[test]
    fn a_database_from_before_the_guide_is_not_walked_through_again() {
        let conn = fresh();
        db::set_setting(&conn, WELCOME_KEY, "1").unwrap();
        db::set_setting(&conn, "locale", "en").unwrap();
        run(&conn, Some("fr-FR")).unwrap();
        assert_eq!(step(&conn).unwrap(), None);
        assert_eq!(db::get_setting(&conn, "locale").unwrap().as_deref(), Some("en"), "its language stays");
    }

    #[test]
    fn the_end_of_the_guide_leaves_the_welcome_page_once_and_again_if_deleted() {
        let conn = fresh();
        run(&conn, Some("en-US")).unwrap();
        db::set_setting(&conn, "locale", "fr").unwrap();
        let id = finish(&conn).unwrap();
        let page = notes::get_page(&conn, id).unwrap();
        assert_eq!(page.title, "Bienvenue dans vity");
        assert_eq!(page.space_id, None);
        assert!(page.pinned, "pinned to the sidebar from the start");
        assert_eq!(step(&conn).unwrap(), None);

        // Run again from the settings: the page is not left twice, it opens again.
        set_step(&conn, FROM_THE_START).unwrap();
        assert_eq!(step(&conn).unwrap().as_deref(), Some(FROM_THE_START));
        assert_eq!(finish(&conn).unwrap(), id);
        assert_eq!(notes::list_pages(&conn, notes::Scope::Inbox).unwrap().len(), 1);

        // Deleted: the next end leaves a new one.
        notes::trash_page(&conn, id).unwrap();
        let again = finish(&conn).unwrap();
        assert_ne!(again, id);
        assert_eq!(notes::get_page(&conn, again).unwrap().title, "Bienvenue dans vity");
        assert!(notes::get_page(&conn, again).unwrap().pinned);
        assert_eq!(notes::list_pages(&conn, notes::Scope::Inbox).unwrap().len(), 1);
        assert_eq!(finish(&conn).unwrap(), again);
    }

    #[test]
    fn the_welcome_page_names_the_shortcut_set_when_it_is_left() {
        let conn = fresh();
        run(&conn, Some("fr-FR")).unwrap();
        let id = finish(&conn).unwrap();
        let content = notes::get_page(&conn, id).unwrap().content;
        assert!(content.contains("**Alt Espace**"), "the default, in French: {content}");
        assert!(!content.contains("{shortcut}"));

        // Changed in the guide, then the page deleted: the new one has the new keys.
        db::set_setting(&conn, "hotkey", "Ctrl+Shift+K").unwrap();
        db::set_setting(&conn, "locale", "en").unwrap();
        notes::trash_page(&conn, id).unwrap();
        let again = finish(&conn).unwrap();
        assert!(notes::get_page(&conn, again).unwrap().content.contains("**Ctrl Shift K** shows or hides vity"));
    }

    #[test]
    fn a_shortcut_in_the_welcome_page_is_escaped_for_markdown() {
        assert_eq!(shortcut_text("Alt+Space", Locale::En), "Alt Space");
        assert_eq!(shortcut_text("Ctrl+*", Locale::En), r"Ctrl \*");
    }

    #[test]
    fn the_guide_cannot_be_told_it_is_done_but_by_ending_it() {
        let conn = fresh();
        run(&conn, None).unwrap();
        assert!(set_step(&conn, DONE).is_err());
        assert!(set_step(&conn, "  ").is_err());
        assert_eq!(step(&conn).unwrap().as_deref(), Some(FROM_THE_START));
    }

    #[test]
    fn names_are_kept_tidy() {
        let conn = fresh();
        assert_eq!(profile(&conn).unwrap(), Profile::default());
        let p = set_profile(&conn, &Profile { first_name: "  Jean  Paul ".into(), last_name: "".into() }).unwrap();
        assert_eq!(p.first_name, "Jean Paul");
        assert_eq!(profile(&conn).unwrap(), p);
        assert!(set_profile(&conn, &Profile { first_name: "x".repeat(61), last_name: "".into() }).is_err());
    }
}
