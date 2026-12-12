//! Repeating sessions. A series holds what its sessions copy (title, times,
//! colour, notes, alerts) and the weekdays they come back on, from its first day
//! to its last, or for good.
//!
//! Its sessions are real ones, made ahead of time by `fill`: two weeks ahead with
//! the clock, further when a calendar looks further. Each remembers the day it was
//! made for (`series_day`), so moving one keeps it in the series and no day is
//! ever made twice: a session deleted from a series stays gone.
//!
//! A series changes from one of its sessions, "from this one on": the sessions
//! still planned after it are made again from the new series, while those that
//! ran keep what they were.

use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::notes::{NOW, Result};
use crate::sessions::{self, DAY_FMT, Session, SessionInput, parse_day, parse_now, today_of};

/// Days the clock keeps made ahead.
const AHEAD_DAYS: i64 = 14;
/// Furthest a calendar can make them, from today.
const MAX_AHEAD_DAYS: i64 = 730;
/// Every day of the week.
const EVERY_DAY: u8 = 0b111_1111;

/// How a session repeats.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Repeat {
    /// Days of the week it comes back on: bit 0 is Monday, bit 6 Sunday.
    pub weekdays: u8,
    /// Last day it comes back (`YYYY-MM-DD`); none repeats for good.
    pub until: Option<String>,
}

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

fn day_str(d: NaiveDate) -> String {
    d.format(DAY_FMT).to_string()
}

fn on(weekdays: u8, d: NaiveDate) -> bool {
    weekdays & (1 << d.weekday().num_days_from_monday()) != 0
}

/// Checks a repeat that runs from `from`.
fn clean(r: &Repeat, from: &str) -> Result<Repeat> {
    if !(1..=EVERY_DAY).contains(&r.weekdays) {
        return Err(format!("Repeat on weekdays {} is out of range", r.weekdays));
    }
    let until = match r.until.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(u) => {
            let u = day_str(parse_day(u)?);
            if u.as_str() < from {
                return Err("A series must end after it starts".into());
            }
            Some(u)
        }
    };
    Ok(Repeat { weekdays: r.weekdays, until })
}

/// The day the clock keeps series made up to.
pub fn horizon(now: &str) -> Result<String> {
    Ok(day_str(parse_now(now)?.date() + Duration::days(AHEAD_DAYS)))
}

/// Writes what every new session of the series starts as.
fn set_template(conn: &Connection, id: i64, input: &SessionInput, r: &Repeat) -> Result<()> {
    let c = sessions::clean(conn, input)?;
    conn.execute(
        &format!(
            "UPDATE session_series SET title = ?1, start_time = ?2, end_time = ?3, color = ?4, alert_start = ?5,
               alert_end = ?6, weekdays = ?7, last_day = ?8, updated_at = {NOW}
             WHERE id = ?9"
        ),
        params![c.title, c.start, c.end, c.color, input.alert_start, input.alert_end, r.weekdays, r.until, id],
    )
    .map_err(err)?;
    conn.execute("DELETE FROM series_pages WHERE series_id = ?1", params![id]).map_err(err)?;
    for (pos, pid) in c.page_ids.iter().enumerate() {
        conn.execute(
            "INSERT INTO series_pages (series_id, page_id, position) VALUES (?1, ?2, ?3)",
            params![id, pid, pos as i64],
        )
        .map_err(|e| format!("Note {pid}: {e}"))?;
    }
    Ok(())
}

/// A new series from `first` on, filled up to `filled_to` (nothing yet).
fn insert(conn: &Connection, input: &SessionInput, r: &Repeat, first: &str, source: &str) -> Result<i64> {
    let before = day_str(parse_day(first)? - Duration::days(1));
    conn.execute(
        "INSERT INTO session_series (title, weekdays, first_day, filled_to, source) VALUES ('', ?1, ?2, ?3, ?4)",
        params![r.weekdays, first, before, source],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    set_template(conn, id, input, r)?;
    Ok(id)
}

/// Makes the series' session for `day`, unless that day has one already.
fn make(conn: &Connection, id: i64, day: &str) -> Result<bool> {
    let made = conn
        .execute(
            "INSERT OR IGNORE INTO sessions
               (title, day, start_time, end_time, color, alert_start, alert_end, source, series_id, series_day)
             SELECT title, ?2, start_time, end_time, color, alert_start, alert_end, source, id, ?2
             FROM session_series WHERE id = ?1",
            params![id, day],
        )
        .map_err(err)?;
    if made == 0 {
        return Ok(false);
    }
    let sid = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO session_pages (session_id, page_id, position)
         SELECT ?1, sp.page_id, sp.position FROM series_pages sp
         JOIN pages p ON p.id = sp.page_id AND p.deleted_at IS NULL
         WHERE sp.series_id = ?2",
        params![sid, id],
    )
    .map_err(err)?;
    sessions::plan_call(conn, &sessions::get(conn, sid)?)?;
    Ok(true)
}

