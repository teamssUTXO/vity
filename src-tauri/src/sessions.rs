//! Sessions: time set aside to work on something, on a day, optionally between two
//! times. A session may carry notes (what to move forward); its project is the space
//! of its first note, and so is its colour unless the session picks one.
//!
//! Life of a session:
//! `planned` → `running` ⇄ `paused` → `done` (finished) or `stopped` (ended early,
//! can start again while its time slot lasts). A planned session can also end up
//! `skipped` ("not today": a copy waits on the next day) or `missed` (its slot went
//! by without it starting).
//!
//! Time worked is the sum of its runs: a run opens when it starts or resumes and
//! closes when it pauses or ends, so pauses never count.
//!
//! A session "rings" (shows on the alert screen) once `call_at` is reached. Each
//! change of state plans its next ring: its start, its end, "time to stop" after an
//! overrun, or "still on a break?". Times are local, like alerts; "now" always comes
//! from the caller (`YYYY-MM-DDTHH:MM:SS`), which keeps the logic testable.
//!
//! A session may belong to a series (see `series.rs`): it is then one of the days
//! a repeating session comes back on, and otherwise a session like any other.

use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime, Timelike};
use rusqlite::{Connection, OptionalExtension, Row, params, params_from_iter};
use serde::{Deserialize, Serialize};

use crate::db;
use crate::notes::{NOW, Result};
use crate::series::{self, Repeat};

/// Colours a session or a space can take; none means grey. New spaces take them in
/// this order, which keeps neighbours apart (see `COLORS` in sessions.ts).
pub const COLORS: [&str; 8] = ["indigo", "amber", "teal", "rose", "sky", "orange", "green", "violet"];
/// Setting: sessions for the day left undone move to the next day.
pub const CARRY_OVER_KEY: &str = "carry_over";
/// Setting: minutes on a break before "still on a break?" rings; 0 turns it off.
pub const PAUSE_REMINDER_KEY: &str = "pause_reminder";
pub const PAUSE_REMINDER_DEFAULT: i64 = 10;
/// Past its end without an end alert, a session rings "time to stop" this much later.
const GRACE_MIN: i64 = 15;
/// After this long past its end, a session can no longer be extended.
const MAX_OVERRUN_MIN: i64 = 60;
const MAX_TITLE: usize = 200;
pub(crate) const DAY_FMT: &str = "%Y-%m-%d";
const NOW_FMT: &str = "%Y-%m-%dT%H:%M:%S";
const TIME_FMT: &str = "%H:%M";

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SessionPage {
    pub id: i64,
    pub title: String,
    pub space_id: Option<i64>,
    /// In the trash: still linked, shown as such, never added to a session.
    pub trashed: bool,
}

#[derive(Debug, Serialize)]
pub struct Session {
    pub id: i64,
    pub title: String,
    /// Local day, `YYYY-MM-DD`.
    pub day: String,
    /// `HH:MM`, both set or both empty (a session for the day, at no set time).
    pub start: Option<String>,
    pub end: Option<String>,
    /// Picked for this session; `None` follows its space.
    pub color: Option<String>,
    /// Space of its first note, and that space's colour.
    pub space_id: Option<i64>,
    pub space_color: Option<String>,
    pub pages: Vec<SessionPage>,
    pub alert_start: bool,
    pub alert_end: bool,
    pub state: String,
    /// Its end was pushed back ("+15 min"): it rings right at its end from then on.
    pub extended: bool,
    /// When it rings next (local `YYYY-MM-DDTHH:MM:SS`); on screen once reached.
    pub call_at: Option<String>,
    /// First day it was planned on, when carry-over moved it since.
    pub carried_from: Option<String>,
    /// Seconds worked in closed runs; add the open run (`run_started_at`) for live time.
    pub worked_secs: i64,
    pub run_started_at: Option<String>,
    /// End of the last run: when the break began (paused) or when it ended.
    pub last_run_end: Option<String>,
    pub source: String,
    /// The series it comes from, and how that series repeats.
    pub series_id: Option<i64>,
    pub repeat: Option<Repeat>,
}

impl Session {
    fn is_active(&self) -> bool {
        matches!(self.state.as_str(), "running" | "paused")
    }

    fn ends_at(&self) -> Option<NaiveDateTime> {
        Some(at(&self.day, self.end.as_deref()?))
    }
}

/// What the user sets on a session.
#[derive(Debug, Default, Clone, Deserialize)]
pub struct SessionInput {
    pub title: String,
    pub day: String,
    pub start: Option<String>,
    pub end: Option<String>,
    pub color: Option<String>,
    #[serde(default)]
    pub page_ids: Vec<i64>,
    #[serde(default)]
    pub alert_start: bool,
    #[serde(default)]
    pub alert_end: bool,
}

// ---------------------------------------------------------------- time helpers

pub(crate) fn parse_now(now: &str) -> Result<NaiveDateTime> {
    NaiveDateTime::parse_from_str(now, NOW_FMT).map_err(|_| format!("Invalid now '{now}'"))
}

pub(crate) fn parse_time(t: &str) -> Result<NaiveTime> {
    NaiveTime::parse_from_str(t, TIME_FMT).map_err(|_| format!("Invalid time '{t}', expected HH:MM"))
}

pub(crate) fn parse_day(d: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(d, DAY_FMT).map_err(|_| format!("Invalid day '{d}', expected YYYY-MM-DD"))
}

/// A stored day and `HH:MM`, both already validated.
fn at(day: &str, time: &str) -> NaiveDateTime {
    match (parse_day(day), parse_time(time)) {
        (Ok(d), Ok(t)) => d.and_time(t),
        _ => NaiveDateTime::MIN,
    }
}

fn fmt(t: NaiveDateTime) -> String {
    t.format(NOW_FMT).to_string()
}

pub(crate) fn today_of(now: &str) -> &str {
    &now[..10.min(now.len())]
}

// ---------------------------------------------------------------- reading

const COLS: &str = "s.id, s.title, s.day, s.start_time, s.end_time, s.color, s.alert_start, s.alert_end,
    s.state, s.extended, s.call_at, s.carried_from, s.source,
    (SELECT COALESCE(CAST(round(SUM(julianday(r.ended_at) - julianday(r.started_at)) * 86400) AS INTEGER), 0)
       FROM session_runs r WHERE r.session_id = s.id AND r.ended_at IS NOT NULL),
    (SELECT r.started_at FROM session_runs r WHERE r.session_id = s.id AND r.ended_at IS NULL),
    (SELECT MAX(r.ended_at) FROM session_runs r WHERE r.session_id = s.id),
    s.series_id, ss.weekdays, ss.last_day";

fn from_row(r: &Row) -> rusqlite::Result<Session> {
    Ok(Session {
        id: r.get(0)?,
        title: r.get(1)?,
        day: r.get(2)?,
        start: r.get(3)?,
        end: r.get(4)?,
        color: r.get(5)?,
        alert_start: r.get(6)?,
        alert_end: r.get(7)?,
        state: r.get(8)?,
        extended: r.get(9)?,
        call_at: r.get(10)?,
        carried_from: r.get(11)?,
        source: r.get(12)?,
        worked_secs: r.get(13)?,
        run_started_at: r.get(14)?,
        last_run_end: r.get(15)?,
        series_id: r.get(16)?,
        repeat: match r.get::<_, Option<u8>>(17)? {
            Some(weekdays) => Some(Repeat { weekdays, until: r.get(18)? }),
            None => None,
        },
        space_id: None,
        space_color: None,
        pages: Vec::new(),
    })
}

