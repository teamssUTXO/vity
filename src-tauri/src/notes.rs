//! Spaces and pages: plain functions over a SQLite connection,
//! shared by the Tauri commands and the `--mcp` server.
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

/// Which pages to list: the inbox (no space), one space, everything, or those pinned to the sidebar.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Inbox,
    All,
    Space(i64),
    Pinned,
}

#[derive(Debug, Serialize)]
pub struct Space {
    pub id: i64,
    pub name: String,
    /// One of `sessions::COLORS`: what its sessions are coloured with.
    pub color: Option<String>,
    /// Name of its icon in the sidebar (see SpaceIcon in the UI); none shows a hash.
    pub icon: Option<String>,
    /// What the space is for, in a few lines; empty when not written.
    pub description: String,
    pub position: i64,
    pub page_count: i64,
}

#[derive(Debug, Serialize)]
pub struct PageSummary {
    pub id: i64,
    pub space_id: Option<i64>,
    pub title: String,
    pub status: Option<String>,
    /// Day of its next session still to do, if any.
    pub next_session: Option<String>,
    pub tags: Vec<String>,
    pub excerpt: String,
    /// Shown in the sidebar.
    pub pinned: bool,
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
    pub tags: Vec<String>,
    /// Shown in the sidebar.
    pub pinned: bool,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
    /// In the trash: it opens (from a session), read only.
    pub trashed: bool,
    /// SHA-512 of `content`: what the editor started from, sent back with its saves.
    pub hash: String,
}