/// Makes one series' sessions up to `until`. Returns how many it made.
fn fill_series(conn: &Connection, id: i64, until: &str) -> Result<usize> {
    let (weekdays, first, last, filled): (u8, String, Option<String>, String) = conn
        .query_row(
            "SELECT weekdays, first_day, last_day, filled_to FROM session_series WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(err)?;
    if filled.as_str() >= until {
        return Ok(0);
    }
    let mut day = parse_day(&filled)?.succ_opt().ok_or("Day out of range")?.max(parse_day(&first)?);
    let end = parse_day(until)?.min(last.as_deref().map(parse_day).transpose()?.unwrap_or(NaiveDate::MAX));
    let mut made = 0;
    while day <= end {
        if on(weekdays, day) && make(conn, id, &day_str(day))? {
            made += 1;
        }
        day = day.succ_opt().ok_or("Day out of range")?;
    }
    conn.execute("UPDATE session_series SET filled_to = ?1 WHERE id = ?2", params![until, id]).map_err(err)?;
    Ok(made)
}

/// Makes the sessions of every series up to `until` (`YYYY-MM-DD`). Returns how
/// many it made.
pub fn fill(conn: &Connection, until: &str) -> Result<usize> {
    let until = day_str(parse_day(until)?);
    let mut stmt = conn
        .prepare("SELECT id FROM session_series WHERE filled_to < ?1 AND (last_day IS NULL OR filled_to < last_day)")
        .map_err(err)?;
    let ids = stmt
        .query_map(params![until], |r| r.get::<_, i64>(0))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    if ids.is_empty() {
        return Ok(0);
    }
    let tx = conn.unchecked_transaction().map_err(err)?;
    let mut made = 0;
    for id in ids {
        made += fill_series(conn, id, &until)?;
    }
    tx.commit().map_err(err)?;
    Ok(made)
}

/// Before a calendar shows days up to `to`: their repeating sessions exist, up to
/// a limit (an endless series would otherwise fill forever).
pub fn fill_for(conn: &Connection, to: &str, now: &str) -> Result<usize> {
    let limit = day_str(parse_now(now)?.date() + Duration::days(MAX_AHEAD_DAYS));
    let to = day_str(parse_day(to)?);
    fill(conn, to.min(limit).as_str())
}

/// Sessions of a series are made from `day`, two weeks ahead of it or of today.
fn fill_from(conn: &Connection, id: i64, day: &str, now: &str) -> Result<usize> {
    let from = parse_day(day)?.max(parse_day(today_of(now))?);
    fill_series(conn, id, &day_str(from + Duration::days(AHEAD_DAYS)))
}

/// The day a session was made for in its series.
fn series_day(conn: &Connection, id: i64) -> Result<String> {
    conn.query_row("SELECT series_day FROM sessions WHERE id = ?1", params![id], |r| r.get(0)).map_err(err)
}

/// The series' session on `day`, if it comes back that day.
pub fn session_on(conn: &Connection, id: i64, day: &str) -> Result<Option<Session>> {
    fill_series(conn, id, day)?;
    let found: Option<i64> = conn
        .query_row(
            "SELECT id FROM sessions WHERE series_id = ?1 AND day = ?2 ORDER BY id LIMIT 1",
            params![id, day],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    found.map(|sid| sessions::get(conn, sid)).transpose()
}

/// Drops the sessions of a series still planned from `from` on, but `keep`.
fn drop_planned(conn: &Connection, id: i64, from: &str, keep: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM sessions WHERE series_id = ?1 AND series_day >= ?2 AND id != ?3 AND state = 'planned'",
        params![id, from, keep],
    )
    .map_err(err)?;
    Ok(())
}

/// A session that repeats from `input.day` on. Returns its first session (the
/// first day from then on that the repeat takes).
pub fn create(conn: &Connection, input: &SessionInput, repeat: &Repeat, source: &str, now: &str) -> Result<Session> {
    let first = day_str(parse_day(input.day.trim())?);
    let r = clean(repeat, &first)?;
    sessions::refuse_trashed(conn, &input.page_ids, &[])?;
    let tx = conn.unchecked_transaction().map_err(err)?;
    let id = insert(conn, input, &r, &first, source)?;
    fill_from(conn, id, &first, now)?;
    let found: Option<i64> = conn
        .query_row(
            "SELECT id FROM sessions WHERE series_id = ?1 ORDER BY series_day LIMIT 1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    let Some(sid) = found else {
        return Err("This repeat takes no day before it ends".into());
    };
    tx.commit().map_err(err)?;
    sessions::get(conn, sid)
}

/// Changes a session, and its series from it on:
/// - not in a series, with a repeat: it starts one, on its own day;
/// - in a series, with a repeat: the series changes, and its sessions still
///   planned after this one are made again;
/// - in a series, without one: the series ends with this session.
pub fn update_following(
    conn: &Connection,
    id: i64,
    input: &SessionInput,
    repeat: Option<&Repeat>,
    now: &str,
) -> Result<Session> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let s = sessions::update(conn, id, input)?;
    match (s.series_id, repeat) {
        (None, None) => {}
        (None, Some(r)) => {
            let r = clean(r, &s.day)?;
            let sid = insert(conn, input, &r, &s.day, &s.source)?;
            conn.execute(
                &format!("UPDATE sessions SET series_id = ?1, series_day = ?2, updated_at = {NOW} WHERE id = ?3"),
                params![sid, s.day, id],
            )
            .map_err(err)?;
            fill_from(conn, sid, &s.day, now)?;
        }
        (Some(sid), None) => {
            let from = series_day(conn, id)?;
            drop_planned(conn, sid, &from, id)?;
            conn.execute(
                &format!("UPDATE session_series SET last_day = ?1, updated_at = {NOW} WHERE id = ?2"),
                params![from, sid],
            )
            .map_err(err)?;
        }
        (Some(sid), Some(r)) => {
            let from = series_day(conn, id)?;
            let r = clean(r, &from)?;
            set_template(conn, sid, input, &r)?;
            drop_planned(conn, sid, &from, id)?;
            conn.execute(
                "UPDATE session_series SET filled_to = MIN(filled_to, ?1) WHERE id = ?2",
                params![from, sid],
            )
            .map_err(err)?;
            fill_from(conn, sid, &from, now)?;
        }
    }
    tx.commit().map_err(err)?;
    sessions::get(conn, id)
}

