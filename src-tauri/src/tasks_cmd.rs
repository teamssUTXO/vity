//! Tauri commands for day tasks and the carry-over setting.

use tauri::State;

use crate::Db;
use crate::db;
use crate::notes::Result;
use crate::notes_cmd::with;
use crate::tasks::{self, CARRY_OVER_KEY, Task, TaskPatch};

#[tauri::command]
pub fn tasks_range(db: State<Db>, from: String, to: String) -> Result<Vec<Task>> {
    with(&db, |c| tasks::list_range(c, &from, &to))
}

#[tauri::command]
pub fn task_create(db: State<Db>, title: String, date: String) -> Result<Task> {
    with(&db, |c| tasks::create_task(c, &title, &date, None, "user"))
}

/// Returns the id of the task's page, creating it if needed.
#[tauri::command]
pub fn task_open(db: State<Db>, id: i64) -> Result<i64> {
    with(&db, |c| tasks::ensure_page(c, id))
}

#[tauri::command]
pub fn task_for_page(db: State<Db>, page_id: i64) -> Result<Option<Task>> {
    with(&db, |c| tasks::task_for_page(c, page_id))
}

#[tauri::command]
pub fn task_update(db: State<Db>, id: i64, patch: TaskPatch) -> Result<Task> {
    with(&db, |c| tasks::update_task(c, id, &patch))
}

#[tauri::command]
pub fn task_delete(db: State<Db>, id: i64) -> Result<()> {
    with(&db, |c| tasks::delete_task(c, id))
}

#[tauri::command]
pub fn tasks_reorder(db: State<Db>, date: String, ids: Vec<i64>) -> Result<()> {
    with(&db, |c| tasks::reorder(c, &date, &ids))
}

/// `today` is the user's local day, sent by the frontend.
#[tauri::command]
pub fn tasks_carry_over(db: State<Db>, today: String) -> Result<usize> {
    with(&db, |c| tasks::carry_over(c, &today))
}

#[tauri::command]
pub fn carry_over_get(db: State<Db>) -> Result<bool> {
    with(&db, |c| Ok(db::setting_enabled(c, CARRY_OVER_KEY)))
}

#[tauri::command]
pub fn carry_over_set(db: State<Db>, enabled: bool) -> Result<bool> {
    with(&db, |c| db::set_setting(c, CARRY_OVER_KEY, if enabled { "1" } else { "0" }).map(|_| enabled))
}