/// Sessions matching `filter`, in day and time order, with their notes.
fn load(conn: &Connection, filter: &str, args: &[&dyn rusqlite::ToSql]) -> Result<Vec<Session>> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {COLS} FROM sessions s LEFT JOIN session_series ss ON ss.id = s.series_id WHERE {filter}
             ORDER BY s.day, s.start_time IS NOT NULL, s.start_time, s.id"
        ))
        .map_err(err)?;
    let mut list: Vec<Session> =
        stmt.query_map(args, from_row).map_err(err)?.collect::<rusqlite::Result<_>>().map_err(err)?;
    if list.is_empty() {
        return Ok(list);
    }
    // Their notes in one query; trashed notes stay linked, marked as such.
    let ids = list.iter().map(|s| s.id).collect::<Vec<_>>();
    let marks = vec!["?"; ids.len()].join(",");
    let mut stmt = conn
        .prepare(&format!(
            "SELECT sp.session_id, p.id, p.title, p.space_id, sc.color, p.deleted_at IS NOT NULL
             FROM session_pages sp
             JOIN pages p ON p.id = sp.page_id
             LEFT JOIN spaces sc ON sc.id = p.space_id
             WHERE sp.session_id IN ({marks}) ORDER BY sp.position, p.id"
        ))
        .map_err(err)?;
    let rows = stmt
        .query_map(params_from_iter(&ids), |r| {
            Ok((
                r.get::<_, i64>(0)?,
                SessionPage { id: r.get(1)?, title: r.get(2)?, space_id: r.get(3)?, trashed: r.get(5)? },
                r.get(4)?,
            ))
        })
        .map_err(err)?;
    for row in rows {
        let (sid, page, space_color): (i64, SessionPage, Option<String>) = row.map_err(err)?;
        if let Some(s) = list.iter_mut().find(|s| s.id == sid) {
            if s.pages.is_empty() {
                s.space_id = page.space_id;
                s.space_color = space_color;
            }
            s.pages.push(page);
        }
    }
    Ok(list)
}

pub fn get(conn: &Connection, id: i64) -> Result<Session> {
    load(conn, "s.id = ?1", &[&id])?.pop().ok_or_else(|| format!("Session {id} not found"))
}

/// Sessions from one day to another, both included.
pub fn list_range(conn: &Connection, from: &str, to: &str) -> Result<Vec<Session>> {
    parse_day(from)?;
    parse_day(to)?;
    load(conn, "s.day BETWEEN ?1 AND ?2", &[&from, &to])
}

/// Sessions carrying a note, latest first.
pub fn list_for_page(conn: &Connection, page_id: i64) -> Result<Vec<Session>> {
    let mut list = load(conn, "s.id IN (SELECT session_id FROM session_pages WHERE page_id = ?1)", &[&page_id])?;
    list.reverse();
    Ok(list)
}

/// The session running or on a break, if any (there is at most one).
pub fn active(conn: &Connection) -> Result<Option<Session>> {
    Ok(load(conn, "s.state IN ('running', 'paused')", &[])?.into_iter().next())
}

/// Sessions ringing now, soonest first.
pub fn ringing(conn: &Connection, now: &str) -> Result<Vec<Session>> {
    let mut list = load(conn, "s.call_at <= ?1 AND s.state IN ('planned', 'running', 'paused')", &[&now])?;
    list.sort_by(|a, b| a.call_at.cmp(&b.call_at).then(a.id.cmp(&b.id)));
    Ok(list)
}

/// Minutes on a break before it rings; 0 when turned off.
pub fn pause_reminder(conn: &Connection) -> i64 {
    db::get_setting(conn, PAUSE_REMINDER_KEY)
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok())
        .unwrap_or(PAUSE_REMINDER_DEFAULT)
}

pub fn set_pause_reminder(conn: &Connection, minutes: i64) -> Result<i64> {
    if !(0..=120).contains(&minutes) {
        return Err(format!("Break reminder of {minutes} minutes is out of range"));
    }
    db::set_setting(conn, PAUSE_REMINDER_KEY, &minutes.to_string())?;
    // A break going on now follows the new delay.
    if let Some(s) = active(conn)?.filter(|s| s.state == "paused") {
        plan_call(conn, &s)?;
    }
    Ok(minutes)
}

// ---------------------------------------------------------------- writing

pub(crate) struct Clean {
    pub title: String,
    pub day: String,
    pub start: Option<String>,
    pub end: Option<String>,
    pub color: Option<String>,
    pub page_ids: Vec<i64>,
}

pub(crate) fn clean(conn: &Connection, input: &SessionInput) -> Result<Clean> {
    let day = parse_day(input.day.trim())?.format(DAY_FMT).to_string();
    let time = |t: &Option<String>| -> Result<Option<String>> {
        match t.as_deref().map(str::trim) {
            None | Some("") => Ok(None),
            Some(t) => Ok(Some(parse_time(t)?.format(TIME_FMT).to_string())),
        }
    };
    let (start, end) = match (time(&input.start)?, time(&input.end)?) {
        (Some(s), Some(e)) if e > s => (Some(s), Some(e)),
        (Some(_), Some(_)) => return Err("A session must end after it starts".into()),
        (None, None) => (None, None),
        _ => return Err("A session needs both a start and an end time, or neither".into()),
    };
    let color = match input.color.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(c) if COLORS.contains(&c) => Some(c.to_string()),
        Some(c) => return Err(format!("Unknown colour '{c}', expected one of {COLORS:?}")),
    };
    let mut page_ids = Vec::new();
    for id in &input.page_ids {
        if !page_ids.contains(id) {
            page_ids.push(*id);
        }
    }
    let mut title = input.title.trim().to_string();
    if title.is_empty() {
        // Named after its first note when left blank.
        if let Some(first) = page_ids.first() {
            title = conn
                .query_row("SELECT title FROM pages WHERE id = ?1 AND deleted_at IS NULL", params![first], |r| {
                    r.get::<_, String>(0)
                })
                .optional()
                .map_err(err)?
                .unwrap_or_default()
                .trim()
                .to_string();
        }
    }
    if title.is_empty() {
        return Err("Session title is empty".into());
    }
    if title.chars().count() > MAX_TITLE {
        return Err(format!("Session title is longer than {MAX_TITLE} characters"));
    }
    Ok(Clean { title, day, start, end, color, page_ids })
}

/// A note in the trash stays linked to the sessions it had (`kept`), but no
/// session takes a new one.
pub(crate) fn refuse_trashed(conn: &Connection, page_ids: &[i64], kept: &[i64]) -> Result<()> {
    for id in page_ids.iter().filter(|id| !kept.contains(id)) {
        let trashed = conn
            .query_row("SELECT deleted_at IS NOT NULL FROM pages WHERE id = ?1", params![id], |r| r.get::<_, bool>(0))
            .optional()
            .map_err(err)?;
        if trashed == Some(true) {
            return Err(format!("Note {id} is in the trash: restore it before planning it"));
        }
    }
    Ok(())
}

