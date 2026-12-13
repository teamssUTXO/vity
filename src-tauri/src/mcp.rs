//! `vity --mcp`: an MCP server on stdio, so an AI client (Claude Desktop, Claude
//! Code…) reads and writes the same notes, sessions and reminders as the app.
//!
//! The transport is newline-delimited JSON-RPC 2.0 on stdin / stdout; stdout carries
//! nothing else (logs go to stderr). Every tool goes through the functions the app's
//! own commands use, on its own connection to the same SQLite file (WAL), so the
//! rules hold whoever writes. The running app notices the writes (see
//! `alert_window`) and refreshes. What the AI creates is marked with `source = "mcp"`.

use std::io::{BufRead, Write};
use std::path::Path;

use chrono::Duration;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{Map, Value, json};
use tauri::State;

use crate::alerts::{self, AlertInput, local_now};
use crate::notes::{self, PagePatch, Result, Scope};
use crate::sessions::{self, Session, SessionInput};
use crate::{Db, db, series};

/// The argument that starts vity as an MCP server.
pub const ARG: &str = "--mcp";
/// Marks what the AI made.
const SOURCE: &str = "mcp";
/// Who connected last and when, for the app's MCP page.
const CLIENT_KEY: &str = "mcp_client";
/// Newest first; the first one is answered when the client asks for none we know.
const PROTOCOLS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
/// Longest span `list_sessions` returns at once.
const MAX_DAYS: i64 = 92;

/// What the client is told about vity, on connecting: the skill, in short.
const INSTRUCTIONS: &str = "\
vity is the user's local notes and day planner.
- Notes are Markdown pages, in a space (a project) or in the inbox. A note may have a status (idea, active, paused, done) and tags.
- Sessions are blocks of time on a day, at set times or at no set time (to fit in that day). A session can carry notes: the work to move forward. vity rings at a session's start when alert_start is on.
- Reminders are a nudge at a given time; important ones take the whole screen.
How to help:
- Capturing an idea: create_note with status \"idea\". Put it in the space it belongs to (list_spaces) when that is clear, else leave it in the inbox. Keep the user's words.
- Before working with dates or times, call get_today: times are local, HH:MM; days are YYYY-MM-DD.
- Planning work on a note: plan_session with its note_ids; check the day first (list_sessions) to avoid overlaps.
- Search before creating, so a note is not made twice.
- Deleting is for when the user asks; trash_note can be undone from the app's trash.";

/// Reads requests from stdin until it closes, answering each on stdout.
pub fn serve() -> Result<()> {
    let conn = db::open()?;
    let images = crate::images::dir()?;
    let stdin = std::io::stdin();
    let mut out = std::io::stdout().lock();
    for line in stdin.lock().lines() {
        let line = line.map_err(|e| format!("Reading stdin: {e}"))?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(&conn, &images, &msg),
            Err(e) => Some(error(Value::Null, -32700, &format!("Parse error: {e}"))),
        };
        if let Some(reply) = reply {
            writeln!(out, "{reply}").and_then(|_| out.flush()).map_err(|e| format!("Writing stdout: {e}"))?;
        }
    }
    Ok(())
}

/// One message in, its answer out; notifications get none.
fn handle(conn: &Connection, images: &Path, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(Value::as_str);
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let (Some(id), Some(method)) = (id, method) else {
        // A notification ("notifications/initialized"…), or a reply to us: nothing to say.
        return None;
    };
    let result = match method {
        "initialize" => Ok(initialize(conn, &params)),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools() })),
        "tools/call" => Ok(call_tool(conn, images, &params)),
        _ => Err((-32601, format!("Method not found: {method}"))),
    };
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => error(id, code, &message),
    })
}

fn error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn initialize(conn: &Connection, params: &Value) -> Value {
    let asked = params.get("protocolVersion").and_then(Value::as_str);
    let version = asked.filter(|v| PROTOCOLS.contains(v)).unwrap_or(PROTOCOLS[0]);
    let client = params.pointer("/clientInfo/name").and_then(Value::as_str).unwrap_or("An MCP client");
    let seen = json!({ "name": client, "at": local_now() }).to_string();
    if let Err(e) = db::set_setting(conn, CLIENT_KEY, &seen) {
        eprintln!("[vity mcp] {e}");
    }
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": { "name": "vity", "title": "vity", "version": env!("CARGO_PKG_VERSION") },
        "instructions": INSTRUCTIONS,
    })
}

