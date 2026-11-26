//! Spaces and pages: plain functions over a SQLite connection,
//! shared by the Tauri commands and, later, the `--mcp` server.
//!
//! Page content is Markdown, so an AI can read and write it without conversion.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, String>;

pub(crate) const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

pub const STATUSES: &[&str] = &["idea", "active", "paused", "done"];

/// Wraps search matches in the snippet; control characters never appear in user text.
pub const MARK_START: char = '\u{1}';
pub const MARK_END: char = '\u{2}';

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

/// Which pages to list: the inbox (no space), one space, or everything.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Inbox,
    All,
    Space(i64),
}

#[derive(Debug, Serialize)]
pub struct Space {
    pub id: i64,
    pub name: String,
    pub position: i64,
    pub page_count: i64,
}

#[derive(Debug, Serialize)]
pub struct PageSummary {
    pub id: i64,
    pub space_id: Option<i64>,
    pub title: String,
    pub status: Option<String>,
    pub next_step: Option<String>,
    pub next_step_date: Option<String>,
    /// First day it was planned on, when carry-over moved it since.
    pub carried_from: Option<String>,
    pub tags: Vec<String>,
    pub excerpt: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Page {
    pub id: i64,
    pub space_id: Option<i64>,
    pub title: String,
    pub content: String,
    pub status: Option<String>,
    pub next_step: Option<String>,
    pub next_step_date: Option<String>,
    pub carried_from: Option<String>,
    pub tags: Vec<String>,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Fields to change on a page; absent fields are left alone.
/// For nullable fields an empty string clears the value.
#[derive(Debug, Default, Deserialize)]
pub struct PagePatch {
    pub title: Option<String>,
    pub content: Option<String>,
    pub status: Option<String>,
    pub next_step: Option<String>,
    pub next_step_date: Option<String>,
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct SearchHit {
    pub id: i64,
    pub title: String,
    pub space_id: Option<i64>,
    pub space_name: Option<String>,
    /// Text around the match, with matches between MARK_START and MARK_END.
    pub snippet: String,
}

// ---------------------------------------------------------------- spaces

pub fn list_spaces(conn: &Connection) -> Result<Vec<Space>> {
    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.name, s.position,
                    (SELECT COUNT(*) FROM pages p WHERE p.space_id = s.id AND p.deleted_at IS NULL)
             FROM spaces s WHERE s.archived = 0
             ORDER BY s.position, s.id",
        )
        .map_err(err)?;
    stmt.query_map([], |r| {
        Ok(Space { id: r.get(0)?, name: r.get(1)?, position: r.get(2)?, page_count: r.get(3)? })
    })
    .map_err(err)?
    .collect::<rusqlite::Result<_>>()
    .map_err(err)
}

fn clean_name(name: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Space name is empty".into());
    }
    Ok(name.chars().take(80).collect())
}

pub fn create_space(conn: &Connection, name: &str) -> Result<Space> {
    let name = clean_name(name)?;
    conn.execute(
        "INSERT INTO spaces (name, position)
         VALUES (?1, (SELECT COALESCE(MAX(position), -1) + 1 FROM spaces))",
        params![name],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    list_spaces(conn)?.into_iter().find(|s| s.id == id).ok_or_else(|| "Space not found".into())
}

pub fn rename_space(conn: &Connection, id: i64, name: &str) -> Result<()> {
    let name = clean_name(name)?;
    let n = conn
        .execute(
            &format!("UPDATE spaces SET name = ?1, updated_at = {NOW} WHERE id = ?2"),
            params![name, id],
        )
        .map_err(err)?;
    if n == 0 { Err("Space not found".into()) } else { Ok(()) }
}

/// Deletes a space. Its pages go to the trash; restoring one puts it in the inbox.
pub fn delete_space(conn: &Connection, id: i64) -> Result<()> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    tx.execute(
        &format!("UPDATE pages SET deleted_at = {NOW} WHERE space_id = ?1 AND deleted_at IS NULL"),
        params![id],
    )
    .map_err(err)?;
    tx.execute("UPDATE pages SET space_id = NULL WHERE space_id = ?1", params![id]).map_err(err)?;
    tx.execute("DELETE FROM spaces WHERE id = ?1", params![id]).map_err(err)?;
    tx.commit().map_err(err)
}

// ---------------------------------------------------------------- pages

fn tags_from_json(s: String) -> Vec<String> {
    serde_json::from_str(&s).unwrap_or_default()
}

const SUMMARY_COLS: &str = "id, space_id, title, status, next_step, next_step_date, tags,
                            substr(content, 1, 600), updated_at, deleted_at, carried_from";

fn summary_from_row(r: &Row) -> rusqlite::Result<PageSummary> {
    let content: String = r.get(7)?;
    Ok(PageSummary {
        id: r.get(0)?,
        space_id: r.get(1)?,
        title: r.get(2)?,
        status: r.get(3)?,
        next_step: r.get(4)?,
        next_step_date: r.get(5)?,
        tags: tags_from_json(r.get(6)?),
        excerpt: excerpt(&content, 160),
        updated_at: r.get(8)?,
        deleted_at: r.get(9)?,
        carried_from: r.get(10)?,
    })
}

pub fn list_pages(conn: &Connection, scope: Scope) -> Result<Vec<PageSummary>> {
    let (filter, id) = match scope {
        Scope::Inbox => ("space_id IS NULL", None),
        Scope::All => ("1 = 1", None),
        Scope::Space(id) => ("space_id = ?1", Some(id)),
    };
    let sql = format!(
        "SELECT {SUMMARY_COLS} FROM pages
         WHERE deleted_at IS NULL AND {filter}
         ORDER BY updated_at DESC"
    );
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let rows = match id {
        Some(id) => stmt.query_map(params![id], summary_from_row),
        None => stmt.query_map([], summary_from_row),
    }
    .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

/// Pages whose next step falls between two days included, for the calendar.
pub fn list_due(conn: &Connection, from: &str, to: &str) -> Result<Vec<PageSummary>> {
    for d in [from, to] {
        if !valid_date(d) {
            return Err(format!("Invalid date '{d}', expected YYYY-MM-DD"));
        }
    }
    let sql = format!(
        "SELECT {SUMMARY_COLS} FROM pages
         WHERE deleted_at IS NULL AND next_step_date BETWEEN ?1 AND ?2
         ORDER BY next_step_date, id"
    );
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    stmt.query_map(params![from, to], summary_from_row)
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)
}

pub const CARRY_OVER_KEY: &str = "carry_over";

/// Moves every unfinished note planned on a past day to `today`, and remembers the
/// day it was first planned on. Returns how many moved. Does nothing when the user
/// turned carry-over off. `today` comes from the frontend, which knows the timezone.
pub fn carry_over(conn: &Connection, today: &str) -> Result<usize> {
    if !valid_date(today) {
        return Err(format!("Invalid date '{today}', expected YYYY-MM-DD"));
    }
    if !crate::db::setting_enabled(conn, CARRY_OVER_KEY) {
        return Ok(0);
    }
    conn.execute(
        &format!(
            "UPDATE pages SET carried_from = COALESCE(carried_from, next_step_date),
                              next_step_date = ?1, updated_at = {NOW}
             WHERE deleted_at IS NULL AND next_step_date < ?1
               AND (status IS NULL OR status != 'done')"
        ),
        params![today],
    )
    .map_err(err)
}

pub fn list_trash(conn: &Connection) -> Result<Vec<PageSummary>> {
    let sql = format!(
        "SELECT {SUMMARY_COLS} FROM pages WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC"
    );
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    stmt.query_map([], summary_from_row)
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)
}

