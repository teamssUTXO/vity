//! Tauri commands for spaces and pages: thin wrappers that lock the shared connection.

use tauri::State;

use crate::Db;
use crate::db;
use crate::notes::{self, CARRY_OVER_KEY, Page, PagePatch, PageSummary, Result, Scope, SearchHit, Space};

fn with<T>(db: &State<Db>, f: impl FnOnce(&rusqlite::Connection) -> Result<T>) -> Result<T> {
    let conn = db.0.lock().map_err(|_| "Database lock poisoned".to_string())?;
    f(&conn)
}

#[tauri::command]
pub fn spaces_list(db: State<Db>) -> Result<Vec<Space>> {
    with(&db, notes::list_spaces)
}

#[tauri::command]
pub fn space_create(db: State<Db>, name: String) -> Result<Space> {
    with(&db, |c| notes::create_space(c, &name))
}

#[tauri::command]
pub fn space_rename(db: State<Db>, id: i64, name: String) -> Result<()> {
    with(&db, |c| notes::rename_space(c, id, &name))
}

#[tauri::command]
pub fn space_delete(db: State<Db>, id: i64) -> Result<()> {
    with(&db, |c| notes::delete_space(c, id))
}

#[tauri::command]
pub fn pages_list(db: State<Db>, scope: Scope) -> Result<Vec<PageSummary>> {
    with(&db, |c| notes::list_pages(c, scope))
}

#[tauri::command]
pub fn pages_due(db: State<Db>, from: String, to: String) -> Result<Vec<PageSummary>> {
    with(&db, |c| notes::list_due(c, &from, &to))
}

#[tauri::command]
pub fn page_get(db: State<Db>, id: i64) -> Result<Page> {
    with(&db, |c| notes::get_page(c, id))
}

#[tauri::command]
pub fn page_create(
    db: State<Db>,
    space_id: Option<i64>,
    title: Option<String>,
    date: Option<String>,
) -> Result<Page> {
    with(&db, |c| {
        notes::create_page_on(c, space_id, title.as_deref().unwrap_or(""), "", "user", date.as_deref())
    })
}

/// `today` is the user's local day, sent by the frontend.
#[tauri::command]
pub fn pages_carry_over(db: State<Db>, today: String) -> Result<usize> {
    with(&db, |c| notes::carry_over(c, &today))
}

#[tauri::command]
pub fn carry_over_get(db: State<Db>) -> Result<bool> {
    with(&db, |c| Ok(db::setting_enabled(c, CARRY_OVER_KEY)))
}

#[tauri::command]
pub fn carry_over_set(db: State<Db>, enabled: bool) -> Result<bool> {
    with(&db, |c| db::set_setting(c, CARRY_OVER_KEY, if enabled { "1" } else { "0" }).map(|_| enabled))
}

#[tauri::command]
pub fn page_update(db: State<Db>, id: i64, patch: PagePatch) -> Result<Page> {
    with(&db, |c| notes::update_page(c, id, &patch))
}

#[tauri::command]
pub fn page_move(db: State<Db>, id: i64, space_id: Option<i64>) -> Result<()> {
    with(&db, |c| notes::move_page(c, id, space_id))
}

#[tauri::command]
pub fn page_trash(db: State<Db>, id: i64) -> Result<()> {
    with(&db, |c| notes::trash_page(c, id))
}

#[tauri::command]
pub fn page_restore(db: State<Db>, id: i64) -> Result<()> {
    with(&db, |c| notes::restore_page(c, id))
}

#[tauri::command]
pub fn trash_list(db: State<Db>) -> Result<Vec<PageSummary>> {
    with(&db, notes::list_trash)
}

#[tauri::command]
pub fn trash_purge(db: State<Db>, id: Option<i64>) -> Result<()> {
    with(&db, |c| notes::purge(c, id))
}

#[tauri::command]
pub fn search(db: State<Db>, query: String, limit: Option<i64>) -> Result<Vec<SearchHit>> {
    with(&db, |c| notes::search(c, &query, limit.unwrap_or(20).clamp(1, 100)))
}
