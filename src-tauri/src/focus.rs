//! "In progress" items: what the user said they are starting from an alert. Each one
//! shows as a small always-on-top window until the user closes it or marks it done,
//! and comes back after a restart. Stored as JSON in the settings table.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db;
use crate::notes::Result;

const ITEMS_KEY: &str = "focus_items";
/// Setting: show the small window when starting from an alert (on unless turned off).
pub const POPUP_KEY: &str = "start_popup";
/// Setting: the screen corner (or top center) where the bars appear.
pub const POSITION_KEY: &str = "focus_position";
pub const POSITIONS: [&str; 5] = ["top-center", "top-left", "top-right", "bottom-left", "bottom-right"];

pub fn position(conn: &Connection) -> String {
    match db::get_setting(conn, POSITION_KEY) {
        Ok(Some(v)) if POSITIONS.contains(&v.as_str()) => v,
        _ => POSITIONS[0].to_string(),
    }
}

pub fn set_position(conn: &Connection, value: &str) -> Result<String> {
    if !POSITIONS.contains(&value) {
        return Err(format!("Unknown position {value}"));
    }
    db::set_setting(conn, POSITION_KEY, value)?;
    Ok(value.to_string())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FocusItem {
    /// The alert it was started from; also names its window ("focus-<id>").
    pub alert_id: i64,
    pub message: String,
    pub page_id: Option<i64>,
    pub page_title: Option<String>,
    /// Local time it was started, `YYYY-MM-DDTHH:MM:SS`.
    pub started_at: String,
}

pub fn popup_enabled(conn: &Connection) -> bool {
    !matches!(db::get_setting(conn, POPUP_KEY), Ok(Some(v)) if v == "0")
}

pub fn list(conn: &Connection) -> Result<Vec<FocusItem>> {
    Ok(db::get_setting(conn, ITEMS_KEY)?
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default())
}

fn save(conn: &Connection, items: &[FocusItem]) -> Result<()> {
    db::set_setting(conn, ITEMS_KEY, &serde_json::to_string(items).map_err(|e| e.to_string())?)
}

/// Adds the item, replacing one started from the same alert.
pub fn add(conn: &Connection, item: FocusItem) -> Result<()> {
    let mut items = list(conn)?;
    items.retain(|i| i.alert_id != item.alert_id);
    items.push(item);
    save(conn, &items)
}

pub fn get(conn: &Connection, alert_id: i64) -> Result<Option<FocusItem>> {
    Ok(list(conn)?.into_iter().find(|i| i.alert_id == alert_id))
}

/// Removes the item; returns it when it was there.
pub fn remove(conn: &Connection, alert_id: i64) -> Result<Option<FocusItem>> {
    let mut items = list(conn)?;
    let found = items.iter().position(|i| i.alert_id == alert_id).map(|i| items.remove(i));
    save(conn, &items)?;
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: i64) -> FocusItem {
        FocusItem {
            alert_id: id,
            message: format!("m{id}"),
            page_id: None,
            page_title: None,
            started_at: "2026-11-27T15:00:00".into(),
        }
    }

    #[test]
    fn items_are_kept_and_removed() {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        assert!(popup_enabled(&c), "on by default");
        add(&c, item(1)).unwrap();
        add(&c, item(2)).unwrap();
        add(&c, item(1)).unwrap();
        assert_eq!(list(&c).unwrap().iter().map(|i| i.alert_id).collect::<Vec<_>>(), vec![2, 1]);
        assert_eq!(remove(&c, 2).unwrap(), Some(item(2)));
        assert_eq!(remove(&c, 2).unwrap(), None);
        assert_eq!(get(&c, 1).unwrap(), Some(item(1)));
        db::set_setting(&c, POPUP_KEY, "0").unwrap();
        assert!(!popup_enabled(&c));
    }

    #[test]
    fn position_defaults_to_top_center() {
        let c = Connection::open_in_memory().unwrap();
        db::migrate(&c).unwrap();
        assert_eq!(position(&c), "top-center");
        assert_eq!(set_position(&c, "bottom-right").unwrap(), "bottom-right");
        assert_eq!(position(&c), "bottom-right");
        assert!(set_position(&c, "middle").is_err());
        assert_eq!(position(&c), "bottom-right");
    }
}
