//! Day tasks: a title on a calendar day (`YYYY-MM-DD`, local), no time.
//! Plain functions over a SQLite connection, shared with the future `--mcp` mode.
//!
//! Every task has its own page (a note) for details: created with the task, titles kept
//! in sync both ways. Trashing that page hides the task; deleting the task trashes the page.
//!
//! The local "today" always comes from the caller: the frontend knows the user's
//! timezone, and keeping it a parameter makes carry-over testable.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::notes::{self, NOW, Result, valid_date};

pub const CARRY_OVER_KEY: &str = "carry_over_tasks";
const MAX_TITLE: usize = 500;

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

#[derive(Debug, Serialize)]
pub struct Task {
    pub id: i64,
    pub title: String,
    pub date: String,
    pub done: bool,
    pub done_at: Option<String>,
    pub page_id: Option<i64>,
    /// First day the task was planned on, when carry-over moved it since.
    pub carried_from: Option<String>,
    pub position: i64,
    pub source: String,
    pub created_at: String,
    /// From the task's note: the start of its text and its next step, for previews.
    pub excerpt: String,
    pub next_step: Option<String>,
}

/// Fields to change; absent ones are left alone.
#[derive(Debug, Default, Deserialize)]
pub struct TaskPatch {
    pub title: Option<String>,
    pub date: Option<String>,
    pub done: Option<bool>,
}

const COLS: &str = "t.id, t.title, t.date, t.done, t.done_at, t.page_id, t.carried_from, t.position, t.source, t.created_at,
                    COALESCE(p.content, ''), p.next_step";
/// Tasks whose page is in the trash are hidden until it is restored.
const VISIBLE: &str = "FROM tasks t LEFT JOIN pages p ON p.id = t.page_id
                       WHERE (t.page_id IS NULL OR p.deleted_at IS NULL)";

fn from_row(r: &Row) -> rusqlite::Result<Task> {
    Ok(Task {
        id: r.get(0)?,
        title: r.get(1)?,
        date: r.get(2)?,
        done: r.get::<_, i64>(3)? != 0,
        done_at: r.get(4)?,
        page_id: r.get(5)?,
        carried_from: r.get(6)?,
        position: r.get(7)?,
        source: r.get(8)?,
        created_at: r.get(9)?,
        excerpt: notes::excerpt(&r.get::<_, String>(10)?, 160),
        next_step: r.get(11)?,
    })
}

fn check_date(d: &str) -> Result<()> {
    if valid_date(d) { Ok(()) } else { Err(format!("Invalid date '{d}', expected YYYY-MM-DD")) }
}

fn clean_title(t: &str) -> Result<String> {
    let t = t.trim();
    if t.is_empty() {
        return Err("Task title is empty".into());
    }
    Ok(t.chars().take(MAX_TITLE).collect())
}

fn next_position(conn: &Connection, date: &str) -> Result<i64> {
    conn.query_row("SELECT COALESCE(MAX(position), -1) + 1 FROM tasks WHERE date = ?1", params![date], |r| {
        r.get(0)
    })
    .map_err(err)
}

pub fn get_task(conn: &Connection, id: i64) -> Result<Task> {
    conn.query_row(&format!("SELECT {COLS} FROM tasks t LEFT JOIN pages p ON p.id = t.page_id WHERE t.id = ?1"), params![id], from_row)
        .optional()
        .map_err(err)?
        .ok_or_else(|| format!("Task {id} not found"))
}

/// Tasks between two days included, by day, open tasks first, then in list order.
pub fn list_range(conn: &Connection, from: &str, to: &str) -> Result<Vec<Task>> {
    check_date(from)?;
    check_date(to)?;
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {COLS} {VISIBLE} AND t.date BETWEEN ?1 AND ?2
             ORDER BY t.date, t.done, t.position, t.id"
        ))
        .map_err(err)?;
    stmt.query_map(params![from, to], from_row)
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)
}

/// Creates the task and its page. An existing page can be given instead (MCP capture).
pub fn create_task(conn: &Connection, title: &str, date: &str, page_id: Option<i64>, source: &str) -> Result<Task> {
    check_date(date)?;
    let title = clean_title(title)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    let page_id = match page_id {
        Some(id) => id,
        None => notes::create_page(&tx, None, &title, "", source)?.id,
    };
    let position = next_position(&tx, date)?;
    tx.execute(
        "INSERT INTO tasks (title, date, page_id, position, source) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![title, date, page_id, position, source],
    )
    .map_err(err)?;
    let id = tx.last_insert_rowid();
    tx.commit().map_err(err)?;
    get_task(conn, id)
}