/// Deletes a session; with `following`, its series ends before it (and the
/// sessions still planned after it go too).
pub fn delete(conn: &Connection, id: i64, following: bool) -> Result<()> {
    let sid = sessions::get(conn, id)?.series_id.filter(|_| following);
    let Some(sid) = sid else { return sessions::delete(conn, id) };
    let tx = conn.unchecked_transaction().map_err(err)?;
    let from = series_day(conn, id)?;
    drop_planned(conn, sid, &from, id)?;
    sessions::delete(conn, id)?;
    let first: String = conn
        .query_row("SELECT first_day FROM session_series WHERE id = ?1", params![sid], |r| r.get(0))
        .map_err(err)?;
    if from <= first {
        // Nothing of it is left before: the series goes (its sessions that ran stay).
        conn.execute("DELETE FROM session_series WHERE id = ?1", params![sid]).map_err(err)?;
    } else {
        let last = day_str(parse_day(&from)? - Duration::days(1));
        conn.execute(
            &format!("UPDATE session_series SET last_day = ?1, updated_at = {NOW} WHERE id = ?2"),
            params![last, sid],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sessions::{finish, list_range, skip, start, tick, update};

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        crate::db::migrate(&conn).unwrap();
        conn
    }

    /// Friday 27 November 2026, at `time`.
    fn now(time: &str) -> String {
        format!("2026-11-27T{time}")
    }

    fn standup() -> SessionInput {
        SessionInput {
            title: "Standup".into(),
            day: "2026-11-27".into(),
            start: Some("09:00".into()),
            end: Some("09:15".into()),
            alert_start: true,
            ..Default::default()
        }
    }

    const WEEKDAYS: u8 = 0b001_1111;
    const MONDAY: u8 = 0b000_0001;

    fn days(c: &Connection, from: &str, to: &str) -> Vec<String> {
        list_range(c, from, to).unwrap().into_iter().map(|s| s.day).collect()
    }

    #[test]
    fn a_series_is_made_ahead_on_its_weekdays() {
        let c = db();
        let first = create(&c, &standup(), &Repeat { weekdays: WEEKDAYS, until: None }, "user", &now("08:00:00")).unwrap();
        assert_eq!((first.day.as_str(), first.call_at.as_deref()), ("2026-11-27", Some("2026-11-27T09:00:00")));
        assert_eq!(first.repeat, Some(Repeat { weekdays: WEEKDAYS, until: None }));
        assert_eq!(
            days(&c, "2026-11-27", "2026-12-04"),
            ["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
            "Monday to Friday, the weekend left out"
        );
        assert_eq!(days(&c, "2026-12-14", "2026-12-14"), Vec::<String>::new(), "two weeks ahead, no more");
        // The clock keeps two weeks ahead; a calendar looking further makes more, up to a limit.
        assert!(tick(&c, "2026-11-30T08:00:00", true).unwrap());
        assert_eq!(days(&c, "2026-12-14", "2026-12-14"), ["2026-12-14"]);
        fill_for(&c, "2030-01-01", &now("08:00:00")).unwrap();
        assert!(!days(&c, "2028-11-01", "2028-11-30").is_empty());
        assert!(days(&c, "2029-01-01", "2030-01-01").is_empty(), "two years ahead at most");

        // A Monday-only series started on a Friday begins on the Monday; one with no day left fails.
        let m = create(&c, &standup(), &Repeat { weekdays: MONDAY, until: None }, "user", &now("08:00:00")).unwrap();
        assert_eq!(m.day, "2026-11-30");
        let never = Repeat { weekdays: MONDAY, until: Some("2026-11-29".into()) };
        assert!(create(&c, &standup(), &never, "user", &now("08:00:00")).is_err());
        assert!(create(&c, &standup(), &Repeat { weekdays: 0, until: None }, "user", &now("08:00:00")).is_err());
        assert_eq!(c.query_row("SELECT COUNT(*) FROM session_series", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
    }

    #[test]
    fn its_sessions_live_on_their_own() {
        let c = db();
        let p = crate::notes::create_page(&c, None, "Notes", "", "user").unwrap();
        let input = SessionInput { page_ids: vec![p.id], ..standup() };
        let first = create(&c, &input, &Repeat { weekdays: EVERY_DAY, until: None }, "user", &now("08:00:00")).unwrap();
        assert_eq!(first.pages.len(), 1, "the series' notes come along");

        // Moved by hand: still in the series, and its day is not made again.
        let sat = session_on(&c, first.series_id.unwrap(), "2026-11-28").unwrap().unwrap();
        update(&c, sat.id, &SessionInput { day: "2026-11-29".into(), ..input.clone() }).unwrap();
        fill_for(&c, "2026-12-31", &now("08:00:00")).unwrap();
        assert_eq!(days(&c, "2026-11-28", "2026-11-29"), ["2026-11-29", "2026-11-29"]);
        // Deleted from the series: gone for good.
        let mon = session_on(&c, first.series_id.unwrap(), "2026-11-30").unwrap().unwrap();
        delete(&c, mon.id, false).unwrap();
        fill_for(&c, "2027-01-31", &now("08:00:00")).unwrap();
        assert!(days(&c, "2026-11-30", "2026-11-30").is_empty());

        // Run like any session; "not today" leaves tomorrow to the series.
        start(&c, first.id, None, &now("09:00:00")).unwrap();
        finish(&c, first.id, true, &now("09:15:00")).unwrap();
        let dec = session_on(&c, first.series_id.unwrap(), "2026-12-01").unwrap().unwrap();
        let next = skip(&c, dec.id, "2026-12-01T09:00:00").unwrap();
        assert_eq!((next.day.as_str(), next.series_id), ("2026-12-02", first.series_id));
        assert_eq!(days(&c, "2026-12-02", "2026-12-02").len(), 1, "no second session that day");

        // A day-only session of a series is missed when its day goes by, not carried over.
        let read = SessionInput { title: "Read".into(), day: "2026-11-27".into(), ..Default::default() };
        let r = create(&c, &read, &Repeat { weekdays: EVERY_DAY, until: None }, "user", &now("08:00:00")).unwrap();
        tick(&c, "2026-11-28T08:00:00", true).unwrap();
        let r = sessions::get(&c, r.id).unwrap();
        assert_eq!((r.day.as_str(), r.state.as_str()), ("2026-11-27", "missed"));
    }

    #[test]
    fn changing_it_from_one_session_on() {
        let c = db();
        let first = create(&c, &standup(), &Repeat { weekdays: WEEKDAYS, until: None }, "user", &now("08:00:00")).unwrap();
        let sid = first.series_id.unwrap();
        let tue = session_on(&c, sid, "2026-12-01").unwrap().unwrap();

        // From Tuesday: at 10:00, Tuesdays and Thursdays. Before it, nothing moves.
        let later = SessionInput { start: Some("10:00".into()), end: Some("10:30".into()), day: tue.day.clone(), ..standup() };
        let tue = update_following(&c, tue.id, &later, Some(&Repeat { weekdays: 0b000_1010, until: None }), &now("08:00:00")).unwrap();
        assert_eq!((tue.start.as_deref(), tue.series_id), (Some("10:00"), Some(sid)));
        let list = list_range(&c, "2026-11-27", "2026-12-04").unwrap();
        let got = list.iter().map(|s| (s.day.as_str(), s.start.as_deref().unwrap())).collect::<Vec<_>>();
        assert_eq!(
            got,
            [("2026-11-27", "09:00"), ("2026-11-30", "09:00"), ("2026-12-01", "10:00"), ("2026-12-03", "10:00")]
        );

        // Without a repeat: the series ends with this one.
        let thu = session_on(&c, sid, "2026-12-03").unwrap().unwrap();
        update_following(&c, thu.id, &SessionInput { day: thu.day.clone(), ..later.clone() }, None, &now("08:00:00")).unwrap();
        fill_for(&c, "2027-01-31", &now("08:00:00")).unwrap();
        assert_eq!(days(&c, "2026-12-03", "2027-01-31"), ["2026-12-03"]);

        // A one-off session can start a series.
        let once = sessions::create(&c, &SessionInput { title: "Gym".into(), ..standup() }, "user").unwrap();
        let once = update_following(&c, once.id, &SessionInput { title: "Gym".into(), ..standup() }, Some(&Repeat { weekdays: MONDAY, until: Some("2026-12-14".into()) }), &now("08:00:00")).unwrap();
        assert!(once.series_id.is_some());
        fill_for(&c, "2026-12-31", &now("08:00:00")).unwrap();
        let gym = list_range(&c, "2026-11-27", "2026-12-31").unwrap().into_iter().filter(|s| s.title == "Gym").map(|s| s.day).collect::<Vec<_>>();
        assert_eq!(gym, ["2026-11-27", "2026-11-30", "2026-12-07", "2026-12-14"], "its own day, then Mondays up to its end");
    }

    #[test]
    fn deleting_from_one_session_on() {
        let c = db();
        let first = create(&c, &standup(), &Repeat { weekdays: EVERY_DAY, until: None }, "user", &now("08:00:00")).unwrap();
        let sid = first.series_id.unwrap();
        start(&c, first.id, None, &now("09:00:00")).unwrap();
        finish(&c, first.id, true, &now("09:15:00")).unwrap();
        let wed = session_on(&c, sid, "2026-12-02").unwrap().unwrap();
        delete(&c, wed.id, true).unwrap();
        fill_for(&c, "2027-01-31", &now("10:00:00")).unwrap();
        assert_eq!(days(&c, "2026-11-27", "2027-01-31"), ["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]);

        // What ran stays in the series; deleted from its first day, the series goes.
        delete(&c, session_on(&c, sid, "2026-11-28").unwrap().unwrap().id, true).unwrap();
        let s = sessions::get(&c, first.id).unwrap();
        assert_eq!((s.state.as_str(), s.series_id), ("done", Some(sid)));
        delete(&c, first.id, true).unwrap();
        assert_eq!(c.query_row("SELECT COUNT(*) FROM session_series", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        assert!(days(&c, "2026-11-27", "2027-01-31").is_empty());
    }
}