pub fn get_page(conn: &Connection, id: i64) -> Result<Page> {
    conn.query_row(
        "SELECT id, space_id, title, content, status, next_step, next_step_date, tags,
                source, created_at, updated_at, carried_from
         FROM pages WHERE id = ?1 AND deleted_at IS NULL",
        params![id],
        |r| {
            Ok(Page {
                id: r.get(0)?,
                space_id: r.get(1)?,
                title: r.get(2)?,
                content: r.get(3)?,
                status: r.get(4)?,
                next_step: r.get(5)?,
                next_step_date: r.get(6)?,
                tags: tags_from_json(r.get(7)?),
                source: r.get(8)?,
                created_at: r.get(9)?,
                updated_at: r.get(10)?,
                carried_from: r.get(11)?,
            })
        },
    )
    .optional()
    .map_err(err)?
    .ok_or_else(|| format!("Page {id} not found"))
}

fn ensure_space(conn: &Connection, space_id: Option<i64>) -> Result<()> {
    if let Some(id) = space_id {
        let exists: bool = conn
            .query_row("SELECT EXISTS(SELECT 1 FROM spaces WHERE id = ?1)", params![id], |r| r.get(0))
            .map_err(err)?;
        if !exists {
            return Err(format!("Space {id} not found"));
        }
    }
    Ok(())
}