/// The page of a task, created on the spot for tasks that predate pages.
pub fn ensure_page(conn: &Connection, id: i64) -> Result<i64> {
    let task = get_task(conn, id)?;
    if let Some(pid) = task.page_id {
        let live: bool = conn
            .query_row("SELECT EXISTS(SELECT 1 FROM pages WHERE id = ?1 AND deleted_at IS NULL)", params![pid], |r| {
                r.get(0)
            })
            .map_err(err)?;
        if live {
            return Ok(pid);
        }
    }
    let page = notes::create_page(conn, None, &task.title, "", "task")?;
    conn.execute("UPDATE tasks SET page_id = ?1 WHERE id = ?2", params![page.id, id]).map_err(err)?;
    Ok(page.id)
}

/// The task a page belongs to, if any (and if the page is not in the trash).
pub fn task_for_page(conn: &Connection, page_id: i64) -> Result<Option<Task>> {
    conn.query_row(&format!("SELECT {COLS} {VISIBLE} AND t.page_id = ?1 LIMIT 1"), params![page_id], from_row)
        .optional()
        .map_err(err)
}

pub fn update_task(conn: &Connection, id: i64, patch: &TaskPatch) -> Result<Task> {
    let current = get_task(conn, id)?;
    if let Some(t) = &patch.title {
        let title = clean_title(t)?;
        conn.execute("UPDATE tasks SET title = ?1 WHERE id = ?2", params![title, id]).map_err(err)?;
        if let Some(pid) = current.page_id {
            conn.execute(&format!("UPDATE pages SET title = ?1, updated_at = {NOW} WHERE id = ?2"), params![title, pid])
                .map_err(err)?;
        }
    }
    if let Some(d) = &patch.date {
        check_date(d)?;
        if *d != current.date {
            // Moving by hand is a new plan: it goes to the end of that day, and is no longer "carried".
            let position = next_position(conn, d)?;
            conn.execute(
                "UPDATE tasks SET date = ?1, position = ?2, carried_from = NULL WHERE id = ?3",
                params![d, position, id],
            )
            .map_err(err)?;
        }
    }
    if let Some(done) = patch.done {
        let sql = format!(
            "UPDATE tasks SET done = ?1, done_at = CASE WHEN ?1 = 1 THEN {NOW} ELSE NULL END WHERE id = ?2"
        );
        conn.execute(&sql, params![done as i64, id]).map_err(err)?;
        // "Done" is the page's status: done sets it, undone clears it (other statuses stay).
        if let Some(pid) = current.page_id {
            conn.execute(
                &format!(
                    "UPDATE pages SET status = CASE WHEN ?1 = 1 THEN 'done'
                       WHEN status = 'done' THEN NULL ELSE status END, updated_at = {NOW} WHERE id = ?2"
                ),
                params![done as i64, pid],
            )
            .map_err(err)?;
        }
    }
    conn.execute(&format!("UPDATE tasks SET updated_at = {NOW} WHERE id = ?1"), params![id]).map_err(err)?;
    get_task(conn, id)
}

/// Deletes the task and moves its page to the trash, where it can still be restored as a note.
pub fn delete_task(conn: &Connection, id: i64) -> Result<()> {
    let task = get_task(conn, id)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    tx.execute("DELETE FROM tasks WHERE id = ?1", params![id]).map_err(err)?;
    if let Some(pid) = task.page_id {
        tx.execute(&format!("UPDATE pages SET deleted_at = {NOW} WHERE id = ?1 AND deleted_at IS NULL"), params![pid])
            .map_err(err)?;
    }
    tx.commit().map_err(err)
}

/// Sets the list order of one day from the given ids (first = top).
pub fn reorder(conn: &Connection, date: &str, ids: &[i64]) -> Result<()> {
    check_date(date)?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute("UPDATE tasks SET position = ?1 WHERE id = ?2 AND date = ?3", params![i as i64, id, date])
            .map_err(err)?;
    }
    tx.commit().map_err(err)
}

