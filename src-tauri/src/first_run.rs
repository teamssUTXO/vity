//! First launch: pick the UI language from Windows and leave a welcome page in the inbox.
//! Runs once per database; the `welcome_page` setting marks it as done.

use rusqlite::Connection;

use crate::db;
use crate::i18n::Locale;
use crate::notes;

const DONE_KEY: &str = "welcome_page";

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

/// Returns the welcome page id when this call created it.
pub fn run(conn: &Connection, os_tag: Option<&str>) -> Result<Option<i64>, String> {
    if db::get_setting(conn, DONE_KEY)?.is_some() {
        return Ok(None);
    }
    let locale = os_tag.map(locale_from_tag).unwrap_or_default();
    let (title, content) = welcome(locale);
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    db::set_setting(&tx, "locale", locale.code())?;
    let page = notes::create_page(&tx, None, title, content.trim(), "vity")?;
    db::set_setting(&tx, DONE_KEY, &page.id.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(Some(page.id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_tags_map_to_ui_languages() {
        assert_eq!(locale_from_tag("fr-FR"), Locale::Fr);
        assert_eq!(locale_from_tag("fr_CA"), Locale::Fr);
        assert_eq!(locale_from_tag("en-US"), Locale::En);
        assert_eq!(locale_from_tag("de-DE"), Locale::En);
    }

    #[test]
    fn seeds_welcome_page_once_in_os_language() {
        let conn = Connection::open_in_memory().unwrap();
        db::migrate(&conn).unwrap();
        let id = run(&conn, Some("fr-FR")).unwrap().expect("first run seeds");
        let page = notes::get_page(&conn, id).unwrap();
        assert_eq!(page.title, "Bienvenue dans vity");
        assert_eq!(page.space_id, None);
        assert!(page.content.contains("- [ ]"));
        assert_eq!(db::get_setting(&conn, "locale").unwrap().as_deref(), Some("fr"));

        assert_eq!(run(&conn, Some("en-US")).unwrap(), None, "second launch does nothing");
        assert_eq!(notes::list_pages(&conn, notes::Scope::Inbox).unwrap().len(), 1);
        assert_eq!(db::get_setting(&conn, "locale").unwrap().as_deref(), Some("fr"));
    }
}
