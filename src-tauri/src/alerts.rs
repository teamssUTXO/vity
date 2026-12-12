//! Alerts (reminders, in the app): a message shown at a local date and time, optionally
//! repeating; in a corner card, or full screen when important.
//! Plain functions over a SQLite connection, shared with the `--mcp` server.
//!
//! Times are local and minute-precise: `fire_at` is "YYYY-MM-DDTHH:MM". A snooze
//! stores the exact local moment it ends ("YYYY-MM-DDTHH:MM:SS"). Both compare as
//! text with "now", formatted the same way. "Now" always comes from the caller,
//! which keeps the logic testable.
//!
//! States: `pending` → `fired` (on screen) → `done`, or back to `pending` when
//! snoozed or when a repeating alert moves to its next time. A reminder never
//! changes its note: it only points to it.

use chrono::{Datelike, Duration, NaiveDateTime, Weekday};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::notes::{NOW, Result};

pub const RECURRENCES: [&str; 3] = ["daily", "weekdays", "weekly"];
const FIRE_AT: &str = "%Y-%m-%dT%H:%M";
const MAX_MESSAGE: usize = 500;

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

#[derive(Debug, Serialize)]
pub struct Alert {
    pub id: i64,
    pub message: String,
    pub fire_at: String,
    pub recurrence: Option<String>,
    pub snoozed_until: Option<String>,
    pub page_id: Option<i64>,
    /// Title of the linked note, when there is one (and it is not in the trash).
    pub page_title: Option<String>,
    pub important: bool,
    pub state: String,
    pub source: String,
    pub created_at: String,
    /// Last change: for a done alert, when it was answered.
    pub updated_at: String,
}

/// What the user sets on an alert.
#[derive(Debug, Default, Deserialize)]
pub struct AlertInput {
    pub message: String,
    pub fire_at: String,
    pub recurrence: Option<String>,
    pub page_id: Option<i64>,
    #[serde(default)]
    pub important: bool,
}

const COLS: &str = "a.id, a.message, a.fire_at, a.recurrence, a.snoozed_until, a.page_id,
                    CASE WHEN p.deleted_at IS NULL THEN p.title END, a.state, a.source, a.created_at,
                    a.updated_at, a.important";
const FROM: &str = "FROM alerts a LEFT JOIN pages p ON p.id = a.page_id";

fn from_row(r: &Row) -> rusqlite::Result<Alert> {
    Ok(Alert {
        id: r.get(0)?,
        message: r.get(1)?,
        fire_at: r.get(2)?,
        recurrence: r.get(3)?,
        snoozed_until: r.get(4)?,
        page_id: r.get(5)?,
        page_title: r.get(6)?,
        state: r.get(7)?,
        source: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
        important: r.get(11)?,
    })
}

/// Local "now" in the format alerts compare against.
pub fn local_now() -> String {
    chrono::Local::now().naive_local().format("%Y-%m-%dT%H:%M:%S").to_string()
}

fn parse_fire_at(s: &str) -> Result<NaiveDateTime> {
    NaiveDateTime::parse_from_str(s, FIRE_AT).map_err(|_| format!("Invalid time '{s}', expected YYYY-MM-DDTHH:MM"))
}

fn parse_now(now: &str) -> Result<NaiveDateTime> {
    NaiveDateTime::parse_from_str(now, "%Y-%m-%dT%H:%M:%S").map_err(|_| format!("Invalid now '{now}'"))
}

fn clean(input: &AlertInput) -> Result<(String, String, Option<String>)> {
    let message = input.message.trim();
    if message.is_empty() {
        return Err("Alert message is empty".into());
    }
    if message.chars().count() > MAX_MESSAGE {
        return Err(format!("Alert message is longer than {MAX_MESSAGE} characters"));
    }
    let fire_at = parse_fire_at(input.fire_at.trim())?.format(FIRE_AT).to_string();
    let recurrence = match input.recurrence.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(r) if RECURRENCES.contains(&r) => Some(r.to_string()),
        Some(r) => return Err(format!("Unknown repeat '{r}', expected one of {RECURRENCES:?}")),
    };
    Ok((message.to_string(), fire_at, recurrence))
}

