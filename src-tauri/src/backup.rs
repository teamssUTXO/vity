//! Everything the user has in vity as one JSON file, and back.
//!
//! A backup lists each table's rows as `{column: value}`. Writing one reads every
//! table as it is. Reading one replaces every table, in one transaction: either all
//! of the file is in, or nothing changed. A backup from an older vity goes in too:
//! columns it lacks take their default, and tables or columns since dropped are
//! left out. One from a newer vity is refused.

use std::collections::BTreeMap;

use rusqlite::Connection;
use rusqlite::types::{Value as Sql, ValueRef};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::notes::Result;

const FORMAT: &str = "vity-backup";

type Row = Map<String, Value>;

#[derive(Debug, Serialize, Deserialize)]
pub struct Backup {
    pub format: String,
    /// The database's schema version when it was written.
    pub schema: i64,
    /// Local time, `YYYY-MM-DDTHH:MM:SS`.
    pub exported_at: String,
    pub tables: BTreeMap<String, Vec<Row>>,
}

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

fn schema(conn: &Connection) -> Result<i64> {
    conn.pragma_query_value(None, "user_version", |r| r.get(0)).map_err(err)
}

/// The tables that hold data: not SQLite's own, nor the search index and its parts
/// (rebuilt from the notes).
fn tables(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt = conn
        .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .map_err(err)?;
    let all: Vec<(String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get::<_, Option<String>>(1)?.unwrap_or_default())))
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)?;
    let virtual_tables: Vec<&str> =
        all.iter().filter(|(_, sql)| sql.starts_with("CREATE VIRTUAL TABLE")).map(|(n, _)| n.as_str()).collect();
    Ok(all
        .iter()
        .map(|(name, _)| name)
        .filter(|name| !virtual_tables.iter().any(|v| *name == v || name.starts_with(&format!("{v}_"))))
        .cloned()
        .collect())
}

fn columns(conn: &Connection, table: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(&format!("SELECT name FROM pragma_table_info('{table}')")).map_err(err)?;
    stmt.query_map([], |r| r.get(0)).map_err(err)?.collect::<rusqlite::Result<_>>().map_err(err)
}

fn to_json(v: ValueRef, table: &str, column: &str) -> Result<Value> {
    Ok(match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => i.into(),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map_or(Value::Null, Value::Number),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(_) => return Err(format!("{table}.{column} holds binary data, which a backup cannot carry")),
    })
}

fn to_sql(v: &Value, table: &str, column: &str) -> Result<Sql> {
    Ok(match v {
        Value::Null => Sql::Null,
        Value::Bool(b) => Sql::Integer(i64::from(*b)),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Sql::Integer(i),
            None => Sql::Real(n.as_f64().unwrap_or_default()),
        },
        Value::String(s) => Sql::Text(s.clone()),
        _ => return Err(format!("{table}.{column}: a list or an object is not a value")),
    })
}

/// Every table's rows, as they are, all read at one instant: `vity --mcp` may
/// write in between, and a link read without the row it points to would make
/// the file one that cannot be imported.
pub fn export(conn: &Connection, now: &str) -> Result<Backup> {
    crate::db::atomic(conn, || read_all(conn, now))
}

fn read_all(conn: &Connection, now: &str) -> Result<Backup> {
    let mut out = BTreeMap::new();
    for table in tables(conn)? {
        let cols = columns(conn, &table)?;
        let mut stmt = conn.prepare(&format!("SELECT * FROM \"{table}\" ORDER BY rowid")).map_err(err)?;
        let mut rows = stmt.query([]).map_err(err)?;
        let mut list = Vec::new();
        while let Some(r) = rows.next().map_err(err)? {
            let mut row = Row::new();
            for (i, col) in cols.iter().enumerate() {
                row.insert(col.clone(), to_json(r.get_ref(i).map_err(err)?, &table, col)?);
            }
            list.push(row);
        }
        out.insert(table, list);
    }
    Ok(Backup { format: FORMAT.into(), schema: schema(conn)?, exported_at: now.into(), tables: out })
}

