//! Everything the user has in vity as one zip file, and back: the data as one JSON
//! file, `vity.json`, and the notes' images in `images/`. A `.json` alone (as vity
//! wrote before images) goes back in too.
//!
//! A backup lists each table's rows as `{column: value}`. Writing one reads every
//! table as it is. Reading one replaces every table, in one transaction: either all
//! of the file is in, or nothing changed. A backup from an older vity goes in too:
//! columns it lacks take their default, and tables or columns since dropped are
//! left out. One from a newer vity is refused.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use rusqlite::types::{Value as Sql, ValueRef};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::notes::Result;

const FORMAT: &str = "vity-backup";
/// The data's file in a backup zip; its images are next to it, in `images/`.
const DATA: &str = "vity.json";
// Refusals the user sees: each is a key of src/i18n, which the app puts in their language.
const NOT_BACKUP: &str = "error.backupNotBackup";
const NEWER: &str = "error.backupNewer";
const BROKEN: &str = "error.backupBroken";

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

fn not_backup<E>(_: E) -> String {
    NOT_BACKUP.into()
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

/// Writes a backup to `dir` as `<name>-YYYY-MM-DD-HH-MM-SS.zip`: the data as `vity.json`,
/// and every image of `images` as `images/<name>`, stored as they are. Never over another
/// file: a second one in the same second gets `-2`, `-3`… The copy kept before an import
/// must survive the next import.
pub fn save(conn: &Connection, dir: &Path, name: &str, now: &str, images: &Path) -> Result<PathBuf> {
    let data = serde_json::to_vec_pretty(&export(conn, now)?).map_err(|e| e.to_string())?;
    let stem = format!("{name}-{}", now.replace([':', 'T'], "-"));
    let part = dir.join(format!("{stem}.zip.part"));
    if let Err(e) = write_zip(&part, &data, images) {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    let path = (1..)
        .map(|n| dir.join(if n == 1 { format!("{stem}.zip") } else { format!("{stem}-{n}.zip") }))
        .find(|p| !p.exists())
        .expect("a free name");
    std::fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(path)
}

fn write_zip(path: &Path, data: &[u8], images: &Path) -> Result<()> {
    use std::io::Write;
    use zip::{CompressionMethod, write::SimpleFileOptions};
    let io = |e: std::io::Error| e.to_string();
    let mut zip = zip::ZipWriter::new(std::fs::File::create(path).map_err(io)?);
    zip.start_file(DATA, SimpleFileOptions::default().compression_method(CompressionMethod::Deflated)).map_err(|e| e.to_string())?;
    zip.write_all(data).map_err(io)?;
    // Already compressed: stored as they are.
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    for name in crate::images::names(images)? {
        zip.start_file(format!("{}{name}", crate::images::PREFIX), stored).map_err(|e| e.to_string())?;
        std::io::copy(&mut std::fs::File::open(images.join(&name)).map_err(io)?, &mut zip).map_err(io)?;
    }
    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}

/// Replaces all the data with a backup file's (a zip, or a `.json` alone), once `keep` saved
/// the data as it is; then the images folder holds what the new notes link to, from the zip
/// or already there. A file refused changes nothing.
pub fn import_file<T>(conn: &Connection, bytes: &[u8], images: &Path, keep: impl FnOnce() -> Result<T>) -> Result<T> {
    let mut zip = match bytes.starts_with(b"PK\x03\x04") {
        true => Some(zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(not_backup)?),
        false => None,
    };
    let text = match &mut zip {
        Some(zip) => {
            let mut text = String::new();
            std::io::Read::read_to_string(&mut zip.by_name(DATA).map_err(not_backup)?, &mut text).map_err(not_backup)?;
            text
        }
        None => String::from_utf8(bytes.to_vec()).map_err(not_backup)?,
    };
    let backup = parse(conn, text.trim_start_matches('\u{feff}'))?;
    let kept = keep()?;
    import(conn, &backup)?;
    // Only now, so a file refused leaves the images as they were.
    if let Some(zip) = &mut zip {
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
            let named = entry.name().ok().and_then(|n| n.strip_prefix(crate::images::PREFIX).map(crate::images::is_name));
            if named != Some(true) {
                continue;
            }
            let mut image = Vec::new();
            std::io::Read::read_to_end(&mut entry, &mut image).map_err(|e| e.to_string())?;
            crate::images::save(images, &image)?;
        }
    }
    // None spared: every note is in.
    crate::images::prune(conn, images, std::time::SystemTime::now() + std::time::Duration::from_secs(60))?;
    Ok(kept)
}

/// Reads a backup file's text, refusing anything this vity cannot take in.
pub fn parse(conn: &Connection, text: &str) -> Result<Backup> {
    let backup: Backup = serde_json::from_str(text).map_err(|_| NOT_BACKUP.to_string())?;
    if backup.format != FORMAT {
        return Err(NOT_BACKUP.into());
    }
    if backup.schema > schema(conn)? {
        return Err(NEWER.into());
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
        return Err(BROKEN.into());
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

    /// An empty folder of its own for each test.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vity-backup-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut all: Vec<String> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        all.sort();
        all
    }

    /// A zip's entries: name, stored as is or not, bytes.
    fn entries(path: &Path) -> Vec<(String, bool, Vec<u8>)> {
        use std::io::Read;
        let mut zip = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
        let mut all: Vec<_> = (0..zip.len())
            .map(|i| {
                let mut f = zip.by_index(i).unwrap();
                let mut bytes = Vec::new();
                f.read_to_end(&mut bytes).unwrap();
                (f.name().unwrap().into_owned(), f.compression() == zip::CompressionMethod::Stored, bytes)
            })
            .collect();
        all.sort();
        all
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n a tomato";
    const WEBP: &[u8] = b"RIFF\0\0\0\0WEBPVP8 a bed of leeks";

    #[test]
    fn a_saved_copy_is_never_overwritten() {
        let dir = folder("save");
        let images = folder("save-images");
        let c = filled();
        let first = save(&c, &dir, "vity-before-import", "2026-12-12T10:00:00", &images).unwrap();
        c.execute("DELETE FROM pages", []).unwrap();
        let second = save(&c, &dir, "vity-before-import", "2026-12-12T10:00:00", &images).unwrap();
        assert_ne!(first, second);
        assert!(first.ends_with("vity-before-import-2026-12-12-10-00-00.zip"), "{first:?}");
        let kept = String::from_utf8(entries(&first).remove(0).2).unwrap();
        assert!(kept.contains("\"pages\": [\n      {"), "the first copy still holds the notes");
        assert_eq!(names(&dir).len(), 2, "no .part left");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_backup_is_a_zip_of_the_data_and_the_images_stored_as_they_are() {
        let (dir, images) = (folder("zip"), folder("zip-images"));
        let c = filled();
        let tomato = crate::images::save(&images, PNG).unwrap();
        let leeks = crate::images::save(&images, WEBP).unwrap();
        std::fs::write(images.join("desktop.ini"), "not an image").unwrap();
        c.execute("UPDATE pages SET content = ?1", [format!("![]({tomato})")]).unwrap();

        let path = save(&c, &dir, "vity", "2026-12-12T10:00:00", &images).unwrap();
        let all = entries(&path);
        let listed: Vec<&str> = all.iter().map(|(n, ..)| n.as_str()).collect();
        let mut want = vec![tomato.as_str(), leeks.as_str(), "vity.json"];
        want.sort();
        assert_eq!(listed, want, "the data and the images, not the folder's other files");
        for (name, stored, bytes) in &all {
            match name.as_str() {
                "vity.json" => assert!(parse(&c, std::str::from_utf8(bytes).unwrap()).is_ok()),
                _ => {
                    assert!(*stored, "{name} stored, not compressed again");
                    assert_eq!(bytes, &std::fs::read(images.join(&name[7..])).unwrap());
                }
            }
        }
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_dir_all(&images).unwrap();
    }

    #[test]
    fn a_zip_goes_back_in_with_its_images_and_only_those_its_notes_link_to_stay() {
        let (dir, from_images, to_images) = (folder("in"), folder("in-from"), folder("in-to"));
        let from = filled();
        let tomato = crate::images::save(&from_images, PNG).unwrap();
        from.execute("UPDATE pages SET content = ?1", [format!("Water at dusk ![]({tomato})")]).unwrap();
        let zip = std::fs::read(save(&from, &dir, "vity", "2026-12-12T10:00:00", &from_images).unwrap()).unwrap();

        let to = db();
        let old = crate::images::save(&to_images, WEBP).unwrap();
        let mut kept = false;
        import_file(&to, &zip, &to_images, || Ok(kept = true)).unwrap();
        assert!(kept, "the data as it was is saved first");
        assert_eq!(notes::search(&to, "dusk", 5).unwrap().len(), 1);
        assert_eq!(names(&to_images), vec![tomato[7..].to_string()], "{old} went with the notes linking to it");
        assert_eq!(std::fs::read(to_images.join(&tomato[7..])).unwrap(), PNG);
        for d in [dir, from_images, to_images] {
            std::fs::remove_dir_all(d).unwrap();
        }
    }

    #[test]
    fn a_json_backup_alone_goes_in_even_with_its_images_missing() {
        let images = folder("json-images");
        let from = filled();
        let gone = format!("images/{}.png", "0".repeat(64));
        from.execute("UPDATE pages SET content = ?1", [format!("![]({gone})")]).unwrap();
        let text = serde_json::to_string(&export(&from, "2026-12-12T10:00:00").unwrap()).unwrap();

        let to = db();
        // As vity wrote them before images, and as an editor may save one (with a BOM).
        for bytes in [text.clone().into_bytes(), format!("\u{feff}{text}").into_bytes()] {
            import_file(&to, &bytes, &images, || Ok(())).unwrap();
            assert_eq!(notes::get_page(&to, 1).unwrap().content, format!("![]({gone})"));
        }
        assert!(names(&images).is_empty());
        std::fs::remove_dir_all(&images).unwrap();
    }

    #[test]
    fn a_file_refused_changes_neither_the_data_nor_the_images() {
        let (dir, images) = (folder("refused"), folder("refused-images"));
        let c = filled();
        let old = crate::images::save(&images, WEBP).unwrap();
        // A zip of a backup whose links are broken: refused once read, so nothing changed.
        let mut broken = export(&c, "2026-12-12T10:00:00").unwrap();
        broken.tables.insert("pages".into(), vec![]);
        let mut zip = zip::ZipWriter::new(std::fs::File::create(dir.join("broken.zip")).unwrap());
        zip.start_file("vity.json", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut zip, serde_json::to_string(&broken).unwrap().as_bytes()).unwrap();
        zip.finish().unwrap();
        let mut kept = 0;
        for bytes in [std::fs::read(dir.join("broken.zip")).unwrap(), b"PK\x03\x04 not a zip".to_vec(), b"\x89PNG not a backup".to_vec()] {
            assert!(import_file(&c, &bytes, &images, || Ok(kept += 1)).is_err());
        }
        // A zip without the data in it.
        let mut zip = zip::ZipWriter::new(std::fs::File::create(dir.join("photos.zip")).unwrap());
        zip.start_file("images/a.png", zip::write::SimpleFileOptions::default()).unwrap();
        zip.finish().unwrap();
        let err = import_file(&c, &std::fs::read(dir.join("photos.zip")).unwrap(), &images, || Ok(kept += 1)).unwrap_err();
        assert_eq!(err, NOT_BACKUP);
        assert_eq!(rows(&c, "pages"), 1);
        assert_eq!(names(&images), vec![old[7..].to_string()]);
        assert_eq!(kept, 1, "only the file read whole (the broken links) got as far as saving a copy");
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_dir_all(&images).unwrap();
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
        assert_eq!(parse(&c, &serde_json::to_string(&newer).unwrap()).unwrap_err(), NEWER);

        // A link to a note the file does not have: refused, the data stays as it was.
        let mut broken = export(&c, "2026-12-12T10:00:00").unwrap();
        broken.tables.insert("pages".into(), vec![]);
        assert_eq!(import(&c, &broken).unwrap_err(), BROKEN);
        assert_eq!(rows(&c, "pages"), 1);
        assert_eq!(rows(&c, "session_pages"), 1);
    }
}