pub fn create_page(
    conn: &Connection,
    space_id: Option<i64>,
    title: &str,
    content: &str,
    source: &str,
) -> Result<Page> {
    create_page_on(conn, space_id, title, content, source, None)
}

/// Creates a page, planned on `date` (its next-step date) when given.
pub fn create_page_on(
    conn: &Connection,
    space_id: Option<i64>,
    title: &str,
    content: &str,
    source: &str,
    date: Option<&str>,
) -> Result<Page> {
    ensure_space(conn, space_id)?;
    if let Some(d) = date.filter(|d| !valid_date(d)) {
        return Err(format!("Invalid date '{d}', expected YYYY-MM-DD"));
    }
    conn.execute(
        "INSERT INTO pages (space_id, title, content, source, next_step_date) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![space_id, title.trim(), content, source, date],
    )
    .map_err(err)?;
    get_page(conn, conn.last_insert_rowid())
}

fn empty_to_null(v: &str) -> Option<&str> {
    let v = v.trim();
    (!v.is_empty()).then_some(v)
}

pub(crate) fn valid_date(d: &str) -> bool {
    let b = d.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn update_page(conn: &Connection, id: i64, patch: &PagePatch) -> Result<Page> {
    let mut sets: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();
    let mut push = |col: &str, v: rusqlite::types::Value| {
        values.push(v);
        sets.push(format!("{col} = ?{}", values.len()));
    };
    use rusqlite::types::Value;
    let opt = |v: Option<&str>| v.map_or(Value::Null, |s| Value::Text(s.to_string()));

    if let Some(t) = &patch.title {
        push("title", Value::Text(t.trim().to_string()));
    }
    if let Some(c) = &patch.content {
        push("content", Value::Text(c.clone()));
    }
    if let Some(s) = &patch.status {
        let s = empty_to_null(s);
        if let Some(v) = s {
            if !STATUSES.contains(&v) {
                return Err(format!("Unknown status '{v}', expected one of {STATUSES:?}"));
            }
        }
        push("status", opt(s));
    }
    if let Some(n) = &patch.next_step {
        push("next_step", opt(empty_to_null(n)));
    }
    if let Some(d) = &patch.next_step_date {
        let d = empty_to_null(d);
        if let Some(v) = d {
            if !valid_date(v) {
                return Err(format!("Invalid date '{v}', expected YYYY-MM-DD"));
            }
        }
        push("next_step_date", opt(d));
        // Planned again by hand: no longer "carried over".
        push("carried_from", Value::Null);
    }
    if let Some(tags) = &patch.tags {
        let mut clean: Vec<String> = Vec::new();
        for t in tags.iter().map(|t| t.trim().trim_start_matches('#').to_string()) {
            if !t.is_empty() && !clean.iter().any(|c| c.eq_ignore_ascii_case(&t)) {
                clean.push(t);
            }
        }
        push("tags", Value::Text(serde_json::to_string(&clean).map_err(|e| e.to_string())?));
    }

    if !sets.is_empty() {
        sets.push(format!("updated_at = {NOW}"));
        values.push(Value::Integer(id));
        let sql = format!(
            "UPDATE pages SET {} WHERE id = ?{} AND deleted_at IS NULL",
            sets.join(", "),
            values.len()
        );
        let n = conn.execute(&sql, rusqlite::params_from_iter(values)).map_err(err)?;
        if n == 0 {
            return Err(format!("Page {id} not found"));
        }
    }
    get_page(conn, id)
}

pub fn move_page(conn: &Connection, id: i64, space_id: Option<i64>) -> Result<()> {
    ensure_space(conn, space_id)?;
    conn.execute(
        &format!("UPDATE pages SET space_id = ?1, updated_at = {NOW} WHERE id = ?2"),
        params![space_id, id],
    )
    .map_err(err)?;
    Ok(())
}

/// Moves a page to the trash.
pub fn trash_page(conn: &Connection, id: i64) -> Result<()> {
    conn.execute(&format!("UPDATE pages SET deleted_at = {NOW} WHERE id = ?1"), params![id])
        .map_err(err)?;
    Ok(())
}

pub fn restore_page(conn: &Connection, id: i64) -> Result<()> {
    conn.execute(
        &format!("UPDATE pages SET deleted_at = NULL, updated_at = {NOW} WHERE id = ?1"),
        params![id],
    )
    .map_err(err)?;
    Ok(())
}

/// Permanently deletes one trashed page, or the whole trash when `id` is None.
pub fn purge(conn: &Connection, id: Option<i64>) -> Result<()> {
    match id {
        Some(id) => conn.execute(
            "DELETE FROM pages WHERE id = ?1 AND deleted_at IS NOT NULL",
            params![id],
        ),
        None => conn.execute("DELETE FROM pages WHERE deleted_at IS NOT NULL", []),
    }
    .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- search

/// Turns free text into a safe FTS5 query: every word is quoted and prefix-matched,
/// so punctuation or operators typed by the user cannot break the syntax.
fn fts_query(q: &str) -> Option<String> {
    let words: Vec<String> = q
        .split_whitespace()
        .map(|w| w.chars().filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-').collect::<String>())
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{w}\"*"))
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

/// Full-text search over titles, content and tags. An empty query returns recent pages.
pub fn search(conn: &Connection, query: &str, limit: i64) -> Result<Vec<SearchHit>> {
    let map = |r: &Row| {
        Ok(SearchHit {
            id: r.get(0)?,
            title: r.get(1)?,
            space_id: r.get(2)?,
            space_name: r.get(3)?,
            snippet: r.get::<_, Option<String>>(4)?.map(|s| clean_snippet(&s)).unwrap_or_default(),
        })
    };
    let Some(fts) = fts_query(query) else {
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.title, p.space_id, s.name, NULL
                 FROM pages p LEFT JOIN spaces s ON s.id = p.space_id
                 WHERE p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT ?1",
            )
            .map_err(err)?;
        return stmt.query_map(params![limit], map).map_err(err)?.collect::<rusqlite::Result<_>>().map_err(err);
    };
    let sql = format!(
        "SELECT p.id, p.title, p.space_id, s.name,
                snippet(pages_fts, 1, '{MARK_START}', '{MARK_END}', '…', 14)
         FROM pages_fts
         JOIN pages p ON p.id = pages_fts.rowid
         LEFT JOIN spaces s ON s.id = p.space_id
         WHERE pages_fts MATCH ?1 AND p.deleted_at IS NULL
         ORDER BY bm25(pages_fts, 6.0, 1.0, 3.0)
         LIMIT ?2"
    );
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    stmt.query_map(params![fts, limit], map)
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)
}