pub fn get(conn: &Connection, id: i64) -> Result<Alert> {
    conn.query_row(&format!("SELECT {COLS} {FROM} WHERE a.id = ?1"), params![id], from_row)
        .optional()
        .map_err(err)?
        .ok_or_else(|| format!("Alert {id} not found"))
}

pub fn create(conn: &Connection, input: &AlertInput, source: &str) -> Result<Alert> {
    let (message, fire_at, recurrence) = clean(input)?;
    conn.execute(
        "INSERT INTO alerts (message, fire_at, recurrence, page_id, important, source)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![message, fire_at, recurrence, input.page_id, input.important, source],
    )
    .map_err(err)?;
    get(conn, conn.last_insert_rowid())
}

/// Changes an alert; it is planned again from its (new) time.
pub fn update(conn: &Connection, id: i64, input: &AlertInput) -> Result<Alert> {
    let (message, fire_at, recurrence) = clean(input)?;
    let n = conn
        .execute(
            &format!(
                "UPDATE alerts SET message = ?1, fire_at = ?2, recurrence = ?3, page_id = ?4, important = ?5,
                   snoozed_until = NULL, state = 'pending', updated_at = {NOW} WHERE id = ?6"
            ),
            params![message, fire_at, recurrence, input.page_id, input.important, id],
        )
        .map_err(err)?;
    if n == 0 {
        return Err(format!("Alert {id} not found"));
    }
    get(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM alerts WHERE id = ?1", params![id]).map_err(err)?;
    Ok(())
}

/// Soonest first. `limit` -1 means all.
fn list(conn: &Connection, filter: &str, limit: i64, offset: i64) -> Result<Vec<Alert>> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {COLS} {FROM} WHERE {filter} ORDER BY COALESCE(a.snoozed_until, a.fire_at), a.id
             LIMIT ?1 OFFSET ?2"
        ))
        .map_err(err)?;
    stmt.query_map(params![limit, offset.max(0)], from_row)
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)
}

/// Alerts still to come or on screen, soonest first, a page at a time.
pub fn list_upcoming(conn: &Connection, limit: i64, offset: i64) -> Result<Vec<Alert>> {
    list(conn, "a.state IN ('pending', 'fired')", limit, offset)
}

/// One answer to a reminder: "done", or "snoozed" (put off).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LogEntry {
    pub id: i64,
    pub alert_id: Option<i64>,
    pub message: String,
    pub action: String,
    /// Local time, `YYYY-MM-DDTHH:MM:SS`.
    pub at: String,
}

fn log(conn: &Connection, alert: &Alert, action: &str, now: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO alert_log (alert_id, message, action, at) VALUES (?1, ?2, ?3, ?4)",
        params![alert.id, alert.message, action, now],
    )
    .map_err(err)?;
    Ok(())
}

/// Answers lately, most recent first.
pub fn list_recent(conn: &Connection, limit: i64) -> Result<Vec<LogEntry>> {
    let mut stmt = conn
        .prepare("SELECT id, alert_id, message, action, at FROM alert_log ORDER BY at DESC, id DESC LIMIT ?1")
        .map_err(err)?;
    stmt.query_map(params![limit], |r| {
        Ok(LogEntry { id: r.get(0)?, alert_id: r.get(1)?, message: r.get(2)?, action: r.get(3)?, at: r.get(4)? })
    })
    .map_err(err)?
    .collect::<rusqlite::Result<_>>()
    .map_err(err)
}

/// A reminder's place on a day, for the review: when it was done, or when it is due.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DayMark {
    pub alert_id: Option<i64>,
    pub message: String,
    /// Local `YYYY-MM-DDTHH:MM`.
    pub at: String,
    pub done: bool,
    pub important: bool,
    pub page_title: Option<String>,
}