fn set_pages(conn: &Connection, id: i64, page_ids: &[i64]) -> Result<()> {
    conn.execute("DELETE FROM session_pages WHERE session_id = ?1", params![id]).map_err(err)?;
    for (pos, pid) in page_ids.iter().enumerate() {
        conn.execute(
            "INSERT INTO session_pages (session_id, page_id, position) VALUES (?1, ?2, ?3)",
            params![id, pid, pos as i64],
        )
        .map_err(|e| format!("Note {pid}: {e}"))?;
    }
    Ok(())
}

/// Sets when the session rings next, from its state.
pub(crate) fn plan_call(conn: &Connection, s: &Session) -> Result<()> {
    let call = match s.state.as_str() {
        "planned" => match (&s.start, s.alert_start) {
            (Some(start), true) => Some(at(&s.day, start)),
            _ => None,
        },
        "running" => s.ends_at().map(|end| {
            // Warned once already (end alert, or it was extended): ring at the end.
            if s.alert_end || s.extended { end } else { end + Duration::minutes(GRACE_MIN) }
        }),
        "paused" => {
            let after = pause_reminder(conn);
            match (&s.last_run_end, after) {
                (Some(since), 1..) => Some(parse_now(since)? + Duration::minutes(after)),
                _ => None,
            }
        }
        _ => None,
    };
    set_call(conn, s.id, call.map(fmt))
}

fn set_call(conn: &Connection, id: i64, call: Option<String>) -> Result<()> {
    conn.execute(
        &format!("UPDATE sessions SET call_at = ?1, updated_at = {NOW} WHERE id = ?2"),
        params![call, id],
    )
    .map_err(err)?;
    Ok(())
}

fn set_state(conn: &Connection, id: i64, state: &str) -> Result<Session> {
    conn.execute(&format!("UPDATE sessions SET state = ?1, updated_at = {NOW} WHERE id = ?2"), params![state, id])
        .map_err(err)?;
    let s = get(conn, id)?;
    plan_call(conn, &s)?;
    get(conn, id)
}

pub fn create(conn: &Connection, input: &SessionInput, source: &str) -> Result<Session> {
    crate::db::atomic(conn, || {
        let c = clean(conn, input)?;
        refuse_trashed(conn, &c.page_ids, &[])?;
        conn.execute(
            "INSERT INTO sessions (title, day, start_time, end_time, color, alert_start, alert_end, source)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![c.title, c.day, c.start, c.end, c.color, input.alert_start, input.alert_end, source],
        )
        .map_err(err)?;
        let id = conn.last_insert_rowid();
        set_pages(conn, id, &c.page_ids)?;
        let s = get(conn, id)?;
        plan_call(conn, &s)?;
        get(conn, id)
    })
}

/// Changes a session. Once it has started, its day and start stay as they were
/// (reschedule it instead); its end can still move.
pub fn update(conn: &Connection, id: i64, input: &SessionInput) -> Result<Session> {
    crate::db::atomic(conn, || {
        let old = get(conn, id)?;
        let c = clean(conn, input)?;
        refuse_trashed(conn, &c.page_ids, &old.pages.iter().map(|p| p.id).collect::<Vec<_>>())?;
        let planned = matches!(old.state.as_str(), "planned" | "skipped" | "missed");
        if !planned && (c.day != old.day || c.start != old.start) {
            return Err("A session that has started keeps its day and start; reschedule it instead".into());
        }
        // A missed or skipped session given a new day or start is planned again;
        // renamed or given a note, it stays as it was ("not today" holds).
        let moved = c.day != old.day || c.start != old.start;
        let state = if planned && moved { "planned" } else { old.state.as_str() };
        conn.execute(
            &format!(
                "UPDATE sessions SET title = ?1, day = ?2, start_time = ?3, end_time = ?4, color = ?5,
                   alert_start = ?6, alert_end = ?7, state = ?8,
                   carried_from = CASE WHEN day = ?2 THEN carried_from END, updated_at = {NOW}
                 WHERE id = ?9"
            ),
            params![c.title, c.day, c.start, c.end, c.color, input.alert_start, input.alert_end, state, id],
        )
        .map_err(err)?;
        set_pages(conn, id, &c.page_ids)?;
        let s = get(conn, id)?;
        plan_call(conn, &s)?;
        get(conn, id)
    })
}

pub fn delete(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM sessions WHERE id = ?1", params![id]).map_err(err)?;
    Ok(())
}

fn open_run(conn: &Connection, id: i64, now: &str) -> Result<()> {
    conn.execute("INSERT INTO session_runs (session_id, started_at) VALUES (?1, ?2)", params![id, now])
        .map_err(err)?;
    Ok(())
}

fn close_run(conn: &Connection, id: i64, now: &str) -> Result<()> {
    conn.execute(
        "UPDATE session_runs SET ended_at = MAX(started_at, ?2) WHERE session_id = ?1 AND ended_at IS NULL",
        params![id, now],
    )
    .map_err(err)?;
    Ok(())
}

/// Ends a session: "done" when finished, "stopped" when left before its time is up.
fn close(conn: &Connection, s: &Session, done: bool, now: &str) -> Result<Session> {
    close_run(conn, s.id, now)?;
    set_state(conn, s.id, if done { "done" } else { "stopped" })
}

/// Only one session runs at a time: starting one ends the other, quietly.
fn end_others(conn: &Connection, id: i64, now: &str) -> Result<()> {
    let n = parse_now(now)?;
    if let Some(other) = active(conn)?.filter(|s| s.id != id) {
        let over = other.ends_at().is_none_or(|e| n >= e);
        close(conn, &other, over, now)?;
    }
    Ok(())
}

/// Starts a session now. A session for the day without times needs `until`
/// (`HH:MM`): it then gets its slot, from now. A stopped one starts again while its
/// slot lasts.
pub fn start(conn: &Connection, id: i64, until: Option<&str>, now: &str) -> Result<Session> {
    let s = get(conn, id)?;
    let n = parse_now(now)?;
    match s.state.as_str() {
        "running" | "paused" => return Ok(s),
        "planned" => {}
        "stopped" if s.ends_at().is_some_and(|e| n < e) => {}
        "stopped" => return Err("Its time is over: reschedule it to start again".into()),
        other => return Err(format!("A {other} session cannot start")),
    }
    if s.start.is_none() || s.day != today_of(now) {
        let Some(until) = until else {
            return Err("Say until when this session runs".into());
        };
        let from = n.format(TIME_FMT).to_string();
        let until = parse_time(until.trim())?.format(TIME_FMT).to_string();
        if until <= from {
            return Err("A session must end after it starts".into());
        }
        conn.execute(
            &format!(
                "UPDATE sessions SET day = ?1, start_time = ?2, end_time = ?3, extended = 0, updated_at = {NOW}
                 WHERE id = ?4"
            ),
            params![today_of(now), from, until, id],
        )
        .map_err(err)?;
    }
    end_others(conn, id, now)?;
    open_run(conn, id, now)?;
    set_state(conn, id, "running")
}