/// Fields to change on a page; absent fields are left alone.
/// For nullable fields an empty string clears the value.
#[derive(Debug, Default, Deserialize)]
pub struct PagePatch {
    pub title: Option<String>,
    pub content: Option<String>,
    pub status: Option<String>,
    pub tags: Option<Vec<String>>,
    /// The hash of the text `content` replaces, as the editor loaded it: a save
    /// over a note changed since (by `vity --mcp`) is refused, not written over it.
    pub base: Option<String>,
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
            "SELECT s.id, s.name, s.color, s.icon, s.description, s.position,
                    (SELECT COUNT(*) FROM pages p WHERE p.space_id = s.id AND p.deleted_at IS NULL)
             FROM spaces s WHERE s.archived = 0
             ORDER BY s.position, s.id",
        )
        .map_err(err)?;
    stmt.query_map([], |r| {
        Ok(Space {
            id: r.get(0)?,
            name: r.get(1)?,
            color: r.get(2)?,
            icon: r.get(3)?,
            description: r.get(4)?,
            position: r.get(5)?,
            page_count: r.get(6)?,
        })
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

/// A new space takes the next colour in turn.
pub fn create_space(conn: &Connection, name: &str) -> Result<Space> {
    let name = clean_name(name)?;
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM spaces", [], |r| r.get(0)).map_err(err)?;
    let colors = crate::sessions::COLORS;
    conn.execute(
        "INSERT INTO spaces (name, color, position)
         VALUES (?1, ?2, (SELECT COALESCE(MAX(position), -1) + 1 FROM spaces))",
        params![name, colors[count as usize % colors.len()]],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    list_spaces(conn)?.into_iter().find(|s| s.id == id).ok_or_else(|| "Space not found".into())
}

pub fn set_space_color(conn: &Connection, id: i64, color: &str) -> Result<()> {
    if !crate::sessions::COLORS.contains(&color) {
        return Err(format!("Unknown colour '{color}'"));
    }
    let n = conn
        .execute(&format!("UPDATE spaces SET color = ?1, updated_at = {NOW} WHERE id = ?2"), params![color, id])
        .map_err(err)?;
    if n == 0 {
        return Err(format!("Space {id} not found"));
    }
    Ok(())
}

/// Its icon: a short name the UI knows (lowercase words and dashes); none clears it.
pub fn set_space_icon(conn: &Connection, id: i64, icon: Option<&str>) -> Result<()> {
    let icon = icon.map(str::trim).filter(|i| !i.is_empty());
    if let Some(i) = icon {
        if i.len() > 40 || !i.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
            return Err(format!("Unknown icon '{i}'"));
        }
    }
    let n = conn
        .execute(&format!("UPDATE spaces SET icon = ?1, updated_at = {NOW} WHERE id = ?2"), params![icon, id])
        .map_err(err)?;
    if n == 0 {
        return Err(format!("Space {id} not found"));
    }
    Ok(())
}

/// What the space is for: trimmed, at most 500 characters; empty clears it.
pub fn set_space_description(conn: &Connection, id: i64, description: &str) -> Result<()> {
    let text: String = description.trim().chars().take(500).collect();
    let n = conn
        .execute(&format!("UPDATE spaces SET description = ?1, updated_at = {NOW} WHERE id = ?2"), params![text, id])
        .map_err(err)?;
    if n == 0 {
        return Err(format!("Space {id} not found"));
    }
    Ok(())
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

const SUMMARY_COLS: &str = "id, space_id, title, status,
    (SELECT MIN(s.day) FROM session_pages sp JOIN sessions s ON s.id = sp.session_id
      WHERE sp.page_id = pages.id AND s.state IN ('planned', 'running', 'paused')),
    tags, substr(content, 1, 600), updated_at, deleted_at, pin_position IS NOT NULL";

fn summary_from_row(r: &Row) -> rusqlite::Result<PageSummary> {
    let content: String = r.get(6)?;
    let title: String = r.get(2)?;
    Ok(PageSummary {
        id: r.get(0)?,
        space_id: r.get(1)?,
        excerpt: excerpt(&content, &title, 160),
        title,
        status: r.get(3)?,
        next_session: r.get(4)?,
        tags: tags_from_json(r.get(5)?),
        updated_at: r.get(7)?,
        deleted_at: r.get(8)?,
        pinned: r.get(9)?,
    })
}

pub fn list_pages(conn: &Connection, scope: Scope) -> Result<Vec<PageSummary>> {
    let (filter, id) = match scope {
        Scope::Inbox => ("space_id IS NULL", None),
        Scope::All => ("1 = 1", None),
        Scope::Space(id) => ("space_id = ?1", Some(id)),
        Scope::Pinned => ("pin_position IS NOT NULL", None),
    };
    // Pinned notes stay where they were pinned; lists put the latest edited first.
    let order = if matches!(scope, Scope::Pinned) { "pin_position" } else { "updated_at DESC" };
    let sql = format!(
        "SELECT {SUMMARY_COLS} FROM pages
         WHERE deleted_at IS NULL AND {filter}
         ORDER BY {order}"
    );
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let rows = match id {
        Some(id) => stmt.query_map(params![id], summary_from_row),
        None => stmt.query_map([], summary_from_row),
    }
    .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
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
    read_page(conn, id, "AND deleted_at IS NULL")
}

/// A page even in the trash, as a session's note link opens it.
pub fn open_page(conn: &Connection, id: i64) -> Result<Page> {
    read_page(conn, id, "")
}

fn read_page(conn: &Connection, id: i64, filter: &str) -> Result<Page> {
    conn.query_row(
        &format!(
            "SELECT id, space_id, title, content, status, tags, pin_position IS NOT NULL, source, created_at, updated_at,
                    deleted_at IS NOT NULL
             FROM pages WHERE id = ?1 {filter}"
        ),
        params![id],
        |r| {
            Ok(Page {
                id: r.get(0)?,
                space_id: r.get(1)?,
                title: r.get(2)?,
                content: r.get(3)?,
                status: r.get(4)?,
                tags: tags_from_json(r.get(5)?),
                pinned: r.get(6)?,
                source: r.get(7)?,
                created_at: r.get(8)?,
                updated_at: r.get(9)?,
                trashed: r.get(10)?,
                hash: String::new(),
            })
        },
    )
    .optional()
    .map_err(err)?
    .map(|p| Page { hash: hash(&p.content), ..p })
    .ok_or_else(|| format!("Page {id} not found"))
}

pub fn hash(content: &str) -> String {
    use sha2::{Digest, Sha512};
    format!("{:x}", Sha512::digest(content.as_bytes()))
}

/// The start of the error a save gets when the note changed since its editor loaded it.
pub const CONFLICT: &str = "CONFLICT";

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
    ensure_space(conn, space_id)?;
    conn.execute(
        "INSERT INTO pages (space_id, title, content, source) VALUES (?1, ?2, ?3, ?4)",
        params![space_id, title.trim(), content, source],
    )
    .map_err(err)?;
    get_page(conn, conn.last_insert_rowid())
}

fn empty_to_null(v: &str) -> Option<&str> {
    let v = v.trim();
    (!v.is_empty()).then_some(v)
}

pub fn update_page(conn: &Connection, id: i64, patch: &PagePatch) -> Result<Page> {
    crate::db::atomic(conn, || {
        if let (Some(_), Some(base)) = (&patch.content, &patch.base) {
            if &get_page(conn, id)?.hash != base {
                return Err(format!("{CONFLICT}: this note changed since it was opened"));
            }
        }
        write_page(conn, id, patch)
    })
}

fn write_page(conn: &Connection, id: i64, patch: &PagePatch) -> Result<Page> {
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

/// Pins a page to the sidebar (at the end of the pinned ones) or takes it off.
/// Not an edit: the page keeps its place in the lists.
pub fn pin_page(conn: &Connection, id: i64, pinned: bool) -> Result<()> {
    let n = conn
        .execute(
            "UPDATE pages SET pin_position = CASE WHEN ?1
                 THEN COALESCE(pin_position, (SELECT COALESCE(MAX(pin_position), -1) + 1 FROM pages)) END
             WHERE id = ?2 AND deleted_at IS NULL",
            params![pinned, id],
        )
        .map_err(err)?;
    if n == 0 {
        return Err(format!("Page {id} not found"));
    }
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

/// How many days a page stays in the trash before it is deleted for good; 0 keeps it there.
pub const TRASH_DAYS_KEY: &str = "trash_days";
const TRASH_DAYS_DEFAULT: i64 = 30;
/// The day (UTC) the trash was last swept: once a day is enough.
const TRASH_SWEPT_KEY: &str = "trash_swept_on";

pub fn trash_days(conn: &Connection) -> i64 {
    crate::db::get_setting(conn, TRASH_DAYS_KEY)
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok())
        .unwrap_or(TRASH_DAYS_DEFAULT)
}

/// Sets the days kept; the next sweep runs at once, so fewer days apply today.
pub fn set_trash_days(conn: &Connection, days: i64) -> Result<i64> {
    if !(0..=365).contains(&days) {
        return Err(format!("{days} days in the trash is out of range"));
    }
    crate::db::set_setting(conn, TRASH_DAYS_KEY, &days.to_string())?;
    crate::db::set_setting(conn, TRASH_SWEPT_KEY, "")?;
    Ok(days)
}

/// Deletes for good the pages in the trash for longer than `trash_days`, once a
/// day: run again the same day, it does nothing. `now` is UTC, the trash's own
/// time; the clock passes it, the tests too. Returns how many pages went.
pub fn sweep_trash(conn: &Connection, now: chrono::DateTime<chrono::Utc>) -> Result<usize> {
    let today = now.format("%Y-%m-%d").to_string();
    if crate::db::get_setting(conn, TRASH_SWEPT_KEY)?.as_deref() == Some(today.as_str()) {
        return Ok(0);
    }
    let days = trash_days(conn);
    let gone = if days > 0 {
        let before = (now - chrono::Duration::days(days)).format("%Y-%m-%dT%H:%M:%S").to_string();
        conn.execute("DELETE FROM pages WHERE deleted_at IS NOT NULL AND deleted_at < ?1", params![before])
            .map_err(|e| e.to_string())?
    } else {
        0
    };
    crate::db::set_setting(conn, TRASH_SWEPT_KEY, &today)?;
    Ok(gone)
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
/// A line of Markdown in plain words: no list, quote or heading marks before it,
/// no emphasis, code or link marks inside it.
fn strip_line(line: &str) -> String {
    let mut l = line.trim();
    l = l.trim_start_matches('#').trim_start_matches('>').trim_start();
    for bullet in ["- ", "* ", "+ "] {
        if let Some(rest) = l.strip_prefix(bullet) {
            l = rest;
            break;
        }
    }
    // "1. item" or "1) item" -> "item"
    if let Some(i) = l.find(['.', ')']) {
        if i > 0 && l[..i].chars().all(|c| c.is_ascii_digit()) && l[i + 1..].starts_with(' ') {
            l = &l[i + 2..];
        }
    }
    for task in ["[ ] ", "[x] ", "[X] "] {
        if let Some(rest) = l.strip_prefix(task) {
            l = rest;
        }
    }
    inline_plain(l).trim().to_string()
}

/// `[text](url)` and `![alt](url)` keep their words; `*`, `~~`, `__`, `==` and
/// backticks go; `<tags>` go.
fn inline_plain(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let next = chars.get(i + 1).copied();
        match c {
            '\\' if next.is_some() => {
                out.push(next.unwrap());
                i += 2;
                continue;
            }
            '!' if next == Some('[') => {}
            '[' => {
                // A link: its text, without the address.
                if let Some(close) = chars[i + 1..].iter().position(|&x| x == ']').map(|p| p + i + 1) {
                    if chars.get(close + 1) == Some(&'(') {
                        if let Some(end) = chars[close + 1..].iter().position(|&x| x == ')').map(|p| p + close + 1) {
                            out.extend(&chars[i + 1..close]);
                            i = end + 1;
                            continue;
                        }
                    }
                }
                out.push(c);
            }
            '<' => match chars[i + 1..].iter().position(|&x| x == '>') {
                Some(p) if chars.get(i + 1).is_some_and(|x| x.is_ascii_alphabetic() || *x == '/') => i += p + 1,
                _ => out.push(c),
            },
            '*' | '`' => {}
            '~' | '=' if next == Some(c) => i += 1,
            '_' if next == Some('_') => i += 1,
            _ => out.push(c),
        }
        i += 1;
    }
    out
}

/// A rule (`---`, `***`, `___`) shows no words.
fn is_rule(line: &str) -> bool {
    let l: String = line.chars().filter(|c| !c.is_whitespace()).collect();
    l.len() >= 3 && (l.chars().all(|c| c == '-') || l.chars().all(|c| c == '*') || l.chars().all(|c| c == '_'))
}

/// A note's preview: the first line of its text in plain words (leaving out its
/// title when the text opens with it), then "…" when more follows.
pub fn excerpt(md: &str, title: &str, max: usize) -> String {
    let mut in_code = false;
    let mut lines = md
        .lines()
        .filter(|l| {
            if l.trim_start().starts_with("```") {
                in_code = !in_code;
                return false;
            }
            !in_code && !is_rule(l)
        })
        .map(strip_line)
        .filter(|l| !l.is_empty())
        .peekable();
    let title = title.trim().to_lowercase();
    if !title.is_empty() && lines.peek().is_some_and(|l| l.to_lowercase() == title) {
        lines.next();
    }
    let Some(first) = lines.next() else { return String::new() };
    let more = lines.next().is_some();
    let cut: String = first.chars().take(max).collect();
    if more || cut.chars().count() < first.chars().count() {
        format!("{}…", cut.trim_end())
    } else {
        first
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
    fn a_save_over_a_note_changed_since_it_was_opened_is_refused() {
        let c = db();
        let opened = create_page(&c, None, "List", "- eggs", "user").unwrap();
        assert_eq!(opened.hash, hash("- eggs"));
        assert_eq!(opened.hash.len(), 128, "SHA-512, in hex");
        // Meanwhile an assistant adds a line (MCP saves carry no base).
        update_page(&c, opened.id, &PagePatch { content: Some("- eggs\n\n- milk".into()), ..Default::default() }).unwrap();

        let stale = PagePatch { content: Some("- eggs\n- bread".into()), base: Some(opened.hash.clone()), ..Default::default() };
        assert!(update_page(&c, opened.id, &stale).unwrap_err().starts_with(CONFLICT));
        assert_eq!(get_page(&c, opened.id).unwrap().content, "- eggs\n\n- milk", "the assistant's line is kept");

        let now = get_page(&c, opened.id).unwrap();
        let saved = update_page(&c, opened.id, &PagePatch { content: Some("- eggs\n\n- milk\n- bread".into()), base: Some(now.hash), ..Default::default() }).unwrap();
        assert_eq!(saved.hash, hash("- eggs\n\n- milk\n- bread"), "the next save starts from it");
        // Only the text is checked: a title saved with an old base goes in.
        let titled = PagePatch { title: Some("Shopping".into()), base: Some(opened.hash), ..Default::default() };
        assert_eq!(update_page(&c, opened.id, &titled).unwrap().title, "Shopping");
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
                tags: Some(vec!["#mvp".into(), "MVP".into(), " ".into(), "ui".into()]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(p.status.as_deref(), Some("active"));
        assert_eq!(p.tags, vec!["mvp", "ui"]);

        let bad_status = PagePatch { status: Some("later".into()), ..Default::default() };
        assert!(update_page(&c, p.id, &bad_status).is_err());

        let cleared = PagePatch { status: Some(" ".into()), ..Default::default() };
        assert_eq!(update_page(&c, p.id, &cleared).unwrap().status, None);
    }

    #[test]
    fn spaces_take_colours_in_turn_and_notes_show_their_next_session() {
        let c = db();
        let a = create_space(&c, "a").unwrap();
        let b = create_space(&c, "b").unwrap();
        assert_eq!((a.color.as_deref(), b.color.as_deref()), (Some("indigo"), Some("amber")));
        set_space_color(&c, a.id, "rose").unwrap();
        assert_eq!(list_spaces(&c).unwrap()[0].color.as_deref(), Some("rose"));
        assert!(set_space_color(&c, a.id, "pink").is_err());
        set_space_icon(&c, a.id, Some("book-open")).unwrap();
        assert_eq!(list_spaces(&c).unwrap()[0].icon.as_deref(), Some("book-open"));
        assert!(set_space_icon(&c, a.id, Some("<svg>")).is_err());
        set_space_icon(&c, a.id, None).unwrap();
        assert_eq!(list_spaces(&c).unwrap()[0].icon, None);
        assert_eq!(list_spaces(&c).unwrap()[0].description, "");
        set_space_description(&c, a.id, "  Client work, invoices.  ").unwrap();
        assert_eq!(list_spaces(&c).unwrap()[0].description, "Client work, invoices.");
        assert!(set_space_description(&c, 999, "x").is_err());

        let p = create_page(&c, None, "Report", "", "user").unwrap();
        let plan = |day: &str| crate::sessions::SessionInput {
            day: day.into(),
            page_ids: vec![p.id],
            ..Default::default()
        };
        crate::sessions::create(&c, &plan("2026-12-03"), "user").unwrap();
        crate::sessions::create(&c, &plan("2026-12-01"), "user").unwrap();
        let next = |c: &Connection| list_pages(c, Scope::Inbox).unwrap()[0].next_session.clone();
        assert_eq!(next(&c).as_deref(), Some("2026-12-01"));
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

    /// A page put in the trash at a given time (UTC, as the trash keeps it).
    fn trashed_at(c: &Connection, title: &str, at: &str) -> i64 {
        let p = create_page(c, None, title, "", "user").unwrap();
        trash_page(c, p.id).unwrap();
        c.execute("UPDATE pages SET deleted_at = ?1 WHERE id = ?2", params![at, p.id]).unwrap();
        p.id
    }

    fn utc(s: &str) -> chrono::DateTime<chrono::Utc> {
        chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").unwrap().and_utc()
    }

    #[test]
    fn the_trash_is_swept_once_a_day_of_the_notes_left_there_too_long() {
        let c = db();
        let live = create_page(&c, None, "live", "", "user").unwrap();
        let old = trashed_at(&c, "old", "2026-11-01T08:00:00.000Z");
        let recent = trashed_at(&c, "recent", "2026-11-25T08:00:00.000Z");
        assert_eq!(trash_days(&c), 30, "a month by default");

        // A month after "old" went in, it goes for good; "recent" stays.
        assert_eq!(sweep_trash(&c, utc("2026-12-01T09:00")).unwrap(), 1);
        assert!(list_trash(&c).unwrap().iter().all(|p| p.id != old));
        assert!(list_trash(&c).unwrap().iter().any(|p| p.id == recent));

        // Run again the same day, it does nothing, even with a note now too old.
        c.execute("UPDATE pages SET deleted_at = '2026-10-01T08:00:00.000Z' WHERE id = ?1", params![recent]).unwrap();
        assert_eq!(sweep_trash(&c, utc("2026-12-01T23:59")).unwrap(), 0);
        assert_eq!(list_trash(&c).unwrap().len(), 1);

        // The next day it runs again; then nothing is left to do.
        assert_eq!(sweep_trash(&c, utc("2026-12-02T00:01")).unwrap(), 1);
        assert_eq!(sweep_trash(&c, utc("2026-12-03T00:01")).unwrap(), 0);
        assert!(list_trash(&c).unwrap().is_empty());
        assert!(get_page(&c, live.id).is_ok(), "the notes out of the trash are never swept");
    }

    #[test]
    fn the_days_kept_in_the_trash_change_today_and_never_is_never() {
        let c = db();
        let p = trashed_at(&c, "ten days", "2026-11-21T08:00:00.000Z");
        assert_eq!(sweep_trash(&c, utc("2026-12-01T09:00")).unwrap(), 0);
        // Fewer days: taken into account the same day.
        set_trash_days(&c, 7).unwrap();
        assert_eq!(sweep_trash(&c, utc("2026-12-01T10:00")).unwrap(), 1);

        let q = trashed_at(&c, "kept", "2020-01-01T08:00:00.000Z");
        set_trash_days(&c, 0).unwrap();
        assert_eq!(sweep_trash(&c, utc("2026-12-02T09:00")).unwrap(), 0);
        assert!(list_trash(&c).unwrap().iter().any(|x| x.id == q));
        assert!(set_trash_days(&c, -1).is_err());
        assert!(set_trash_days(&c, 366).is_err());
        let _ = p;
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
    fn pinned_notes_keep_their_order_and_leave_with_the_trash() {
        let c = db();
        let a = create_page(&c, None, "a", "", "user").unwrap();
        let b = create_page(&c, None, "b", "", "user").unwrap();
        let pinned = |c: &Connection| list_pages(c, Scope::Pinned).unwrap().into_iter().map(|p| p.id).collect::<Vec<_>>();
        pin_page(&c, b.id, true).unwrap();
        pin_page(&c, a.id, true).unwrap();
        pin_page(&c, b.id, true).unwrap();
        assert_eq!(pinned(&c), [b.id, a.id], "in the order pinned; pinned again, it stays put");
        assert!(get_page(&c, a.id).unwrap().pinned);
        assert_eq!(get_page(&c, a.id).unwrap().updated_at, a.updated_at, "pinning is not an edit");

        trash_page(&c, b.id).unwrap();
        assert_eq!(pinned(&c), [a.id]);
        assert!(pin_page(&c, b.id, false).is_err(), "in the trash");
        restore_page(&c, b.id).unwrap();
        assert_eq!(pinned(&c), [b.id, a.id], "restored, it is back in its place");

        pin_page(&c, b.id, false).unwrap();
        assert_eq!(pinned(&c), [a.id]);
        assert!(!list_pages(&c, Scope::Inbox).unwrap().iter().find(|p| p.id == b.id).unwrap().pinned);
        assert!(serde_json::from_str::<Scope>(r#""pinned""#).is_ok());
    }

    #[test]
    fn a_preview_is_the_first_line_in_plain_words() {
        let md = "# Plan\n\n**Call** [Bob](https://x.y) about ~~the~~ `budget` *today*\n- [ ] second";
        assert_eq!(excerpt(md, "Plan", 160), "Call Bob about the budget today…");
        assert_eq!(excerpt("> just one line", "", 160), "just one line");
        assert_eq!(excerpt("```\ncode\n```\n---\n1. first item", "", 160), "first item");
        assert_eq!(excerpt("a long line", "", 6), "a long…");
        assert_eq!(excerpt("", "x", 160), "");
    }

    #[test]
    fn accepts_frontend_json_shapes() {
        // Exactly what src/lib/notes.ts sends.
        assert!(matches!(serde_json::from_str::<Scope>(r#""inbox""#).unwrap(), Scope::Inbox));
        assert!(matches!(serde_json::from_str::<Scope>(r#""all""#).unwrap(), Scope::All));
        assert!(matches!(serde_json::from_str::<Scope>(r#"{"space":3}"#).unwrap(), Scope::Space(3)));
        let p: PagePatch =
            serde_json::from_str(r#"{"status":"","tags":["a"]}"#).unwrap();
        assert_eq!(p.status.as_deref(), Some(""));
        assert!(p.title.is_none());
    }
}