/// The reminders of the days `from` to `to` (local `YYYY-MM-DD`, both included): those
/// done then, at the time they were done, and those still to come then, at their time.
pub fn marks_between(conn: &Connection, from: &str, to: &str) -> Result<Vec<DayMark>> {
    let mut stmt = conn
        .prepare(
            "SELECT l.alert_id, l.message, substr(l.at, 1, 16), 1, COALESCE(a.important, 0),
                    CASE WHEN p.deleted_at IS NULL THEN p.title END
             FROM alert_log l LEFT JOIN alerts a ON a.id = l.alert_id LEFT JOIN pages p ON p.id = a.page_id
             WHERE l.action = 'done' AND substr(l.at, 1, 10) BETWEEN ?1 AND ?2
             UNION ALL
             SELECT a.id, a.message, substr(COALESCE(a.snoozed_until, a.fire_at), 1, 16), 0, a.important,
                    CASE WHEN p.deleted_at IS NULL THEN p.title END
             FROM alerts a LEFT JOIN pages p ON p.id = a.page_id
             WHERE a.state IN ('pending', 'fired')
               AND substr(COALESCE(a.snoozed_until, a.fire_at), 1, 10) BETWEEN ?1 AND ?2
             ORDER BY 3",
        )
        .map_err(err)?;
    stmt.query_map(params![from, to], |r| {
        Ok(DayMark {
            alert_id: r.get(0)?,
            message: r.get(1)?,
            at: r.get(2)?,
            done: r.get(3)?,
            important: r.get(4)?,
            page_title: r.get(5)?,
        })
    })
    .map_err(err)?
    .collect::<rusqlite::Result<_>>()
    .map_err(err)
}

/// Alerts on screen right now.
pub fn list_fired(conn: &Connection) -> Result<Vec<Alert>> {
    list(conn, "a.state = 'fired'", -1, 0)
}

/// Puts every pending alert whose time has come on screen. Returns how many.
pub fn fire_due(conn: &Connection, now: &str) -> Result<usize> {
    conn.execute(
        &format!(
            "UPDATE alerts SET state = 'fired', updated_at = {NOW}
             WHERE state = 'pending' AND COALESCE(snoozed_until, fire_at) <= ?1"
        ),
        params![now],
    )
    .map_err(err)
}

/// Next time of a repeating alert strictly after `now` (missed ones are skipped).
fn next_occurrence(fire_at: &str, recurrence: &str, now: &str) -> Result<String> {
    let mut t = parse_fire_at(fire_at)?;
    let now = parse_now(now)?;
    loop {
        t += match recurrence {
            "weekly" => Duration::days(7),
            _ => Duration::days(1),
        };
        if recurrence == "weekdays" && matches!(t.weekday(), Weekday::Sat | Weekday::Sun) {
            continue;
        }
        if t > now {
            return Ok(t.format(FIRE_AT).to_string());
        }
    }
}

/// The user is done with it: a repeating alert waits for its next time, any other is done.
pub fn dismiss(conn: &Connection, id: i64, now: &str) -> Result<Alert> {
    let alert = get(conn, id)?;
    match alert.recurrence.as_deref() {
        Some(r) => {
            let next = next_occurrence(&alert.fire_at, r, now)?;
            conn.execute(
                &format!(
                    "UPDATE alerts SET fire_at = ?1, snoozed_until = NULL, state = 'pending',
                       updated_at = {NOW} WHERE id = ?2"
                ),
                params![next, id],
            )
        }
        None => conn.execute(
            &format!("UPDATE alerts SET snoozed_until = NULL, state = 'done', updated_at = {NOW} WHERE id = ?1"),
            params![id],
        ),
    }
    .map_err(err)?;
    get(conn, id)
}

/// "Done": closes the reminder (a repeating one waits for its next time).
pub fn done(conn: &Connection, id: i64, now: &str) -> Result<Alert> {
    let alert = dismiss(conn, id, now)?;
    log(conn, &alert, "done", now)?;
    Ok(alert)
}