// ---------------------------------------------------------------- text helpers

/// Strips the most common Markdown markers from one line.
fn strip_line(line: &str) -> String {
    let mut l = line.trim();
    for prefix in ["- [ ] ", "- [x] ", "- [X] ", "* [ ] ", "* [x] "] {
        if let Some(rest) = l.strip_prefix(prefix) {
            l = rest;
        }
    }
    let l = l.trim_start_matches('#').trim_start_matches('>').trim_start();
    let l = l.strip_prefix("- ").or_else(|| l.strip_prefix("* ")).unwrap_or(l);
    // "1. item" -> "item"
    let l = match l.split_once(". ") {
        Some((n, rest)) if !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()) => rest,
        _ => l,
    };
    l.replace("**", "").replace("__", "").replace('`', "")
}

/// First characters of a Markdown text, flattened to one line.
pub fn excerpt(md: &str, max: usize) -> String {
    let flat = md
        .lines()
        .map(strip_line)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
    if flat.chars().count() <= max {
        flat
    } else {
        let cut: String = flat.chars().take(max).collect();
        format!("{}…", cut.trim_end())
    }
}

fn clean_snippet(s: &str) -> String {
    s.lines().map(strip_line).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" · ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        crate::db::migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn spaces_crud_and_counts() {
        let c = db();
        let a = create_space(&c, "  Work ").unwrap();
        let b = create_space(&c, "Side project").unwrap();
        assert_eq!(a.name, "Work");
        assert!(b.position > a.position);
        assert!(create_space(&c, "   ").is_err());

        create_page(&c, Some(a.id), "n", "", "user").unwrap();
        rename_space(&c, a.id, "Job").unwrap();
        let spaces = list_spaces(&c).unwrap();
        assert_eq!(spaces[0].name, "Job");
        assert_eq!(spaces[0].page_count, 1);
    }

    #[test]
    fn deleting_space_trashes_its_pages() {
        let c = db();
        let s = create_space(&c, "Old").unwrap();
        let p = create_page(&c, Some(s.id), "keep me", "", "user").unwrap();
        delete_space(&c, s.id).unwrap();
        assert!(list_spaces(&c).unwrap().is_empty());
        assert!(get_page(&c, p.id).is_err());
        assert_eq!(list_trash(&c).unwrap().len(), 1);
        restore_page(&c, p.id).unwrap();
        let inbox = list_pages(&c, Scope::Inbox).unwrap();
        assert_eq!(inbox.len(), 1);
        assert_eq!(inbox[0].space_id, None);
    }

    #[test]
    fn properties_patch_validation() {
        let c = db();
        let p = create_page(&c, None, "Idea", "", "user").unwrap();
        assert_eq!(p.status, None, "pages start without properties");

        let p = update_page(
            &c,
            p.id,
            &PagePatch {
                status: Some("active".into()),
                next_step: Some("Call Bob".into()),
                next_step_date: Some("2026-12-01".into()),
                tags: Some(vec!["#mvp".into(), "MVP".into(), " ".into(), "ui".into()]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(p.status.as_deref(), Some("active"));
        assert_eq!(p.next_step_date.as_deref(), Some("2026-12-01"));
        assert_eq!(p.tags, vec!["mvp", "ui"]);

        let bad_status = PagePatch { status: Some("later".into()), ..Default::default() };
        assert!(update_page(&c, p.id, &bad_status).is_err());
        let bad_date = PagePatch { next_step_date: Some("01/12/2026".into()), ..Default::default() };
        assert!(update_page(&c, p.id, &bad_date).is_err());

        let cleared = PagePatch { next_step_date: Some("".into()), ..Default::default() };
        assert_eq!(update_page(&c, p.id, &cleared).unwrap().next_step_date, None);
    }

    #[test]
    fn search_finds_title_content_and_tags() {
        let c = db();
        let s = create_space(&c, "Garden").unwrap();
        let a = create_page(&c, Some(s.id), "Tomatoes", "Plant in **May**", "user").unwrap();
        let b = create_page(&c, None, "Shop", "", "user").unwrap();
        update_page(&c, b.id, &PagePatch { tags: Some(vec!["tomates".into()]), ..Default::default() })
            .unwrap();
        create_page(&c, None, "Éléphant", "", "user").unwrap();

        let hits = search(&c, "may", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, a.id);
        assert_eq!(hits[0].space_name.as_deref(), Some("Garden"));
        assert!(hits[0].snippet.contains(&format!("{MARK_START}May{MARK_END}")));

        // Prefix match across title and tags.
        assert_eq!(search(&c, "tom", 10).unwrap().len(), 2);
        // Accents are ignored.
        assert_eq!(search(&c, "elephant", 10).unwrap().len(), 1);
        // Operators and quotes cannot break the query.
        assert!(search(&c, "\"May\" OR (", 10).is_ok());
        // Trashed pages are hidden; empty query lists recent pages.
        trash_page(&c, a.id).unwrap();
        assert!(search(&c, "may", 10).unwrap().is_empty());
        assert_eq!(search(&c, "  ", 10).unwrap().len(), 2);

        // Content edits are re-indexed.
        update_page(&c, b.id, &PagePatch { content: Some("buy seeds".into()), ..Default::default() })
            .unwrap();
        assert_eq!(search(&c, "seeds", 10).unwrap()[0].id, b.id);
    }

    #[test]
    fn purge_only_touches_trash() {
        let c = db();
        let a = create_page(&c, None, "a", "", "user").unwrap();
        let b = create_page(&c, None, "b", "", "user").unwrap();
        purge(&c, Some(a.id)).unwrap();
        assert!(get_page(&c, a.id).is_ok(), "live page must survive purge");
        trash_page(&c, a.id).unwrap();
        trash_page(&c, b.id).unwrap();
        purge(&c, Some(a.id)).unwrap();
        assert_eq!(list_trash(&c).unwrap().len(), 1);
        purge(&c, None).unwrap();
        assert!(list_trash(&c).unwrap().is_empty());
    }

    #[test]
    fn carry_over_moves_open_notes_to_today() {
        let c = db();
        let open = create_page_on(&c, None, "open", "", "user", Some("2026-11-20")).unwrap();
        let done = create_page_on(&c, None, "done", "", "user", Some("2026-11-20")).unwrap();
        update_page(&c, done.id, &PagePatch { status: Some("done".into()), ..Default::default() }).unwrap();
        let future = create_page_on(&c, None, "future", "", "user", Some("2026-11-30")).unwrap();

        assert_eq!(carry_over(&c, "2026-11-26").unwrap(), 1);
        let p = get_page(&c, open.id).unwrap();
        assert_eq!(p.next_step_date.as_deref(), Some("2026-11-26"));
        assert_eq!(p.carried_from.as_deref(), Some("2026-11-20"));
        assert_eq!(get_page(&c, done.id).unwrap().next_step_date.as_deref(), Some("2026-11-20"));
        assert_eq!(get_page(&c, future.id).unwrap().carried_from, None);

        // Carried again the next day: it keeps its first day.
        carry_over(&c, "2026-11-27").unwrap();
        assert_eq!(get_page(&c, open.id).unwrap().carried_from.as_deref(), Some("2026-11-20"));
        // Planned by hand: no longer carried.
        let moved = PagePatch { next_step_date: Some("2026-12-01".into()), ..Default::default() };
        assert_eq!(update_page(&c, open.id, &moved).unwrap().carried_from, None);
    }

    #[test]
    fn carry_over_respects_the_setting() {
        let c = db();
        let p = create_page_on(&c, None, "a", "", "user", Some("2026-11-20")).unwrap();
        crate::db::set_setting(&c, CARRY_OVER_KEY, "0").unwrap();
        assert_eq!(carry_over(&c, "2026-11-26").unwrap(), 0);
        assert_eq!(get_page(&c, p.id).unwrap().next_step_date.as_deref(), Some("2026-11-20"));
    }

    #[test]
    fn due_pages_by_next_step_date() {
        let c = db();
        let a = create_page(&c, None, "a", "", "user").unwrap();
        let b = create_page(&c, None, "b", "", "user").unwrap();
        create_page(&c, None, "no date", "", "user").unwrap();
        update_page(&c, a.id, &PagePatch { next_step_date: Some("2026-11-26".into()), ..Default::default() }).unwrap();
        update_page(&c, b.id, &PagePatch { next_step_date: Some("2026-12-02".into()), ..Default::default() }).unwrap();
        let due = list_due(&c, "2026-11-01", "2026-11-30").unwrap();
        assert_eq!(due.iter().map(|p| p.id).collect::<Vec<_>>(), vec![a.id]);
        trash_page(&c, a.id).unwrap();
        assert!(list_due(&c, "2026-11-01", "2026-11-30").unwrap().is_empty());
        assert!(list_due(&c, "bad", "2026-11-30").is_err());
    }

    #[test]
    fn accepts_frontend_json_shapes() {
        // Exactly what src/lib/notes.ts sends.
        assert!(matches!(serde_json::from_str::<Scope>(r#""inbox""#).unwrap(), Scope::Inbox));
        assert!(matches!(serde_json::from_str::<Scope>(r#""all""#).unwrap(), Scope::All));
        assert!(matches!(serde_json::from_str::<Scope>(r#"{"space":3}"#).unwrap(), Scope::Space(3)));
        let p: PagePatch =
            serde_json::from_str(r#"{"status":"","next_step_date":"2026-12-01","tags":["a"]}"#).unwrap();
        assert_eq!(p.status.as_deref(), Some(""));
        assert!(p.title.is_none());
    }
}
