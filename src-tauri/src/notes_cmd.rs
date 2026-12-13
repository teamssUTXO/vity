//! Tauri commands for spaces and pages: thin wrappers that lock the shared connection.

use tauri::State;

use crate::Db;
use crate::notes::{self, Page, PagePatch, PageSummary, Result, Scope, SearchHit, Space};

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
pub fn space_set_color(db: State<Db>, id: i64, color: String) -> Result<()> {
    with(&db, |c| notes::set_space_color(c, id, &color))
}

#[tauri::command]
pub fn space_set_icon(db: State<Db>, id: i64, icon: Option<String>) -> Result<()> {
    with(&db, |c| notes::set_space_icon(c, id, icon.as_deref()))
}

#[tauri::command]
pub fn space_set_description(db: State<Db>, id: i64, description: String) -> Result<()> {
    with(&db, |c| notes::set_space_description(c, id, &description))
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
pub fn page_get(db: State<Db>, id: i64) -> Result<Page> {
    with(&db, |c| notes::open_page(c, id))
}

#[tauri::command]
pub fn page_create(db: State<Db>, space_id: Option<i64>, title: Option<String>) -> Result<Page> {
    with(&db, |c| notes::create_page(c, space_id, title.as_deref().unwrap_or(""), "", "user"))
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
pub fn page_pin(db: State<Db>, id: i64, pinned: bool) -> Result<()> {
    with(&db, |c| notes::pin_page(c, id, pinned))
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
    with(&db, |c| {
        notes::purge(c, id)?;
        crate::images::clean(c);
        Ok(())
    })
}

#[tauri::command]
pub fn search(db: State<Db>, query: String, limit: Option<i64>) -> Result<Vec<SearchHit>> {
    with(&db, |c| notes::search(c, &query, limit.unwrap_or(20).clamp(1, 100)))
}

#[tauri::command]
pub fn trash_days_get(db: State<Db>) -> Result<i64> {
    with(&db, |c| Ok(notes::trash_days(c)))
}

#[tauri::command]
pub fn trash_days_set(db: State<Db>, days: i64) -> Result<i64> {
    with(&db, |c| notes::set_trash_days(c, days))
}