pub fn pause(conn: &Connection, id: i64, now: &str) -> Result<Session> {
    let s = get(conn, id)?;
    if s.state != "running" {
        return Err("Only a running session can take a break".into());
    }
    close_run(conn, id, now)?;
    set_state(conn, id, "paused")
}

pub fn resume(conn: &Connection, id: i64, now: &str) -> Result<Session> {
    let s = get(conn, id)?;
    if s.state != "paused" {
        return Err("Only a session on a break can resume".into());
    }
    open_run(conn, id, now)?;
    set_state(conn, id, "running")
}

/// Ends the session now: `done` when finished, otherwise stopped (it can start
/// again while its slot lasts).
pub fn finish(conn: &Connection, id: i64, done: bool, now: &str) -> Result<Session> {
    let s = get(conn, id)?;
    if !s.is_active() {
        return Err("Only a running session can end".into());
    }
    close(conn, &s, done, now)
}

/// Away this long (asleep, shut down, vity closed), the session in progress stops
/// counting from the moment it was left.
pub const AWAY_MIN: i64 = 5;

/// The clock is back after a gap: `since` is when it last ran, `now` is now. After
/// AWAY_MIN or more, the session running then counts no time past `since`. Still
/// its day, it is on a break (on return, vity asks "still on a break?"); on another
/// day it is over: done if its end had come, stopped otherwise. Returns whether one changed.
/// `away`: the real time gone by, measured apart from the local clock, which
/// jumps an hour at a time change.
pub fn came_back(conn: &Connection, since: &str, now: &str, away: Duration) -> Result<bool> {
    if away < Duration::minutes(AWAY_MIN) {
        return Ok(false);
    }
    let Some(s) = active(conn)?.filter(|s| s.state == "running") else { return Ok(false) };
    if s.day == today_of(now) {
        pause(conn, s.id, since)?;
    } else {
        let left = parse_now(since)?;
        finish(conn, s.id, s.ends_at().is_none_or(|end| left >= end), since)?;
    }
    Ok(true)
}

/// "+15 min": the session ends `minutes` later, counted from its end or from now
/// when it is already over, within its day (23:59 at most). A session planned next
/// that would start before the new end starts at the new end instead (shorter,
/// same end). Not once it is an hour past its end.
pub fn extend(conn: &Connection, id: i64, minutes: i64, now: &str) -> Result<Session> {
    if !(1..=60).contains(&minutes) {
        return Err(format!("Extending by {minutes} minutes is out of range"));
    }
    let s = get(conn, id)?;
    let n = parse_now(now)?;
    let Some(end) = s.ends_at().filter(|_| s.is_active()) else {
        return Err("Only a running session can be extended".into());
    };
    if n >= end + Duration::minutes(MAX_OVERRUN_MIN) {
        return Err("It is an hour past its end: finish it or reschedule it".into());
    }
    let last = at(&s.day, "23:59");
    if end >= last {
        return Err("It already ends at midnight: plan the rest tomorrow".into());
    }
    // On the minute, so the next session can start exactly at the new end.
    let pushed = (end.max(n) + Duration::minutes(minutes)).min(last);
    let new_end = pushed.with_second(0).unwrap_or(pushed);
    conn.execute(
        &format!("UPDATE sessions SET end_time = ?1, extended = 1, updated_at = {NOW} WHERE id = ?2"),
        params![new_end.format(TIME_FMT).to_string(), id],
    )
    .map_err(err)?;
    let end = new_end.format(TIME_FMT).to_string();
    for next in overlapped(conn, &s, &end)? {
        // Pushed back if some of it is left; covered whole, it keeps its day, to do at any time.
        let (start, until) = match next.end.as_deref() {
            Some(e) if e > end.as_str() => (Some(end.as_str()), Some(e)),
            _ => (None, None),
        };
        conn.execute(
            &format!("UPDATE sessions SET start_time = ?1, end_time = ?2, updated_at = {NOW} WHERE id = ?3"),
            params![start, until, next.id],
        )
        .map_err(err)?;
        plan_call(conn, &get(conn, next.id)?)?;
    }
    let s = get(conn, id)?;
    plan_call(conn, &s)?;
    get(conn, id)
}

/// Planned sessions of its day starting from `s`'s start until `end` (its new end):
/// those an extension runs over.
fn overlapped(conn: &Connection, s: &Session, end: &str) -> Result<Vec<Session>> {
    let Some(start) = &s.start else { return Ok(Vec::new()) };
    load(
        conn,
        "s.state = 'planned' AND s.day = ?1 AND s.id != ?2 AND s.start_time >= ?3 AND s.start_time < ?4",
        &[&s.day, &s.id, start, &end],
    )
}

/// "In 5 minutes": rings again later (its start, or a break running long).
///
/// Not a start while another session is in progress: the two calls would drift
/// apart and ring in turn (the next one "in 5 minutes", the current one "time to
/// stop"). Putting the next one off means giving the current one more time
/// (`extend`), which moves both calls together.
pub fn snooze(conn: &Connection, id: i64, minutes: i64, now: &str) -> Result<Session> {
    if !(1..=60).contains(&minutes) {
        return Err(format!("Snooze of {minutes} minutes is out of range"));
    }
    let s = get(conn, id)?;
    if !matches!(s.state.as_str(), "planned" | "paused") {
        return Err("Only a start or a break can be put off".into());
    }
    if s.state == "planned" && active(conn)?.is_some() {
        return Err("Another session is in progress: start this one, or give that one more time".into());
    }
    set_call(conn, id, Some(fmt(parse_now(now)? + Duration::minutes(minutes))))?;
    get(conn, id)
}

fn copy(conn: &Connection, s: &Session, day: &str, start: Option<&str>, end: Option<&str>) -> Result<Session> {
    let input = SessionInput {
        title: s.title.clone(),
        day: day.into(),
        start: start.map(Into::into),
        end: end.map(Into::into),
        color: s.color.clone(),
        // A new session: without the notes now in the trash.
        page_ids: s.pages.iter().filter(|p| !p.trashed).map(|p| p.id).collect(),
        alert_start: s.alert_start,
        alert_end: s.alert_end,
    };
    create(conn, &input, &s.source)
}

/// "Not today": marked skipped, and the same session waits on the next day, at no
/// set time. Returns it; for a series that comes back that day anyway, returns
/// the series' own session for that day instead of making a second one.
pub fn skip(conn: &Connection, id: i64, now: &str) -> Result<Session> {
    crate::db::atomic(conn, || {
        let s = get(conn, id)?;
        if s.state != "planned" {
            return Err("Only a planned session can be skipped".into());
        }
        set_state(conn, id, "skipped")?;
        let tomorrow = (parse_day(today_of(now))? + Duration::days(1)).format(DAY_FMT).to_string();
        let day = if s.day.as_str() > today_of(now) { s.day.clone() } else { tomorrow };
        if let Some(next) = s.series_id.map(|sid| series::session_on(conn, sid, &day)).transpose()?.flatten() {
            return Ok(next);
        }
        copy(conn, &s, &day, None, None)
    })
}