/// Shows the alert again in `minutes`.
pub fn snooze(conn: &Connection, id: i64, minutes: i64, now: &str) -> Result<Alert> {
    if !(1..=24 * 60).contains(&minutes) {
        return Err(format!("Snooze of {minutes} minutes is out of range"));
    }
    let until = (parse_now(now)? + Duration::minutes(minutes)).format("%Y-%m-%dT%H:%M:%S").to_string();
    let n = conn
        .execute(
            &format!(
                "UPDATE alerts SET snoozed_until = ?1, state = 'pending', updated_at = {NOW} WHERE id = ?2"
            ),
            params![until, id],
        )
        .map_err(err)?;
    if n == 0 {
        return Err(format!("Alert {id} not found"));
    }
    let alert = get(conn, id)?;
    log(conn, &alert, "snoozed", now)?;
    Ok(alert)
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

    fn input(message: &str, fire_at: &str, recurrence: Option<&str>) -> AlertInput {
        AlertInput { message: message.into(), fire_at: fire_at.into(), recurrence: recurrence.map(Into::into), ..Default::default() }
    }

    #[test]
    fn create_validates() {
        let c = db();
        let a = create(&c, &input("  Call Sam ", "2026-11-27T15:00", None), "user").unwrap();
        assert_eq!((a.message.as_str(), a.fire_at.as_str(), a.state.as_str()), ("Call Sam", "2026-11-27T15:00", "pending"));
        assert!(!a.important, "a corner card unless said otherwise");
        let i = AlertInput { important: true, ..input("Rent", "2026-11-27T15:00", None) };
        assert!(create(&c, &i, "user").unwrap().important);
        assert!(create(&c, &input(" ", "2026-11-27T15:00", None), "user").is_err());
        assert!(create(&c, &input("x", "2026-11-27 15:00", None), "user").is_err());
        assert!(create(&c, &input("x", "2026-11-27T25:00", None), "user").is_err());
        assert!(create(&c, &input("x", "2026-11-27T15:00", Some("monthly")), "user").is_err());
    }

    #[test]
    fn marks_between_days() {
        let c = db();
        let answered = create(&c, &input("Call Sam", "2026-11-27T15:00", None), "user").unwrap();
        fire_due(&c, "2026-11-27T15:00:00").unwrap();
        done(&c, answered.id, "2026-11-27T15:04:30").unwrap();
        let i = AlertInput { important: true, ..input("Rent", "2026-11-28T09:00", None) };
        let coming = create(&c, &i, "user").unwrap();
        create(&c, &input("Later", "2026-12-03T09:00", None), "user").unwrap();

        let marks = marks_between(&c, "2026-11-27", "2026-11-28").unwrap();
        let seen: Vec<_> = marks.iter().map(|m| (m.message.as_str(), m.at.as_str(), m.done, m.important)).collect();
        // Done at the minute it was answered; to come at its time; the next week left out.
        assert_eq!(seen, [("Call Sam", "2026-11-27T15:04", true, false), ("Rent", "2026-11-28T09:00", false, true)]);
        assert_eq!(marks[1].alert_id, Some(coming.id));
        assert!(marks_between(&c, "2026-11-29", "2026-11-30").unwrap().is_empty());
    }

    #[test]
    fn fires_when_due_then_done() {
        let c = db();
        let a = create(&c, &input("a", "2026-11-27T15:00", None), "user").unwrap();
        assert_eq!(fire_due(&c, "2026-11-27T14:59:59").unwrap(), 0);
        assert_eq!(fire_due(&c, "2026-11-27T15:00:00").unwrap(), 1);
        assert_eq!(list_fired(&c).unwrap()[0].id, a.id);
        // Already on screen: not fired twice.
        assert_eq!(fire_due(&c, "2026-11-27T15:00:05").unwrap(), 0);

        let a = dismiss(&c, a.id, "2026-11-27T15:00:10").unwrap();
        assert_eq!(a.state, "done");
        assert!(list_upcoming(&c, -1, 0).unwrap().is_empty());
        assert!(list_recent(&c, 5).unwrap().is_empty(), "dismissed by the clock, not answered");
    }

    #[test]
    fn answers_are_logged() {
        let c = db();
        let a = create(&c, &input("Call", "2026-11-27T15:00", None), "user").unwrap();
        fire_due(&c, "2026-11-27T15:00:00").unwrap();
        snooze(&c, a.id, 5, "2026-11-27T15:00:10").unwrap();
        fire_due(&c, "2026-11-27T15:05:10").unwrap();
        done(&c, a.id, "2026-11-27T15:05:20").unwrap();
        let b = create(&c, &input("Water", "2026-11-27T16:00", Some("daily")), "user").unwrap();
        done(&c, b.id, "2026-11-27T16:00:05").unwrap();
        let actions = |c: &Connection| list_recent(c, 5).unwrap().into_iter().map(|e| (e.message, e.action)).collect::<Vec<_>>();
        let pair = |m: &str, a: &str| (m.to_string(), a.to_string());
        assert_eq!(actions(&c), [pair("Water", "done"), pair("Call", "done"), pair("Call", "snoozed")]);
        // A repeating alert stays listed although it is pending again.
        assert_eq!(get(&c, b.id).unwrap().state, "pending");
        assert_eq!(list_recent(&c, 1).unwrap().len(), 1);
        delete(&c, a.id).unwrap();
        assert_eq!(actions(&c), [pair("Water", "done")]);
    }

    #[test]
    fn upcoming_comes_a_page_at_a_time() {
        let c = db();
        for h in 10..15 {
            create(&c, &input(&format!("a{h}"), &format!("2026-11-27T{h}:00"), None), "user").unwrap();
        }
        let msgs = |v: Vec<Alert>| v.into_iter().map(|a| a.message).collect::<Vec<_>>();
        assert_eq!(msgs(list_upcoming(&c, 2, 0).unwrap()), ["a10", "a11"]);
        assert_eq!(msgs(list_upcoming(&c, 2, 4).unwrap()), ["a14"]);
        assert_eq!(list_upcoming(&c, -1, 0).unwrap().len(), 5);
    }

    #[test]
    fn snooze_shows_it_again_later() {
        let c = db();
        let a = create(&c, &input("a", "2026-11-27T15:00", None), "user").unwrap();
        fire_due(&c, "2026-11-27T15:00:00").unwrap();
        let a = snooze(&c, a.id, 10, "2026-11-27T15:00:30").unwrap();
        assert_eq!((a.state.as_str(), a.snoozed_until.as_deref()), ("pending", Some("2026-11-27T15:10:30")));
        assert_eq!(fire_due(&c, "2026-11-27T15:10:29").unwrap(), 0);
        assert_eq!(fire_due(&c, "2026-11-27T15:10:30").unwrap(), 1);
        assert!(snooze(&c, a.id, 0, "2026-11-27T15:11:00").is_err());
    }

    #[test]
    fn repeating_alerts_move_to_their_next_time() {
        let c = db();
        // Friday 2026-11-27.
        let daily = create(&c, &input("d", "2026-11-27T09:00", Some("daily")), "user").unwrap();
        let weekdays = create(&c, &input("w", "2026-11-27T09:00", Some("weekdays")), "user").unwrap();
        let weekly = create(&c, &input("k", "2026-11-27T09:00", Some("weekly")), "user").unwrap();
        fire_due(&c, "2026-11-27T09:00:00").unwrap();

        let now = "2026-11-27T09:01:00";
        assert_eq!(dismiss(&c, daily.id, now).unwrap().fire_at, "2026-11-28T09:00");
        assert_eq!(dismiss(&c, weekdays.id, now).unwrap().fire_at, "2026-11-30T09:00", "skips the weekend");
        let k = dismiss(&c, weekly.id, now).unwrap();
        assert_eq!((k.fire_at.as_str(), k.state.as_str()), ("2026-12-04T09:00", "pending"));

        // Away for days: missed times are skipped, not shown one after another.
        assert_eq!(next_occurrence("2026-11-20T09:00", "daily", "2026-11-27T10:00:00").unwrap(), "2026-11-28T09:00");
    }

    #[test]
    fn done_leaves_the_linked_note_alone() {
        let c = db();
        let p = crate::notes::create_page(&c, None, "Podcast", "", "user").unwrap();
        let mut i = input("Record", "2026-11-27T15:00", None);
        i.page_id = Some(p.id);
        let a = create(&c, &i, "user").unwrap();
        fire_due(&c, "2026-11-27T15:00:00").unwrap();
        assert_eq!(done(&c, a.id, "2026-11-27T15:00:05").unwrap().state, "done");
        assert_eq!(crate::notes::get_page(&c, p.id).unwrap().status, None);
    }

    #[test]
    fn linked_note_title_hides_when_trashed() {
        let c = db();
        let p = crate::notes::create_page(&c, None, "Podcast", "", "user").unwrap();
        let mut i = input("Record", "2026-11-27T15:00", None);
        i.page_id = Some(p.id);
        let a = create(&c, &i, "user").unwrap();
        assert_eq!(a.page_title.as_deref(), Some("Podcast"));
        crate::notes::trash_page(&c, p.id).unwrap();
        assert_eq!(get(&c, a.id).unwrap().page_title, None);
    }
}