/// Moves every unfinished task from a past day to `today`, keeping their order,
/// and remembers the day each was first planned on. Returns how many moved.
/// Does nothing when the user turned carry-over off.
pub fn carry_over(conn: &Connection, today: &str) -> Result<usize> {
    check_date(today)?;
    if !crate::db::setting_enabled(conn, CARRY_OVER_KEY) {
        return Ok(0);
    }
    let tx = conn.unchecked_transaction().map_err(err)?;
    let late: Vec<i64> = {
        let mut stmt = tx
            .prepare("SELECT id FROM tasks WHERE done = 0 AND date < ?1 ORDER BY date, position, id")
            .map_err(err)?;
        stmt.query_map(params![today], |r| r.get(0)).map_err(err)?.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    // Carried tasks go first: they were planned before today's own tasks.
    if !late.is_empty() {
        tx.execute(
            "UPDATE tasks SET position = position + ?1 WHERE date = ?2",
            params![late.len() as i64, today],
        )
        .map_err(err)?;
    }
    for (i, id) in late.iter().enumerate() {
        tx.execute(
            &format!(
                "UPDATE tasks SET carried_from = COALESCE(carried_from, date), date = ?1, position = ?2,
                 updated_at = {NOW} WHERE id = ?3"
            ),
            params![today, i as i64, id],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(late.len())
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

    fn titles(c: &Connection, day: &str) -> Vec<String> {
        list_range(c, day, day).unwrap().into_iter().map(|t| t.title).collect()
    }

    #[test]
    fn create_list_and_validate() {
        let c = db();
        create_task(&c, " Buy milk ", "2026-11-26", None, "user").unwrap();
        create_task(&c, "Call Sam", "2026-11-26", None, "user").unwrap();
        create_task(&c, "Later", "2026-11-28", None, "user").unwrap();
        assert_eq!(titles(&c, "2026-11-26"), vec!["Buy milk", "Call Sam"]);
        assert_eq!(list_range(&c, "2026-11-01", "2026-11-30").unwrap().len(), 3);
        assert!(create_task(&c, "  ", "2026-11-26", None, "user").is_err());
        assert!(create_task(&c, "x", "26/11/2026", None, "user").is_err());
    }

    #[test]
    fn done_tasks_sink_and_track_time() {
        let c = db();
        let a = create_task(&c, "a", "2026-11-26", None, "user").unwrap();
        create_task(&c, "b", "2026-11-26", None, "user").unwrap();
        let a = update_task(&c, a.id, &TaskPatch { done: Some(true), ..Default::default() }).unwrap();
        assert!(a.done && a.done_at.is_some());
        assert_eq!(titles(&c, "2026-11-26"), vec!["b", "a"]);
        let a = update_task(&c, a.id, &TaskPatch { done: Some(false), ..Default::default() }).unwrap();
        assert!(!a.done && a.done_at.is_none());
    }

    #[test]
    fn done_is_the_page_status() {
        let c = db();
        let t = create_task(&c, "a", "2026-11-26", None, "user").unwrap();
        let pid = t.page_id.unwrap();
        let status = |c: &Connection| notes::get_page(c, pid).unwrap().status;
        update_task(&c, t.id, &TaskPatch { done: Some(true), ..Default::default() }).unwrap();
        assert_eq!(status(&c).as_deref(), Some("done"));
        update_task(&c, t.id, &TaskPatch { done: Some(false), ..Default::default() }).unwrap();
        assert_eq!(status(&c), None);

        let patch = |s: &str| notes::PagePatch { status: Some(s.into()), ..Default::default() };
        notes::update_page(&c, pid, &patch("done")).unwrap();
        assert!(get_task(&c, t.id).unwrap().done);
        notes::update_page(&c, pid, &patch("active")).unwrap();
        assert!(!get_task(&c, t.id).unwrap().done);
    }

    #[test]
    fn tasks_carry_their_note_preview() {
        let c = db();
        let t = create_task(&c, "a", "2026-11-26", None, "user").unwrap();
        let patch = notes::PagePatch {
            content: Some("# Plan
Call **Sam**".into()),
            next_step: Some("Book the room".into()),
            ..Default::default()
        };
        notes::update_page(&c, t.page_id.unwrap(), &patch).unwrap();
        let t = &list_range(&c, "2026-11-26", "2026-11-26").unwrap()[0];
        assert_eq!(t.excerpt, "Plan · Call Sam");
        assert_eq!(t.next_step.as_deref(), Some("Book the room"));
    }

    #[test]
    fn moving_and_reordering() {
        let c = db();
        let a = create_task(&c, "a", "2026-11-26", None, "user").unwrap();
        let b = create_task(&c, "b", "2026-11-26", None, "user").unwrap();
        create_task(&c, "c", "2026-11-27", None, "user").unwrap();
        reorder(&c, "2026-11-26", &[b.id, a.id]).unwrap();
        assert_eq!(titles(&c, "2026-11-26"), vec!["b", "a"]);
        update_task(&c, a.id, &TaskPatch { date: Some("2026-11-27".into()), ..Default::default() }).unwrap();
        assert_eq!(titles(&c, "2026-11-27"), vec!["c", "a"]);
        delete_task(&c, b.id).unwrap();
        assert!(titles(&c, "2026-11-26").is_empty());
    }

    #[test]
    fn carry_over_moves_open_tasks_to_today() {
        let c = db();
        create_task(&c, "old open", "2026-11-20", None, "user").unwrap();
        let done = create_task(&c, "old done", "2026-11-20", None, "user").unwrap();
        update_task(&c, done.id, &TaskPatch { done: Some(true), ..Default::default() }).unwrap();
        create_task(&c, "yesterday", "2026-11-25", None, "user").unwrap();
        create_task(&c, "today", "2026-11-26", None, "user").unwrap();
        create_task(&c, "future", "2026-11-30", None, "user").unwrap();

        assert_eq!(carry_over(&c, "2026-11-26").unwrap(), 2);
        assert_eq!(titles(&c, "2026-11-26"), vec!["old open", "yesterday", "today"]);
        let moved = list_range(&c, "2026-11-26", "2026-11-26").unwrap();
        assert_eq!(moved[0].carried_from.as_deref(), Some("2026-11-20"));
        assert_eq!(moved[2].carried_from, None);
        assert_eq!(titles(&c, "2026-11-20"), vec!["old done"]);

        // Next day: the first planned day is kept, and running twice is harmless.
        assert_eq!(carry_over(&c, "2026-11-27").unwrap(), 3);
        assert_eq!(carry_over(&c, "2026-11-27").unwrap(), 0);
        let moved = list_range(&c, "2026-11-27", "2026-11-27").unwrap();
        assert_eq!(moved[0].carried_from.as_deref(), Some("2026-11-20"));
        assert_eq!(moved[2].carried_from.as_deref(), Some("2026-11-26"));
    }

    #[test]
    fn carry_over_respects_the_setting() {
        let c = db();
        create_task(&c, "old", "2026-11-20", None, "user").unwrap();
        crate::db::set_setting(&c, CARRY_OVER_KEY, "0").unwrap();
        assert_eq!(carry_over(&c, "2026-11-26").unwrap(), 0);
        assert_eq!(titles(&c, "2026-11-20"), vec!["old"]);
    }

    #[test]
    fn each_task_has_a_linked_page() {
        let c = db();
        let t = create_task(&c, "Call the bank", "2026-11-26", None, "user").unwrap();
        let pid = t.page_id.expect("page created with the task");
        assert_eq!(notes::get_page(&c, pid).unwrap().title, "Call the bank");
        assert_eq!(task_for_page(&c, pid).unwrap().unwrap().id, t.id);
        assert_eq!(ensure_page(&c, t.id).unwrap(), pid);

        // Titles stay in sync both ways.
        update_task(&c, t.id, &TaskPatch { title: Some("Call the bank at 9".into()), ..Default::default() })
            .unwrap();
        assert_eq!(notes::get_page(&c, pid).unwrap().title, "Call the bank at 9");
        notes::update_page(&c, pid, &notes::PagePatch { title: Some("Bank: loan".into()), ..Default::default() })
            .unwrap();
        assert_eq!(get_task(&c, t.id).unwrap().title, "Bank: loan");

        // Trashing the page hides the task; restoring brings it back.
        notes::trash_page(&c, pid).unwrap();
        assert!(titles(&c, "2026-11-26").is_empty());
        assert!(task_for_page(&c, pid).unwrap().is_none());
        notes::restore_page(&c, pid).unwrap();
        assert_eq!(titles(&c, "2026-11-26"), vec!["Bank: loan"]);

        // Deleting the task trashes its page; purging the trash leaves nothing behind.
        delete_task(&c, t.id).unwrap();
        assert!(notes::get_page(&c, pid).is_err());
        assert_eq!(notes::list_trash(&c).unwrap().len(), 1);
        let u = create_task(&c, "Other", "2026-11-26", None, "user").unwrap();
        notes::trash_page(&c, u.page_id.unwrap()).unwrap();
        notes::purge(&c, None).unwrap();
        assert!(get_task(&c, u.id).is_err(), "purging the page removes its task");
    }

    #[test]
    fn old_tasks_get_a_page_on_demand() {
        let c = db();
        c.execute("INSERT INTO tasks (title, date) VALUES ('legacy', '2026-11-26')", []).unwrap();
        let id = c.last_insert_rowid();
        let pid = ensure_page(&c, id).unwrap();
        assert_eq!(notes::get_page(&c, pid).unwrap().title, "legacy");
        assert_eq!(get_task(&c, id).unwrap().page_id, Some(pid));
    }

    #[test]
    fn accepts_frontend_json_shapes() {
        let p: TaskPatch = serde_json::from_str(r#"{"done":true}"#).unwrap();
        assert_eq!(p.done, Some(true));
        assert!(p.title.is_none() && p.date.is_none());
    }
}