/// Plans the session at another time. One that has not started just moves; one
/// that ran (or runs: it ends now) stays in the history and a copy is planned.
pub fn reschedule(
    conn: &Connection,
    id: i64,
    day: &str,
    start: Option<&str>,
    end: Option<&str>,
    now: &str,
) -> Result<Session> {
    crate::db::atomic(conn, || {
        let s = get(conn, id)?;
        if matches!(s.state.as_str(), "planned" | "skipped" | "missed") {
            let input = SessionInput {
                title: s.title.clone(),
                day: day.into(),
                start: start.map(Into::into),
                end: end.map(Into::into),
                color: s.color.clone(),
                page_ids: s.pages.iter().map(|p| p.id).collect(),
                alert_start: s.alert_start,
                alert_end: s.alert_end,
            };
            return update(conn, id, &input);
        }
        if s.is_active() {
            let over = s.ends_at().is_none_or(|e| parse_now(now).is_ok_and(|n| n >= e));
            close(conn, &s, over, now)?;
        }
        copy(conn, &s, day, start, end)
    })
}

/// Runs every second with the clock:
/// - repeating sessions are made for the days ahead (see `series::fill`);
/// - sessions for the day left undone move to today (`carry`, like notes did),
///   except those of a series, which come back on their own days: they are missed;
/// - a planned session whose slot went by is missed;
/// - one without a start alert starts by itself when its time comes (ending the
///   one running, unless that one started later: the latest plan wins).
///
/// Returns whether anything changed.
pub fn tick(conn: &Connection, now: &str, carry: bool) -> Result<bool> {
    let today = today_of(now);
    let mut changed = series::fill(conn, &series::horizon(now)?)?;
    if carry {
        changed += conn
            .execute(
                &format!(
                    "UPDATE sessions SET carried_from = COALESCE(carried_from, day), day = ?1, updated_at = {NOW}
                     WHERE state = 'planned' AND start_time IS NULL AND day < ?1 AND series_id IS NULL"
                ),
                params![today],
            )
            .map_err(err)?;
    }
    changed += conn
        .execute(
            &format!(
                "UPDATE sessions SET state = 'missed', call_at = NULL, updated_at = {NOW}
                 WHERE state = 'planned' AND (day || 'T' || end_time || ':00' <= ?1
                    OR (end_time IS NULL AND series_id IS NOT NULL AND day < ?2))"
            ),
            params![now, today],
        )
        .map_err(err)?;
    let due: Option<i64> = conn
        .query_row(
            "SELECT s.id FROM sessions s
             WHERE s.state = 'planned' AND s.alert_start = 0 AND s.start_time IS NOT NULL
               AND s.day || 'T' || s.start_time || ':00' <= ?1
               AND NOT EXISTS (SELECT 1 FROM sessions a WHERE a.state IN ('running', 'paused')
                                 AND a.day || 'T' || COALESCE(a.start_time, '') >= s.day || 'T' || s.start_time)
             ORDER BY s.day DESC, s.start_time DESC, s.id DESC LIMIT 1",
            params![now],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if let Some(id) = due {
        start(conn, id, None, now)?;
        changed += 1;
    }
    Ok(changed > 0)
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

    fn slot(title: &str, start: &str, end: &str) -> SessionInput {
        SessionInput {
            title: title.into(),
            day: "2026-11-27".into(),
            start: Some(start.into()),
            end: Some(end.into()),
            ..Default::default()
        }
    }

    fn day_only(title: &str, day: &str) -> SessionInput {
        SessionInput { title: title.into(), day: day.into(), ..Default::default() }
    }

    /// The time between two local times, as when no clock change falls between.
    fn gap(since: &str, now: &str) -> Duration {
        parse_now(now).unwrap() - parse_now(since).unwrap()
    }

    const T: &str = "2026-11-27T";
    fn now(time: &str) -> String {
        format!("{T}{time}")
    }

    #[test]
    fn a_note_in_the_trash_stays_with_its_sessions_but_joins_no_new_one() {
        let c = db();
        c.execute_batch("INSERT INTO pages (id, title) VALUES (1, 'Plan'), (2, 'Draft'), (3, 'Old');").unwrap();
        let s = create(&c, &SessionInput { page_ids: vec![1, 2], ..slot("Write", "09:00", "10:00") }, "user").unwrap();
        crate::notes::trash_page(&c, 2).unwrap();
        crate::notes::trash_page(&c, 3).unwrap();
        let ids = |s: &Session| s.pages.iter().map(|p| (p.id, p.trashed)).collect::<Vec<_>>();
        assert_eq!(ids(&get(&c, s.id).unwrap()), [(1, false), (2, true)], "shown, marked as in the trash");

        // Renamed, then moved: the link to the trashed note holds.
        let mut input = SessionInput { page_ids: vec![1, 2], ..slot("Write more", "09:00", "10:00") };
        update(&c, s.id, &input).unwrap();
        let moved = reschedule(&c, s.id, "2026-11-28", Some("14:00"), Some("15:00"), &now("08:00")).unwrap();
        assert_eq!(ids(&moved), [(1, false), (2, true)]);
        crate::notes::restore_page(&c, 2).unwrap();
        assert_eq!(ids(&get(&c, s.id).unwrap()), [(1, false), (2, false)], "back from the trash, still planned");

        // A note already in the trash joins no session, new or not.
        assert!(create(&c, &SessionInput { page_ids: vec![3], ..slot("Again", "11:00", "12:00") }, "mcp").unwrap_err().contains("trash"));
        input.page_ids = vec![1, 2, 3];
        input.day = "2026-11-28".into();
        assert!(update(&c, s.id, &input).unwrap_err().contains("trash"));
        // "Not today" makes a new session: without what is in the trash.
        crate::notes::trash_page(&c, 2).unwrap();
        let copy = skip(&c, s.id, &now("08:00")).unwrap();
        assert_eq!(ids(&copy), [(1, false)]);
    }

    #[test]
    fn a_clock_change_is_not_taken_for_time_away() {
        let c = db();
        // Spring forward: 01:59:59 then 03:00:00, one real second apart.
        let night = SessionInput { day: "2027-03-28".into(), ..slot("Late work", "01:00", "04:00") };
        let s = create(&c, &night, "user").unwrap();
        start(&c, s.id, None, "2027-03-28T01:30:00").unwrap();
        assert!(!came_back(&c, "2027-03-28T01:59:59", "2027-03-28T03:00:00", Duration::seconds(1)).unwrap());
        assert_eq!(get(&c, s.id).unwrap().state, "running", "it keeps running, nothing asks about a break");
        finish(&c, s.id, true, "2027-03-28T03:10:00").unwrap();

        // Fall back: asleep at 02:50 (summer time), woken 20 real minutes later at 02:10 (winter time).
        let night = SessionInput { day: "2027-10-31".into(), ..slot("Night", "01:00", "05:00") };
        let s = create(&c, &night, "user").unwrap();
        start(&c, s.id, None, "2027-10-31T02:00:00").unwrap();
        assert!(came_back(&c, "2027-10-31T02:50:00", "2027-10-31T02:10:00", Duration::minutes(20)).unwrap());
        let s = get(&c, s.id).unwrap();
        assert_eq!((s.state.as_str(), s.worked_secs), ("paused", 50 * 60), "stopped counting when the computer slept");
    }

    #[test]
    fn a_skipped_session_edited_stays_skipped_until_given_a_new_time() {
        let c = db();
        let s = create(&c, &slot("Write", "14:00", "15:00"), "user").unwrap();
        skip(&c, s.id, &now("13:00:00")).unwrap();
        let renamed = update(&c, s.id, &slot("Write the report", "14:00", "15:00")).unwrap();
        assert_eq!(renamed.state, "skipped");
        assert!(ringing(&c, &now("14:00:00")).unwrap().is_empty(), "\"not today\" holds: nothing rings");

        // At no set time, carried over: one session the next day, the copy "not today" made.
        let d = create(&c, &day_only("Read", "2026-11-27"), "user").unwrap();
        skip(&c, d.id, &now("09:00:00")).unwrap();
        update(&c, d.id, &day_only("Read ch. 3", "2026-11-27")).unwrap();
        tick(&c, "2026-11-28T00:00:01", true).unwrap();
        let next = list_range(&c, "2026-11-28", "2026-11-28").unwrap();
        assert_eq!(next.iter().filter(|s| s.title.starts_with("Read")).count(), 1);

        let moved = update(&c, s.id, &slot("Write the report", "16:00", "17:00")).unwrap();
        assert_eq!(moved.state, "planned", "a new time plans it again");
    }

    #[test]
    fn a_refused_change_changes_nothing() {
        let c = db();
        c.execute("INSERT INTO pages (id, title) VALUES (1, 'Chapter 2')", []).unwrap();
        let s = create(&c, &SessionInput { page_ids: vec![1], ..slot("Thesis", "09:00", "10:00") }, "user").unwrap();

        let moved = SessionInput { page_ids: vec![1, 999], ..slot("Thesis", "14:00", "15:00") };
        assert!(update(&c, s.id, &moved).is_err());
        let kept = get(&c, s.id).unwrap();
        assert_eq!(kept.start.as_deref(), Some("09:00"));
        assert_eq!(kept.pages.iter().map(|p| p.id).collect::<Vec<_>>(), [1]);

        for _ in 0..3 {
            assert!(create(&c, &SessionInput { page_ids: vec![999], ..slot("Plan", "11:00", "12:00") }, "mcp").is_err());
        }
        assert_eq!(list_range(&c, "2026-11-27", "2026-11-27").unwrap().len(), 1, "no session left by a refused create");
    }

    #[test]
    fn create_validates_and_names_after_its_note() {
        let c = db();
        let s = create(&c, &slot("  Network review ", "14:00", "15:30"), "user").unwrap();
        assert_eq!((s.title.as_str(), s.start.as_deref(), s.state.as_str()), ("Network review", Some("14:00"), "planned"));
        assert_eq!(s.call_at, None, "no start alert, no ring");
        assert!(create(&c, &slot("x", "15:00", "14:00"), "user").is_err());
        assert!(create(&c, &slot("x", "25:00", "26:00"), "user").is_err());
        assert!(create(&c, &SessionInput { end: None, ..slot("x", "14:00", "15:00") }, "user").is_err());
        assert!(create(&c, &SessionInput { color: Some("pink".into()), ..slot("x", "14:00", "15:00") }, "user").is_err());
        assert!(create(&c, &day_only(" ", "2026-11-27"), "user").is_err());

        let space = crate::notes::create_space(&c, "School").unwrap();
        c.execute("UPDATE spaces SET color = 'teal' WHERE id = ?1", params![space.id]).unwrap();
        let p = crate::notes::create_page(&c, Some(space.id), "Report", "", "user").unwrap();
        let q = crate::notes::create_page(&c, None, "Slides", "", "user").unwrap();
        let s = create(&c, &SessionInput { page_ids: vec![p.id, q.id, p.id], ..day_only("", "2026-11-27") }, "user").unwrap();
        assert_eq!(s.title, "Report");
        assert_eq!(s.pages.iter().map(|p| p.title.as_str()).collect::<Vec<_>>(), ["Report", "Slides"]);
        assert_eq!((s.space_id, s.space_color.as_deref()), (Some(space.id), Some("teal")));
        crate::notes::trash_page(&c, p.id).unwrap();
        let s = get(&c, s.id).unwrap();
        assert_eq!(s.pages.iter().map(|p| p.trashed).collect::<Vec<_>>(), [true, false], "a trashed note stays, marked");
    }

    #[test]
    fn start_alert_rings_and_can_be_put_off() {
        let c = db();
        let s = create(&c, &SessionInput { alert_start: true, ..slot("Network review", "14:00", "15:30") }, "user").unwrap();
        assert_eq!(s.call_at.as_deref(), Some("2026-11-27T14:00:00"));
        assert!(ringing(&c, &now("13:59:59")).unwrap().is_empty());
        assert_eq!(ringing(&c, &now("14:00:00")).unwrap()[0].id, s.id);
        // The clock never starts a session that rings: the user answers it.
        assert!(!tick(&c, &now("14:00:01"), true).unwrap());
        let s = snooze(&c, s.id, 5, &now("14:00:10")).unwrap();
        assert_eq!(s.call_at.as_deref(), Some("2026-11-27T14:05:10"));
        assert!(ringing(&c, &now("14:01:00")).unwrap().is_empty());
        let s = start(&c, s.id, None, &now("14:05:20")).unwrap();
        assert_eq!(s.state, "running");
        assert_eq!(s.call_at.as_deref(), Some("2026-11-27T15:45:00"), "no end alert: rings 15 min past the end");
    }

    #[test]
    fn time_worked_leaves_breaks_out() {
        let c = db();
        let s = create(&c, &slot("Code", "09:00", "11:00"), "user").unwrap();
        start(&c, s.id, None, &now("09:00:00")).unwrap();
        let p = pause(&c, s.id, &now("09:30:00")).unwrap();
        assert_eq!((p.state.as_str(), p.worked_secs, p.run_started_at.as_deref()), ("paused", 1800, None));
        assert_eq!(p.call_at.as_deref(), Some("2026-11-27T09:40:00"), "still on a break? after 10 min");
        let p = snooze(&c, s.id, 5, &now("09:40:00")).unwrap();
        assert_eq!(p.call_at.as_deref(), Some("2026-11-27T09:45:00"));
        let r = resume(&c, s.id, &now("09:50:00")).unwrap();
        assert_eq!((r.run_started_at.as_deref(), r.call_at.as_deref()), (Some("2026-11-27T09:50:00"), Some("2026-11-27T11:15:00")));
        let d = finish(&c, s.id, true, &now("10:20:00")).unwrap();
        assert_eq!((d.state.as_str(), d.worked_secs, d.call_at), ("done", 3600, None));
        assert!(pause(&c, s.id, &now("10:21:00")).is_err());

        // The break reminder follows the setting, and can be turned off.
        let s = create(&c, &slot("More", "10:30", "11:00"), "user").unwrap();
        start(&c, s.id, None, &now("10:30:00")).unwrap();
        pause(&c, s.id, &now("10:35:00")).unwrap();
        set_pause_reminder(&c, 20).unwrap();
        assert_eq!(get(&c, s.id).unwrap().call_at.as_deref(), Some("2026-11-27T10:55:00"));
        set_pause_reminder(&c, 0).unwrap();
        assert_eq!(get(&c, s.id).unwrap().call_at, None);
        assert!(set_pause_reminder(&c, -1).is_err());
    }

    #[test]
    fn one_session_at_a_time() {
        let c = db();
        let a = create(&c, &slot("A", "09:00", "10:00"), "user").unwrap();
        let b = create(&c, &slot("B", "09:30", "11:00"), "user").unwrap();
        start(&c, a.id, None, &now("09:00:00")).unwrap();
        start(&c, b.id, None, &now("09:20:00")).unwrap();
        let a = get(&c, a.id).unwrap();
        assert_eq!((a.state.as_str(), a.worked_secs), ("stopped", 1200), "ended early: stopped, not done");
        assert_eq!(active(&c).unwrap().unwrap().id, b.id);
        // Still in its slot: A can start again (and B ends).
        let a = start(&c, a.id, None, &now("09:40:00")).unwrap();
        assert_eq!(a.state, "running");
        finish(&c, a.id, true, &now("10:00:00")).unwrap();
        assert!(start(&c, b.id, None, &now("11:00:00")).is_err(), "its slot is over");
    }

    #[test]
    fn day_sessions_start_with_a_slot_and_carry_over() {
        let c = db();
        let s = create(&c, &day_only("Read", "2026-11-25"), "user").unwrap();
        assert!(tick(&c, &now("08:00:00"), true).unwrap());
        let s = get(&c, s.id).unwrap();
        assert_eq!((s.day.as_str(), s.carried_from.as_deref()), ("2026-11-27", Some("2026-11-25")));
        assert!(!tick(&c, &now("08:00:01"), true).unwrap(), "nothing more to do");

        assert!(start(&c, s.id, None, &now("13:20:30")).is_err(), "needs until when");
        assert!(start(&c, s.id, Some("13:00"), &now("13:20:30")).is_err());
        let s = start(&c, s.id, Some("14:00"), &now("13:20:30")).unwrap();
        assert_eq!((s.start.as_deref(), s.end.as_deref(), s.state.as_str()), (Some("13:20"), Some("14:00"), "running"));

        // Carry-over off: left where it was.
        let old = create(&c, &day_only("Old", "2026-11-20"), "user").unwrap();
        tick(&c, &now("08:00:00"), false).unwrap();
        assert_eq!(get(&c, old.id).unwrap().day, "2026-11-20");
    }

    #[test]
    fn the_clock_starts_and_misses_sessions() {
        let c = db();
        let a = create(&c, &slot("A", "09:00", "10:00"), "user").unwrap();
        let b = create(&c, &slot("B", "10:00", "11:00"), "user").unwrap();
        let gone = create(&c, &SessionInput { alert_start: true, ..slot("Gone", "06:00", "07:00") }, "user").unwrap();
        assert!(!tick(&c, &now("05:59:00"), true).unwrap());
        assert!(tick(&c, &now("09:00:00"), true).unwrap());
        assert_eq!(get(&c, a.id).unwrap().state, "running");
        assert_eq!(get(&c, gone.id).unwrap().state, "missed", "its slot went by");
        assert!(tick(&c, &now("10:00:00"), true).unwrap());
        assert_eq!(get(&c, a.id).unwrap().state, "done", "B took over at A's end");
        assert_eq!(get(&c, b.id).unwrap().state, "running");

        // Overlapping plans: the latest one runs, the earlier never takes it back.
        let c = db();
        let early = create(&c, &slot("Early", "09:00", "12:00"), "user").unwrap();
        let late = create(&c, &slot("Late", "09:30", "10:00"), "user").unwrap();
        tick(&c, &now("09:45:00"), true).unwrap();
        tick(&c, &now("09:45:01"), true).unwrap();
        assert_eq!(active(&c).unwrap().unwrap().id, late.id);
        assert_eq!(get(&c, early.id).unwrap().state, "planned");
        finish(&c, late.id, true, &now("10:00:00")).unwrap();
        tick(&c, &now("10:00:01"), true).unwrap();
        assert_eq!(active(&c).unwrap().unwrap().id, early.id, "once free, the earlier one runs for the rest of its slot");
    }

    #[test]
    fn extending_pushes_the_next_session_and_stops_after_an_hour() {
        let c = db();
        let a = create(&c, &SessionInput { alert_end: true, ..slot("A", "13:00", "14:00") }, "user").unwrap();
        let b = create(&c, &SessionInput { alert_start: true, ..slot("B", "14:00", "15:30") }, "user").unwrap();
        let far = create(&c, &slot("Far", "16:00", "17:00"), "user").unwrap();
        let a = start(&c, a.id, None, &now("13:00:00")).unwrap();
        assert_eq!(a.call_at.as_deref(), Some("2026-11-27T14:00:00"), "end alert: rings at the end");
        let ringing_ids = ringing(&c, &now("14:00:00")).unwrap().into_iter().map(|s| s.id).collect::<Vec<_>>();
        assert_eq!(ringing_ids, [a.id, b.id], "one screen: A ends, B starts");

        let a = extend(&c, a.id, 15, &now("14:00:30")).unwrap();
        assert_eq!((a.end.as_deref(), a.extended, a.call_at.as_deref()), (Some("14:15"), true, Some("2026-11-27T14:15:00")));
        let b = get(&c, b.id).unwrap();
        assert_eq!((b.start.as_deref(), b.end.as_deref(), b.call_at.as_deref()), (Some("14:15"), Some("15:30"), Some("2026-11-27T14:15:00")));
        assert_eq!(get(&c, far.id).unwrap().start.as_deref(), Some("16:00"));

        // Late on it: extending counts from now, to the minute.
        let a = extend(&c, a.id, 15, &now("14:40:30")).unwrap();
        assert_eq!(a.end.as_deref(), Some("14:55"));
        // Its end is the one the user sees: changed, nothing is added on top.
        let a = update(&c, a.id, &SessionInput { alert_end: true, ..slot("A", "13:00", "14:30") }).unwrap();
        assert_eq!((a.end.as_deref(), a.call_at.as_deref()), (Some("14:30"), Some("2026-11-27T14:30:00")));
        assert!(extend(&c, a.id, 15, &now("15:30:00")).is_err(), "an hour past its end");
        assert!(extend(&c, far.id, 15, &now("15:00:00")).is_err(), "not running");
    }

    #[test]
    fn the_next_start_is_put_off_by_giving_the_current_session_more_time() {
        let c = db();
        let a = create(&c, &slot("A", "13:00", "14:00"), "user").unwrap();
        let b = create(&c, &SessionInput { alert_start: true, ..slot("B", "14:00", "15:00") }, "user").unwrap();
        start(&c, a.id, None, &now("13:00:00")).unwrap();
        assert!(snooze(&c, b.id, 5, &now("14:00:10")).is_err(), "A and B would ring in turn");

        // More time on A moves both calls together: one screen again at its new end.
        let a = extend(&c, a.id, 15, &now("14:00:10")).unwrap();
        let b = get(&c, b.id).unwrap();
        assert_eq!((a.call_at.as_deref(), b.call_at.as_deref()), (Some("2026-11-27T14:15:00"), Some("2026-11-27T14:15:00")));

        // Nothing in progress: a start can be put off again.
        finish(&c, a.id, true, &now("14:15:00")).unwrap();
        let b = snooze(&c, b.id, 5, &now("14:15:00")).unwrap();
        assert_eq!(b.call_at.as_deref(), Some("2026-11-27T14:20:00"));
    }

    #[test]
    fn a_session_an_extension_covers_whole_is_left_to_do_at_any_time() {
        let c = db();
        let a = create(&c, &SessionInput { alert_end: true, ..slot("A", "12:00", "12:45") }, "user").unwrap();
        let b = create(&c, &SessionInput { alert_start: true, ..slot("B", "12:45", "13:00") }, "user").unwrap();
        let after = create(&c, &SessionInput { alert_start: true, ..slot("After", "13:00", "14:00") }, "user").unwrap();
        start(&c, a.id, None, &now("12:00:00")).unwrap();
        assert_eq!(ringing(&c, &now("12:45:00")).unwrap().len(), 2, "A ends, B starts");

        extend(&c, a.id, 15, &now("12:45:10")).unwrap();
        let b = get(&c, b.id).unwrap();
        assert_eq!((b.day.as_str(), b.start, b.end, b.call_at, b.state.as_str()), ("2026-11-27", None, None, None, "planned"));
        assert_eq!(get(&c, after.id).unwrap().start.as_deref(), Some("13:00"), "starts at the new end: untouched");
        assert!(ringing(&c, &now("12:45:20")).unwrap().is_empty(), "the screen is answered");
    }

    #[test]
    fn time_away_from_the_computer_is_not_worked() {
        let c = db();
        let s = create(&c, &slot("Report", "09:00", "12:00"), "user").unwrap();
        start(&c, s.id, None, &now("09:00:00")).unwrap();
        assert!(!came_back(&c, &now("09:30:00"), &now("09:34:59"), gap(&now("09:30:00"), &now("09:34:59"))).unwrap(), "a short sleep changes nothing");
        assert_eq!(get(&c, s.id).unwrap().state, "running");

        // Asleep an hour: on a break since it left, and asked about it at once.
        assert!(came_back(&c, &now("09:30:00"), &now("10:30:00"), gap(&now("09:30:00"), &now("10:30:00"))).unwrap());
        let p = get(&c, s.id).unwrap();
        assert_eq!((p.state.as_str(), p.worked_secs), ("paused", 1800));
        assert!(ringing(&c, &now("10:30:00")).unwrap().iter().any(|r| r.id == s.id), "still on a break?");

        // Shut down, back on Monday: over at the moment it left, stopped before its end.
        resume(&c, s.id, &now("10:30:00")).unwrap();
        assert!(came_back(&c, &now("11:00:00"), "2026-11-30T09:00:00", gap(&now("11:00:00"), "2026-11-30T09:00:00")).unwrap());
        let d = get(&c, s.id).unwrap();
        assert_eq!((d.state.as_str(), d.worked_secs, d.call_at), ("stopped", 3600, None));
        assert!(active(&c).unwrap().is_none());

        // Left once its end had come: done.
        let late = create(&c, &slot("Late", "13:00", "14:00"), "user").unwrap();
        start(&c, late.id, None, &now("13:00:00")).unwrap();
        assert!(came_back(&c, &now("14:20:00"), "2026-11-28T08:00:00", gap(&now("14:20:00"), "2026-11-28T08:00:00")).unwrap());
        assert_eq!(get(&c, late.id).unwrap().state, "done");
        assert!(!came_back(&c, &now("15:00:00"), "2026-11-28T09:00:00", gap(&now("15:00:00"), "2026-11-28T09:00:00")).unwrap(), "nothing running, nothing to do");
    }

    #[test]
    fn extending_stays_within_the_day() {
        let c = db();
        let s = create(&c, &slot("Late", "23:00", "23:50"), "user").unwrap();
        start(&c, s.id, None, &now("23:00:00")).unwrap();
        let s = extend(&c, s.id, 15, &now("23:45:00")).unwrap();
        assert_eq!(s.end.as_deref(), Some("23:59"));
        assert!(extend(&c, s.id, 15, &now("23:58:00")).is_err(), "already ends at midnight");
    }

    #[test]
    fn a_new_slot_forgets_it_was_extended() {
        let c = db();
        let s = create(&c, &slot("A", "09:00", "10:00"), "user").unwrap();
        start(&c, s.id, None, &now("09:00:00")).unwrap();
        extend(&c, s.id, 15, &now("10:00:00")).unwrap();
        finish(&c, s.id, false, &now("10:05:00")).unwrap();
        // Rescheduled, then started on a slot of its own: a fresh slot.
        let copy = reschedule(&c, s.id, "2026-11-27", None, None, &now("10:06:00")).unwrap();
        let copy = start(&c, copy.id, Some("11:00"), &now("10:10:00")).unwrap();
        assert_eq!((copy.end.as_deref(), copy.extended), (Some("11:00"), false));
    }

    #[test]
    fn not_today_moves_it_to_tomorrow() {
        let c = db();
        let p = crate::notes::create_page(&c, None, "Report", "", "user").unwrap();
        let s = create(
            &c,
            &SessionInput { alert_start: true, color: Some("rose".into()), page_ids: vec![p.id], ..slot("Write", "14:00", "15:00") },
            "user",
        )
        .unwrap();
        let next = skip(&c, s.id, &now("14:00:05")).unwrap();
        assert_eq!(get(&c, s.id).unwrap().state, "skipped");
        assert_eq!((next.day.as_str(), next.start.as_deref(), next.state.as_str()), ("2026-11-28", None, "planned"));
        assert_eq!((next.color.as_deref(), next.pages.len(), next.alert_start), (Some("rose"), 1, true));
        assert!(skip(&c, s.id, &now("14:00:06")).is_err());
    }

    #[test]
    fn reschedule_moves_or_copies() {
        let c = db();
        let s = create(&c, &slot("A", "09:00", "10:00"), "user").unwrap();
        let moved = reschedule(&c, s.id, "2026-11-28", Some("09:00"), Some("10:00"), &now("08:00:00")).unwrap();
        assert_eq!((moved.id, moved.day.as_str()), (s.id, "2026-11-28"), "not started: moved");

        let r = create(&c, &slot("R", "09:00", "10:00"), "user").unwrap();
        start(&c, r.id, None, &now("09:00:00")).unwrap();
        let copy = reschedule(&c, r.id, "2026-11-28", None, None, &now("09:30:00")).unwrap();
        assert_ne!(copy.id, r.id);
        assert_eq!((get(&c, r.id).unwrap().state.as_str(), copy.state.as_str()), ("stopped", "planned"));

        let missed = create(&c, &slot("M", "06:00", "07:00"), "user").unwrap();
        tick(&c, &now("08:00:00"), true).unwrap();
        let back = update(&c, missed.id, &slot("M", "18:00", "19:00")).unwrap();
        assert_eq!(back.state, "planned", "given a new time, a missed session is planned again");
        assert!(update(&c, r.id, &slot("R", "11:00", "12:00")).is_err(), "it ran: reschedule instead");
    }
}