/// A tool's failure is its result, flagged, so the model reads why and can retry.
fn call_tool(conn: &Connection, images: &Path, params: &Value) -> Value {
    let name = params.get("name").and_then(Value::as_str).unwrap_or_default();
    let empty = Map::new();
    let args = Args(params.get("arguments").and_then(Value::as_object).unwrap_or(&empty));
    match run(conn, images, name, &args) {
        Ok(out) => json!({ "content": [{ "type": "text", "text": out.to_string() }] }),
        Err(e) => json!({ "content": [{ "type": "text", "text": e }], "isError": true }),
    }
}

// ---------------------------------------------------------------- tools

/// A tool's description for `tools/list`.
fn tool(name: &str, title: &str, description: &str, properties: Value, required: &[&str], kind: Kind) -> Value {
    let (read_only, destructive) = match kind {
        Kind::Read => (true, false),
        Kind::Write => (false, false),
        Kind::Delete => (false, true),
    };
    json!({
        "name": name,
        "title": title,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required, "additionalProperties": false },
        "annotations": { "readOnlyHint": read_only, "destructiveHint": destructive, "openWorldHint": false },
    })
}

#[derive(Clone, Copy)]
enum Kind {
    Read,
    Write,
    Delete,
}

fn tools() -> Vec<Value> {
    let id = |what: &str| json!({ "type": "integer", "description": what });
    let day = |what: &str| json!({ "type": "string", "description": format!("{what}, YYYY-MM-DD"), "pattern": r"^\d{4}-\d{2}-\d{2}$" });
    let time = |what: &str| json!({ "type": ["string", "null"], "description": format!("{what}, HH:MM (local)"), "pattern": r"^\d{2}:\d{2}$" });
    let status = json!({ "type": ["string", "null"], "enum": ["idea", "active", "paused", "done", null], "description": "null clears it" });
    let tags = json!({ "type": "array", "items": { "type": "string" } });
    let note_ids = json!({ "type": "array", "items": { "type": "integer" }, "description": "Notes this session moves forward" });
    let colors: Vec<Value> = sessions::COLORS.iter().map(|c| json!(c)).chain([Value::Null]).collect();
    let color = json!({ "type": ["string", "null"], "enum": colors, "description": "Defaults to its note's space colour" });
    vec![
        tool("get_today", "Today", "The local date and time, the session in progress, and today's sessions. Call it before reasoning about dates.", json!({}), &[], Kind::Read),
        tool("list_spaces", "List spaces", "The user's spaces (projects), with what each is for and how many notes it holds.", json!({}), &[], Kind::Read),
        tool("search_notes", "Search notes", "Full-text search over notes' titles, text and tags. An empty query gives the latest notes.",
            json!({ "query": { "type": "string" }, "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 20 } }), &["query"], Kind::Read),
        tool("list_notes", "List notes", "Notes of one space, of the inbox, pinned to the sidebar, or all of them; latest edited first (pinned: in their order).",
            json!({ "space_id": id("A space's id; leave out to use `in`"), "in": { "type": "string", "enum": ["inbox", "pinned", "all"], "default": "inbox" } }), &[], Kind::Read),
        tool("read_note", "Read a note", "A note's Markdown text, status, tags, space, the sessions planned for it, and the images it shows, each with the path of its file to open.", json!({ "id": id("The note's id") }), &["id"], Kind::Read),
        tool("create_note", "Create a note", "Creates a note (Markdown). An idea gets status \"idea\". Without space_id it lands in the inbox.",
            json!({ "title": { "type": "string" }, "content": { "type": "string", "description": "Markdown" }, "space_id": id("Its space; leave out for the inbox"), "status": status, "tags": tags }),
            &["title"], Kind::Write),
        tool("update_note", "Update a note", "Changes a note: only the fields given. `append` adds Markdown at its end; `space_id` moves it (null: to the inbox). Its text is never replaced here: see rewrite_note.",
            json!({ "id": id("The note's id"), "title": { "type": "string" },
                    "append": { "type": "string", "description": "Markdown added at the end" }, "status": status, "tags": tags,
                    "space_id": { "type": ["integer", "null"], "description": "Moves it; null for the inbox" } }),
            &["id"], Kind::Write),
        tool("rewrite_note", "Rewrite a note", "Replaces a note's whole text with new Markdown. The old text is not kept: to add to a note, use update_note's `append`.",
            json!({ "id": id("The note's id"), "content": { "type": "string", "description": "The new text, Markdown" } }),
            &["id", "content"], Kind::Delete),
        tool("trash_note", "Move a note to the trash", "Moves a note to the trash; the user can restore it from there.", json!({ "id": id("The note's id") }), &["id"], Kind::Delete),
        tool("create_space", "Create a space", "Creates a space (a project) for notes.",
            json!({ "name": { "type": "string" }, "description": { "type": "string", "description": "What it is for" } }), &["name"], Kind::Write),
        tool("list_sessions", "List sessions", "Sessions from one day to another (both included, at most 92 days), by day and time.",
            json!({ "from": day("First day"), "to": day("Last day") }), &["from", "to"], Kind::Read),
        tool("plan_session", "Plan a session", "Plans a session on a day: at set times (start and end) or at no set time (to fit in that day). Without a title it takes its first note's.",
            json!({ "title": { "type": "string" }, "day": day("Its day"), "start": time("Start"), "end": time("End, after the start, the same day"),
                    "note_ids": note_ids, "alert_start": { "type": "boolean", "description": "Ring when it starts; defaults to true at set times" },
                    "alert_end": { "type": "boolean", "default": false }, "color": color }),
            &["day"], Kind::Write),
        tool("update_session", "Update a session", "Changes a session: only the fields given (start and end null: no set time). One that has started keeps its day and start.",
            json!({ "id": id("The session's id"), "title": { "type": "string" }, "day": day("Its day"), "start": time("Start"), "end": time("End"),
                    "note_ids": note_ids, "alert_start": { "type": "boolean" }, "alert_end": { "type": "boolean" }, "color": color }),
            &["id"], Kind::Write),
        tool("delete_session", "Delete a session", "Deletes one session (of a repeating one, only this day's).", json!({ "id": id("The session's id") }), &["id"], Kind::Delete),
        tool("list_reminders", "List reminders", "Reminders still to come, soonest first.", json!({}), &[], Kind::Read),
        tool("create_reminder", "Create a reminder", "A reminder at a local time. An important one takes the whole screen; others show as a card.",
            json!({ "message": { "type": "string" }, "at": { "type": "string", "description": "YYYY-MM-DDTHH:MM (local)" },
                    "important": { "type": "boolean", "default": false }, "repeat": { "type": ["string", "null"], "enum": ["daily", "weekdays", "weekly", null] },
                    "note_id": id("A note it is about") }),
            &["message", "at"], Kind::Write),
        tool("delete_reminder", "Delete a reminder", "Deletes a reminder.", json!({ "id": id("The reminder's id") }), &["id"], Kind::Delete),
    ]
}

fn run(conn: &Connection, images: &Path, name: &str, a: &Args) -> Result<Value> {
    let now = local_now();
    let today = &now[..10];
    match name {
        "get_today" => {
            let n = sessions::parse_now(&now)?;
            series::fill_for(conn, today, &now)?;
            Ok(json!({
                "now": &now[..16],
                "weekday": n.format("%A").to_string(),
                "in_progress": sessions::active(conn)?.as_ref().map(session),
                "sessions": sessions::list_range(conn, today, today)?.iter().map(session).collect::<Vec<_>>(),
            }))
        }
        "list_spaces" => to_value(notes::list_spaces(conn)?),
        "search_notes" => to_value(notes::search(conn, a.str("query")?, a.int("limit")?.unwrap_or(20).clamp(1, 50))?),
        "list_notes" => {
            let scope = match (a.int("space_id")?, a.opt_str("in")?) {
                (Some(id), _) => Scope::Space(id),
                (None, None | Some("inbox")) => Scope::Inbox,
                (None, Some("pinned")) => Scope::Pinned,
                (None, Some("all")) => Scope::All,
                (None, Some(other)) => return Err(format!("Unknown list '{other}', expected inbox, pinned or all")),
            };
            to_value(notes::list_pages(conn, scope)?)
        }
        "read_note" => {
            let id = a.id("id")?;
            let page = notes::get_page(conn, id)?;
            let planned = sessions::list_for_page(conn, id)?;
            let shows: Vec<Value> = crate::images::refs(&page.content)
                .into_iter()
                .map(|name| {
                    let link = format!("{}{name}", crate::images::PREFIX);
                    match images.join(name) {
                        file if file.exists() => json!({ "link": link, "path": db::shown(&file) }),
                        _ => json!({ "link": link, "missing": true }),
                    }
                })
                .collect();
            let mut out = to_value(page)?;
            out["sessions"] = planned.iter().map(session).collect();
            out["images"] = shows.into();
            Ok(out)
        }
        "create_note" => {
            // Every argument checked first: a refused one leaves no note behind.
            let (title, content, space) = (a.str("title")?, a.opt_str("content")?.unwrap_or(""), a.int("space_id")?);
            let patch = PagePatch {
                status: a.opt_str("status")?.map(check_status).transpose()?.map(Into::into),
                tags: a.strings("tags")?,
                ..Default::default()
            };
            let page = notes::create_page(conn, space, title, content, SOURCE)?;
            to_value(notes::update_page(conn, page.id, &patch)?)
        }
        "update_note" => {
            let old = notes::get_page(conn, a.id("id")?)?;
            if a.has("content") {
                return Err("update_note never replaces the text: use rewrite_note for that, or `append`".into());
            }
            let content = match a.opt_str("append")? {
                Some(more) if old.content.trim().is_empty() => Some(more.to_string()),
                Some(more) => Some(format!("{}\n\n{more}", old.content.trim_end())),
                None => None,
            };
            // null clears the status, as "" does in the app.
            let status = match a.has("status") {
                true => Some(a.opt_str("status")?.map_or(Ok(""), check_status)?.to_string()),
                false => None,
            };
            let patch = PagePatch { title: a.opt_str("title")?.map(Into::into), content, status, tags: a.strings("tags")?, base: None };
            // Moved once the rest is known to hold, so a refused change moves nothing.
            if a.has("space_id") {
                notes::move_page(conn, old.id, a.int("space_id")?)?;
            }
            to_value(notes::update_page(conn, old.id, &patch)?)
        }
        "rewrite_note" => {
            let id = a.id("id")?;
            notes::get_page(conn, id)?;
            let content = a.opt_str("content")?.ok_or("`content` is required")?.to_string();
            to_value(notes::update_page(conn, id, &PagePatch { content: Some(content), ..Default::default() })?)
        }
        "trash_note" => {
            let id = a.id("id")?;
            notes::get_page(conn, id)?;
            notes::trash_page(conn, id)?;
            Ok(json!({ "trashed": id }))
        }
        "create_space" => {
            let space = notes::create_space(conn, a.str("name")?)?;
            if let Some(d) = a.opt_str("description")? {
                notes::set_space_description(conn, space.id, d)?;
            }
            let all = notes::list_spaces(conn)?;
            to_value(all.into_iter().find(|s| s.id == space.id))
        }
        "list_sessions" => {
            let (from, to) = (sessions::parse_day(a.str("from")?)?, sessions::parse_day(a.str("to")?)?);
            if to < from || to - from > Duration::days(MAX_DAYS) {
                return Err(format!("`to` must be on or after `from`, at most {MAX_DAYS} days later"));
            }
            let (from, to) = (from.to_string(), to.to_string());
            series::fill_for(conn, &to, &now)?;
            Ok(sessions::list_range(conn, &from, &to)?.iter().map(session).collect())
        }
        "plan_session" => {
            let start = a.opt_str("start")?.map(String::from);
            let input = SessionInput {
                title: a.opt_str("title")?.unwrap_or("").into(),
                day: a.str("day")?.into(),
                alert_start: a.bool("alert_start")?.unwrap_or(start.is_some()),
                alert_end: a.bool("alert_end")?.unwrap_or(false),
                start,
                end: a.opt_str("end")?.map(Into::into),
                color: a.opt_str("color")?.map(Into::into),
                page_ids: a.ids("note_ids")?.unwrap_or_default(),
            };
            Ok(session(&sessions::create(conn, &input, SOURCE)?))
        }
        "update_session" => {
            let s = sessions::get(conn, a.id("id")?)?;
            let pick = |key: &str, old: &Option<String>| -> Result<Option<String>> {
                Ok(if a.has(key) { a.opt_str(key)?.map(Into::into) } else { old.clone() })
            };
            let input = SessionInput {
                title: a.opt_str("title")?.map_or_else(|| s.title.clone(), Into::into),
                day: a.opt_str("day")?.map_or_else(|| s.day.clone(), Into::into),
                start: pick("start", &s.start)?,
                end: pick("end", &s.end)?,
                color: pick("color", &s.color)?,
                page_ids: a.ids("note_ids")?.unwrap_or_else(|| s.pages.iter().map(|p| p.id).collect()),
                alert_start: a.bool("alert_start")?.unwrap_or(s.alert_start),
                alert_end: a.bool("alert_end")?.unwrap_or(s.alert_end),
            };
            Ok(session(&sessions::update(conn, s.id, &input)?))
        }
        "delete_session" => {
            let id = a.id("id")?;
            sessions::get(conn, id)?;
            // Of a repeating one, only this day's.
            series::delete(conn, id, false)?;
            Ok(json!({ "deleted": id }))
        }
        "list_reminders" => to_value(alerts::list_upcoming(conn, 100, 0)?),
        "create_reminder" => {
            let input = AlertInput {
                message: a.str("message")?.into(),
                fire_at: a.str("at")?.into(),
                recurrence: a.opt_str("repeat")?.map(Into::into),
                page_id: a.int("note_id")?,
                important: a.bool("important")?.unwrap_or(false),
            };
            to_value(alerts::create(conn, &input, SOURCE)?)
        }
        "delete_reminder" => {
            let id = a.id("id")?;
            alerts::get(conn, id)?;
            alerts::delete(conn, id)?;
            Ok(json!({ "deleted": id }))
        }
        _ => Err(format!("Unknown tool '{name}'")),
    }
}

fn check_status(s: &str) -> Result<&str> {
    if notes::STATUSES.contains(&s) { Ok(s) } else { Err(format!("Unknown status '{s}', expected one of {:?}", notes::STATUSES)) }
}

fn to_value<T: Serialize>(v: T) -> Result<Value> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

/// A session as the AI needs it: the bookkeeping of runs and calls left out.
fn session(s: &Session) -> Value {
    json!({
        "id": s.id,
        "title": s.title,
        "day": s.day,
        "start": s.start,
        "end": s.end,
        "state": s.state,
        "notes": s.pages.iter().map(|p| json!({ "id": p.id, "title": p.title })).collect::<Vec<_>>(),
        "space_id": s.space_id,
        "color": s.color,
        "alert_start": s.alert_start,
        "alert_end": s.alert_end,
        "worked_minutes": s.worked_secs / 60,
        "repeats": s.series_id.is_some(),
    })
}

/// A tool's arguments, read with the type each one must have.
struct Args<'a>(&'a Map<String, Value>);

impl Args<'_> {
    fn has(&self, key: &str) -> bool {
        self.0.contains_key(key)
    }

    /// Absent or null: None.
    fn get(&self, key: &str) -> Option<&Value> {
        self.0.get(key).filter(|v| !v.is_null())
    }

    fn wrong(key: &str, kind: &str) -> String {
        format!("`{key}` must be {kind}")
    }

    fn opt_str(&self, key: &str) -> Result<Option<&str>> {
        self.get(key).map(|v| v.as_str().ok_or_else(|| Self::wrong(key, "a string"))).transpose()
    }

    fn str(&self, key: &str) -> Result<&str> {
        self.opt_str(key)?.ok_or_else(|| format!("`{key}` is required"))
    }

    fn int(&self, key: &str) -> Result<Option<i64>> {
        self.get(key).map(|v| v.as_i64().ok_or_else(|| Self::wrong(key, "an integer"))).transpose()
    }

    fn id(&self, key: &str) -> Result<i64> {
        self.int(key)?.ok_or_else(|| format!("`{key}` is required"))
    }

    fn bool(&self, key: &str) -> Result<Option<bool>> {
        self.get(key).map(|v| v.as_bool().ok_or_else(|| Self::wrong(key, "true or false"))).transpose()
    }

    fn list<T>(&self, key: &str, kind: &str, item: impl Fn(&Value) -> Option<T>) -> Result<Option<Vec<T>>> {
        let Some(v) = self.get(key) else { return Ok(None) };
        let items = v.as_array().ok_or_else(|| Self::wrong(key, kind))?;
        items.iter().map(|x| item(x).ok_or_else(|| Self::wrong(key, kind))).collect::<Result<_>>().map(Some)
    }

    fn strings(&self, key: &str) -> Result<Option<Vec<String>>> {
        self.list(key, "a list of strings", |x| x.as_str().map(Into::into))
    }

    fn ids(&self, key: &str) -> Result<Option<Vec<i64>>> {
        self.list(key, "a list of ids", Value::as_i64)
    }
}

// ---------------------------------------------------------------- the app's MCP page

/// How to start the server, who used it last, and what the AI made lately.
#[derive(Serialize)]
pub struct Status {
    /// This very executable: the one AI clients must start, with `args`.
    command: String,
    args: [&'static str; 1],
    client: Option<Value>,
    activity: Vec<Made>,
}

/// Something the AI created, still there, with what the page needs to say where and when.
#[derive(Serialize)]
struct Made {
    kind: &'static str,
    id: i64,
    title: String,
    /// A note's space (none: the inbox).
    space_id: Option<i64>,
    /// A session's day, a reminder's date.
    day: Option<String>,
    /// A session's times, a reminder's time (`start` only); none: at no set time.
    start: Option<String>,
    end: Option<String>,
    created_at: String,
}

/// The latest ones: enough for a few days of work, kept light.
const ACTIVITY: i64 = 50;

fn activity(conn: &Connection) -> Result<Vec<Made>> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT 'note', id, title, space_id, NULL, NULL, NULL, created_at FROM pages
              WHERE source = '{SOURCE}' AND deleted_at IS NULL
             UNION ALL
             SELECT 'session', id, title, NULL, day, start_time, end_time, created_at FROM sessions
              WHERE source = '{SOURCE}'
             UNION ALL
             SELECT 'reminder', id, message, NULL, substr(fire_at, 1, 10), substr(fire_at, 12, 5), NULL, created_at FROM alerts
              WHERE source = '{SOURCE}' AND state IN ('pending', 'fired')
             ORDER BY 8 DESC LIMIT {ACTIVITY}"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Made {
                kind: match r.get::<_, String>(0)?.as_str() {
                    "note" => "note",
                    "session" => "session",
                    _ => "reminder",
                },
                id: r.get(1)?,
                title: r.get(2)?,
                space_id: r.get(3)?,
                day: r.get(4)?,
                start: r.get(5)?,
                end: r.get(6)?,
                created_at: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<_>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn mcp_status(db: State<Db>) -> Result<Status> {
    let command = std::env::current_exe().map_err(|e| e.to_string())?.display().to_string();
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    let client = db::get_setting(&conn, CLIENT_KEY)?.and_then(|v| serde_json::from_str(&v).ok());
    Ok(Status { command, args: [ARG], client, activity: activity(&conn)? })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        db::migrate(&conn).unwrap();
        conn
    }

    /// The images folder the tests' notes use, of its own.
    fn images_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("vity-mcp-images-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn ask(c: &Connection, id: i64, method: &str, params: Value) -> Value {
        handle(c, &images_dir(), &json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).unwrap()
    }

    /// A tool's answer: its JSON, or its error text.
    fn call(c: &Connection, name: &str, args: Value) -> std::result::Result<Value, String> {
        let r = ask(c, 9, "tools/call", json!({ "name": name, "arguments": args }))["result"].clone();
        let text = r["content"][0]["text"].as_str().unwrap().to_string();
        if r["isError"] == true { Err(text) } else { Ok(serde_json::from_str(&text).unwrap()) }
    }

    #[test]
    fn it_speaks_mcp() {
        let c = db();
        let init = ask(&c, 1, "initialize", json!({ "protocolVersion": "2025-03-26", "clientInfo": { "name": "Claude Code" } }));
        assert_eq!(init["result"]["protocolVersion"], "2025-03-26", "the client's version when known");
        assert!(init["result"]["instructions"].as_str().unwrap().contains("create_note"));
        let newer = ask(&c, 2, "initialize", json!({ "protocolVersion": "2099-01-01" }));
        assert_eq!(newer["result"]["protocolVersion"], PROTOCOLS[0]);
        assert!(db::get_setting(&c, CLIENT_KEY).unwrap().unwrap().contains("An MCP client"), "the last one to connect");

        assert!(handle(&c, &images_dir(), &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).is_none());
        assert_eq!(ask(&c, 3, "ping", Value::Null)["result"], json!({}));
        assert_eq!(ask(&c, 4, "nope", Value::Null)["error"]["code"], -32601);

        let tools = ask(&c, 5, "tools/list", Value::Null)["result"]["tools"].as_array().unwrap().clone();
        assert!(tools.len() >= 15);
        for t in &tools {
            let name = t["name"].as_str().unwrap();
            assert_eq!(t["inputSchema"]["type"], "object", "{name}");
            // Every tool listed is one `run` knows.
            let unknown = format!("Unknown tool '{name}'");
            assert_ne!(call(&c, name, json!({})).err().as_deref(), Some(unknown.as_str()));
        }
        assert_eq!(call(&c, "nope", json!({})).unwrap_err(), "Unknown tool 'nope'");
    }

    #[test]
    fn an_idea_is_captured_found_and_planned() {
        let c = db();
        let space = call(&c, "create_space", json!({ "name": "Garden", "description": "The vegetable patch" })).unwrap();
        assert_eq!(space["description"], "The vegetable patch");
        let note = call(&c, "create_note", json!({ "title": "Raised beds", "content": "Cedar, 1.2 m", "space_id": space["id"], "status": "idea", "tags": ["diy"] })).unwrap();
        assert_eq!((note["status"].as_str(), note["source"].as_str()), (Some("idea"), Some("mcp")));
        let id = note["id"].as_i64().unwrap();

        assert_eq!(call(&c, "search_notes", json!({ "query": "cedar" })).unwrap()[0]["id"], id);
        let note = call(&c, "update_note", json!({ "id": id, "append": "- buy screws", "status": null, "space_id": null })).unwrap();
        assert_eq!(note["content"], "Cedar, 1.2 m\n\n- buy screws");
        assert_eq!((note["status"].clone(), note["space_id"].clone()), (Value::Null, Value::Null), "status cleared, moved to the inbox");
        assert_eq!(call(&c, "list_notes", json!({})).unwrap()[0]["id"], id);

        let s = call(&c, "plan_session", json!({ "day": "2026-12-05", "start": "09:00", "end": "10:30", "note_ids": [id] })).unwrap();
        assert_eq!((s["title"].as_str(), s["alert_start"].as_bool()), (Some("Raised beds"), Some(true)), "named after its note, rings at set times");
        let s = call(&c, "update_session", json!({ "id": s["id"], "start": null, "end": null })).unwrap();
        assert_eq!((s["start"].clone(), s["notes"][0]["id"].as_i64()), (Value::Null, Some(id)), "no set time, its note kept");
        assert_eq!(call(&c, "read_note", json!({ "id": id })).unwrap()["sessions"][0]["id"], s["id"]);
        assert_eq!(call(&c, "list_sessions", json!({ "from": "2026-12-05", "to": "2026-12-05" })).unwrap().as_array().unwrap().len(), 1);

        let r = call(&c, "create_reminder", json!({ "message": "Water", "at": "2099-01-01T18:00", "note_id": id })).unwrap();
        assert_eq!(call(&c, "list_reminders", json!({})).unwrap()[0]["id"], r["id"]);
        let made = activity(&c).unwrap();
        let of = |kind: &str| made.iter().find(|m| m.kind == kind).unwrap();
        assert_eq!(made.len(), 3, "its note, session and reminder");
        assert_eq!((of("reminder").day.as_deref(), of("reminder").start.as_deref()), (Some("2099-01-01"), Some("18:00")));
        assert_eq!((of("session").day.as_deref(), of("session").start.as_deref()), (Some("2026-12-05"), None), "no set time any more");
        assert_eq!(of("note").space_id, None, "moved to the inbox");

        call(&c, "delete_reminder", json!({ "id": r["id"] })).unwrap();
        call(&c, "delete_session", json!({ "id": s["id"] })).unwrap();
        call(&c, "trash_note", json!({ "id": id })).unwrap();
        assert!(call(&c, "read_note", json!({ "id": id })).is_err());
        assert!(activity(&c).unwrap().is_empty(), "what is gone leaves the activity");
    }

    #[test]
    fn bad_arguments_say_what_is_wrong() {
        let c = db();
        assert_eq!(call(&c, "read_note", json!({})).unwrap_err(), "`id` is required");
        assert_eq!(call(&c, "read_note", json!({ "id": "7" })).unwrap_err(), "`id` must be an integer");
        assert_eq!(call(&c, "create_note", json!({ "title": "x", "tags": [1] })).unwrap_err(), "`tags` must be a list of strings");
        assert!(call(&c, "create_note", json!({ "title": "x", "status": "someday" })).unwrap_err().contains("Unknown status"));
        assert!(call(&c, "search_notes", json!({ "query": "x" })).unwrap().as_array().unwrap().is_empty(), "a refused note is not made");
        assert!(call(&c, "plan_session", json!({ "day": "2026-12-05", "start": "10:00" })).unwrap_err().contains("both a start and an end"));
        assert!(call(&c, "list_sessions", json!({ "from": "2026-01-01", "to": "2026-12-31" })).unwrap_err().contains("at most"));
        let id = call(&c, "create_note", json!({ "title": "Kept", "content": "old text" })).unwrap()["id"].clone();
        assert!(call(&c, "update_note", json!({ "id": id, "content": "a" })).unwrap_err().contains("rewrite_note"));
        assert_eq!(call(&c, "read_note", json!({ "id": id })).unwrap()["content"], "old text", "nothing replaced");
    }

    #[test]
    fn only_rewriting_a_note_says_it_destroys() {
        let c = db();
        let tools = ask(&c, 1, "tools/list", json!({}))["result"]["tools"].clone();
        let destructive = |name: &str| {
            tools.as_array().unwrap().iter().find(|t| t["name"] == name).unwrap()["annotations"]["destructiveHint"].clone()
        };
        assert_eq!((destructive("update_note"), destructive("rewrite_note")), (json!(false), json!(true)));
        let id = call(&c, "create_note", json!({ "title": "List", "content": "- eggs" })).unwrap()["id"].clone();
        assert_eq!(call(&c, "rewrite_note", json!({ "id": id, "content": "- milk" })).unwrap()["content"], "- milk");
    }

    #[test]
    fn a_note_s_images_are_listed_with_the_file_a_client_opens() {
        let c = db();
        let png = b"\x89PNG\r\n\x1a\n raised beds";
        let link = crate::images::save(&images_dir(), png).unwrap();
        let gone = format!("images/{}.png", "0".repeat(64));
        let content = format!("![plan]({link})\n\nThen ![]({gone})");
        let id = call(&c, "create_note", json!({ "title": "Beds", "content": content })).unwrap()["id"].clone();
        let note = call(&c, "read_note", json!({ "id": id })).unwrap();
        let listed = note["images"].as_array().unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0]["link"], link);
        assert_eq!(std::fs::read(listed[0]["path"].as_str().unwrap()).unwrap(), png);
        assert_eq!(listed[1], json!({ "link": gone, "missing": true }));
        assert_eq!(note["content"], content, "the text as written");
    }

    #[test]
    fn an_image_given_a_width_is_listed_all_the_same() {
        let c = db();
        let png = b"\x89PNG\r\n\x1a\n resized";
        let link = crate::images::save(&images_dir(), png).unwrap();
        let content = format!("![plan|320]({link})");
        let id = call(&c, "create_note", json!({ "title": "Sized", "content": content })).unwrap()["id"].clone();
        let note = call(&c, "read_note", json!({ "id": id })).unwrap();
        assert_eq!(note["images"][0]["link"], link);
        assert_eq!(std::fs::read(note["images"][0]["path"].as_str().unwrap()).unwrap(), png);
        assert_eq!(note["content"], content);
    }

    #[test]
    fn tables_written_over_mcp_stay_as_they_are() {
        let c = db();
        let table = "| Bed | Crop   |\n| --- | ------ |\n| A   | Leeks  |\n| B   | Onions |";
        let id = call(&c, "create_note", json!({ "title": "Plan", "content": table })).unwrap()["id"].clone();
        assert_eq!(call(&c, "read_note", json!({ "id": id })).unwrap()["content"], table);
        let more = "| Month | Task |\n| ----- | ---- |\n| May   | Sow  |";
        assert_eq!(call(&c, "update_note", json!({ "id": id, "append": more })).unwrap()["content"], format!("{table}\n\n{more}"));
        assert_eq!(call(&c, "rewrite_note", json!({ "id": id, "content": more })).unwrap()["content"], more);
    }
}