/// Writes an export to `dir` as `<name>-YYYY-MM-DD-HH-MM-SS.json`, never over
/// another file: a second one in the same second gets `-2`, `-3`… The copy kept
/// before an import must survive the next import.
pub fn save(conn: &Connection, dir: &std::path::Path, name: &str, now: &str) -> Result<std::path::PathBuf> {
    let text = serde_json::to_vec_pretty(&export(conn, now)?).map_err(|e| e.to_string())?;
    let stem = format!("{name}-{}", now.replace([':', 'T'], "-"));
    let part = dir.join(format!("{stem}.json.part"));
    std::fs::write(&part, text).map_err(|e| e.to_string())?;
    let path = (1..)
        .map(|n| dir.join(if n == 1 { format!("{stem}.json") } else { format!("{stem}-{n}.json") }))
        .find(|p| !p.exists())
        .expect("a free name");
    std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Reads a backup file's text, refusing anything this vity cannot take in.
pub fn parse(conn: &Connection, text: &str) -> Result<Backup> {
    let backup: Backup = serde_json::from_str(text).map_err(|_| "This file is not a vity backup.".to_string())?;
    if backup.format != FORMAT {
        return Err("This file is not a vity backup.".into());
    }
    if backup.schema > schema(conn)? {
        return Err("This backup comes from a newer vity: update vity, then import it again.".into());
    }
    Ok(backup)
}

/// Replaces all the data with the backup's, in one transaction. Returns the rows put in.
pub fn import(conn: &Connection, backup: &Backup) -> Result<usize> {
    // Rows go in in any order; links are checked once all are in.
    conn.pragma_update(None, "foreign_keys", "OFF").map_err(err)?;
    let done = replace(conn, backup);
    conn.pragma_update(None, "foreign_keys", "ON").map_err(err)?;
    done
}

fn replace(conn: &Connection, backup: &Backup) -> Result<usize> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let mut count = 0;
    for table in tables(&tx)? {
        tx.execute(&format!("DELETE FROM \"{table}\""), []).map_err(err)?;
        let Some(rows) = backup.tables.get(&table) else { continue };
        let known = columns(&tx, &table)?;
        for row in rows {
            let cols: Vec<&String> = row.keys().filter(|c| known.contains(c)).collect();
            if cols.is_empty() {
                continue;
            }
            let names = cols.iter().map(|c| format!("\"{c}\"")).collect::<Vec<_>>().join(", ");
            let marks = vec!["?"; cols.len()].join(", ");
            let values = cols.iter().map(|c| to_sql(&row[c.as_str()], &table, c)).collect::<Result<Vec<_>>>()?;
            tx.execute(&format!("INSERT INTO \"{table}\" ({names}) VALUES ({marks})"), rusqlite::params_from_iter(values))
                .map_err(|e| format!("{table}: {e}"))?;
            count += 1;
        }
    }
    let broken: i64 = tx.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |r| r.get(0)).map_err(err)?;
    if broken > 0 {
        return Err(format!("This backup has {broken} broken link(s) between its data: nothing was changed."));
    }
    tx.execute("INSERT INTO pages_fts (pages_fts) VALUES ('rebuild')", []).map_err(err)?;
    // A session running when the backup was made takes a break from that moment,
    // as after the computer slept: the time since does not count as worked.
    let running: Vec<i64> = tx
        .prepare("SELECT id FROM sessions WHERE state = 'running'")
        .and_then(|mut q| q.query_map([], |r| r.get(0))?.collect())
        .map_err(err)?;
    for id in running {
        crate::sessions::pause(&tx, id, &backup.exported_at)?;
    }
    tx.commit().map_err(err)?;
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{notes, sessions};

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        crate::db::migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn a_session_running_in_a_backup_takes_a_break_from_the_export() {
        let old = db();
        let plan = sessions::SessionInput { title: "Write".into(), day: "2026-12-01".into(), start: Some("10:00".into()), end: Some("11:00".into()), ..Default::default() };
        let s = sessions::create(&old, &plan, "user").unwrap();
        sessions::start(&old, s.id, None, "2026-12-01T10:00:00").unwrap();
        let text = serde_json::to_string(&export(&old, "2026-12-01T10:30:00").unwrap()).unwrap();

        let app = db();
        import(&app, &parse(&app, &text).unwrap()).unwrap();
        let back = sessions::get(&app, s.id).unwrap();
        assert_eq!(back.state, "paused");
        // Days later, back to work for five minutes: only the half hour before the export, and those.
        sessions::resume(&app, s.id, "2026-12-05T09:00:00").unwrap();
        let done = sessions::finish(&app, s.id, true, "2026-12-05T09:05:00").unwrap();
        assert_eq!(done.worked_secs, 35 * 60);
    }

    #[test]
    fn a_saved_copy_is_never_overwritten() {
        let dir = std::env::temp_dir().join(format!("vity-save-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let c = filled();
        let first = save(&c, &dir, "vity-before-import", "2026-12-12T10:00:00").unwrap();
        c.execute("DELETE FROM pages", []).unwrap();
        let second = save(&c, &dir, "vity-before-import", "2026-12-12T10:00:00").unwrap();
        assert_ne!(first, second);
        assert!(first.ends_with("vity-before-import-2026-12-12-10-00-00.json"), "{first:?}");
        let kept = std::fs::read_to_string(&first).unwrap();
        assert!(kept.contains("\"pages\": [\n      {"), "the first copy still holds the notes");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2, "no .part left");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_export_made_while_another_process_writes_imports_back() {
        let dir = std::env::temp_dir().join(format!("vity-export-race-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("shared.db");
        let open = || {
            let c = Connection::open(&path).unwrap();
            c.pragma_update(None, "journal_mode", "WAL").unwrap();
            c.pragma_update(None, "foreign_keys", "ON").unwrap();
            c.pragma_update(None, "busy_timeout", 5000).unwrap();
            c
        };
        let app = open();
        crate::db::migrate(&app).unwrap();
        for i in 0..300 {
            notes::create_page(&app, None, &format!("note {i}"), &"text ".repeat(200), "user").unwrap();
        }
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let (flag, mcp) = (stop.clone(), open());
        // The other process plans a session on a note, then deletes it, again and again.
        let writer = std::thread::spawn(move || {
            let plan = sessions::SessionInput { title: "w".into(), day: "2026-12-20".into(), page_ids: vec![1], ..Default::default() };
            while !flag.load(std::sync::atomic::Ordering::Relaxed) {
                let s = sessions::create(&mcp, &plan, "mcp").unwrap();
                sessions::delete(&mcp, s.id).unwrap();
            }
        });
        let refused = (1..=100).find_map(|attempt| {
            let text = serde_json::to_string(&export(&app, "2026-12-12T10:00:00").unwrap()).unwrap();
            let fresh = db();
            import(&fresh, &parse(&fresh, &text).unwrap()).err().map(|e| (attempt, e))
        });
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        writer.join().unwrap();
        drop(app);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(refused, None, "every export imports back");
    }

    /// A space, a note in it, a session working on the note, a reminder.
    fn filled() -> Connection {
        let c = db();
        let space = notes::create_space(&c, "Garden").unwrap();
        let page = notes::create_page(&c, Some(space.id), "Tomatoes", "Water them at dusk", "user").unwrap();
        let input = sessions::SessionInput {
            title: "Plant".into(),
            day: "2026-12-01".into(),
            start: Some("10:00".into()),
            end: Some("11:00".into()),
            color: None,
            page_ids: vec![page.id],
            alert_start: false,
            alert_end: false,
        };
        sessions::create(&c, &input, "user").unwrap();
        c.execute("INSERT INTO alerts (message, fire_at) VALUES ('Water', '2026-12-01T18:00')", []).unwrap();
        c
    }

    fn rows(c: &Connection, table: &str) -> i64 {
        c.query_row(&format!("SELECT count(*) FROM \"{table}\""), [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn a_backup_goes_back_in_whole() {
        let from = filled();
        let text = serde_json::to_string(&export(&from, "2026-12-12T10:00:00").unwrap()).unwrap();

        let to = db();
        notes::create_space(&to, "Something else").unwrap();
        let backup = parse(&to, &text).unwrap();
        import(&to, &backup).unwrap();

        for table in ["spaces", "pages", "sessions", "session_pages", "alerts", "settings"] {
            assert_eq!(rows(&to, table), rows(&from, table), "{table}");
        }
        assert_eq!(notes::list_spaces(&to).unwrap()[0].name, "Garden");
        // The search finds the note again, and links still hold.
        assert_eq!(notes::search(&to, "dusk", 5).unwrap().len(), 1);
        let fk: bool = to.pragma_query_value(None, "foreign_keys", |r| r.get(0)).unwrap();
        assert!(fk, "links are checked again once in");
        // Twice gives the same.
        import(&to, &backup).unwrap();
        assert_eq!(rows(&to, "pages"), rows(&from, "pages"));
    }

    #[test]
    fn an_older_backup_goes_in_what_it_has() {
        let from = filled();
        let mut backup = export(&from, "2026-12-12T10:00:00").unwrap();
        for row in backup.tables.get_mut("spaces").unwrap() {
            row.remove("icon");
        }
        backup.tables.insert("tasks".into(), vec![Row::from_iter([("title".to_string(), Value::from("old"))])]);
        backup.schema -= 3;

        let to = db();
        let text = serde_json::to_string(&backup).unwrap();
        import(&to, &parse(&to, &text).unwrap()).unwrap();
        assert_eq!(rows(&to, "spaces"), 1);
        let icon: Option<String> = to.query_row("SELECT icon FROM spaces", [], |r| r.get(0)).unwrap();
        assert_eq!(icon, None);
    }

    #[test]
    fn a_wrong_file_changes_nothing() {
        let c = filled();
        assert!(parse(&c, "{\"hello\": 1}").is_err());
        assert!(parse(&c, "not json").is_err());
        let mut newer = export(&c, "2026-12-12T10:00:00").unwrap();
        newer.schema += 1;
        assert!(parse(&c, &serde_json::to_string(&newer).unwrap()).is_err());

        // A link to a note the file does not have: refused, the data stays as it was.
        let mut broken = export(&c, "2026-12-12T10:00:00").unwrap();
        broken.tables.insert("pages".into(), vec![]);
        assert!(import(&c, &broken).is_err());
        assert_eq!(rows(&c, "pages"), 1);
        assert_eq!(rows(&c, "session_pages"), 1);
    }
}
