//! A note's images: files in vity's images folder, each named after its content.
//! A note links to one as `images/<sha256>.<ext>`; the page loads it through the
//! `vity-image` scheme. One no note links to any more goes when a note is deleted
//! for good.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use rusqlite::Connection;

use crate::notes::Result;

/// How a note links to an image of the folder.
pub const PREFIX: &str = "images/";
/// A file this young is spared by the clean-up: just pasted, its note may not be saved yet.
pub const SPARE: Duration = Duration::from_secs(3600);

/// Dev and installed builds keep apart, as their databases do: each cleans up after its own notes.
const DIR: &str = if cfg!(debug_assertions) { "images-dev" } else { "images" };
const EXTS: [&str; 4] = ["webp", "png", "jpg", "gif"];

/// The images folder in vity's data folder (see `db::data_dir`), created on demand.
pub fn dir() -> Result<PathBuf> {
    let dir = crate::db::data_dir()?.join(DIR);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Creating {}: {e}", dir.display()))?;
    Ok(dir)
}

/// The extension of an image vity keeps, from its first bytes.
fn kind(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [0xff, 0xd8, 0xff, ..] => Some("jpg"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        _ => None,
    }
}

/// The image name `rest` starts with: 64 lowercase hex digits, a dot, a known extension.
fn name_at(rest: &str) -> Option<&str> {
    let hex = rest.get(..64)?;
    if !hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) || rest.get(64..65) != Some(".") {
        return None;
    }
    EXTS.iter().find(|ext| rest[65..].starts_with(*ext)).map(|ext| &rest[..65 + ext.len()])
}

/// Writes an image into `dir` under its content's name, once; returns how a note links to it.
pub fn save(dir: &Path, bytes: &[u8]) -> Result<String> {
    use sha2::{Digest, Sha256};
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let ext = kind(bytes).ok_or("This file is not an image vity can keep (PNG, JPEG, WebP or GIF).")?;
    let name = format!("{:x}.{ext}", Sha256::digest(bytes));
    let path = dir.join(&name);
    if path.exists() {
        // Pasted again: made young, so a clean-up before its note is saved spares it.
        let _ = std::fs::File::options().write(true).open(&path).and_then(|f| f.set_modified(SystemTime::now()));
    } else {
        let part = dir.join(format!("{name}.{}-{}.part", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        std::fs::write(&part, bytes).map_err(|e| e.to_string())?;
        // The same image saved twice at once: the other one is already in place.
        if let Err(e) = std::fs::rename(&part, &path) {
            let _ = std::fs::remove_file(&part);
            if !path.exists() {
                return Err(e.to_string());
            }
        }
    }
    Ok(format!("{PREFIX}{name}"))
}

/// The file a `vity-image` request asks for (`/<name>`): an image of the folder, nothing else.
pub fn file_for(dir: &Path, uri_path: &str) -> Option<PathBuf> {
    let name = uri_path.strip_prefix('/')?;
    is_name(name).then(|| dir.join(name))
}

pub fn mime(name: &str) -> &'static str {
    match name.rsplit('.').next() {
        Some("png") => "image/png",
        Some("jpg") => "image/jpeg",
        Some("gif") => "image/gif",
        _ => "image/webp",
    }
}

/// The names of the images a Markdown text links to, in order.
pub fn refs(md: &str) -> Vec<&str> {
    md.match_indices(PREFIX).filter_map(|(i, _)| name_at(&md[i + PREFIX.len()..])).collect()
}

/// The scheme the page loads images through: `http://vity-image.localhost/<name>` on Windows.
pub const SCHEME: &str = "vity-image";

/// Answers a `vity-image` request: the image, kept by the page for good (its name is its
/// content), or 404.
pub fn serve(uri_path: &str) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{Response, header};
    match dir().ok().and_then(|d| file_for(&d, uri_path)).and_then(|p| std::fs::read(p).ok()) {
        Some(bytes) => Response::builder()
            .header(header::CONTENT_TYPE, mime(uri_path))
            .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
            .body(bytes),
        None => Response::builder().status(404).body(Vec::new()),
    }
    .expect("a valid response")
}

/// Stores the image sent as the request's raw body; returns how a note links to it.
#[tauri::command]
pub async fn image_save(request: tauri::ipc::Request<'_>) -> Result<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("image_save takes the image's bytes as the request body".into());
    };
    save(&dir()?, bytes)
}

/// After notes were deleted for good: their images no other note links to go too.
pub fn clean(conn: &Connection) {
    if let Err(e) = dir().and_then(|d| prune(conn, &d, SystemTime::now() - SPARE)) {
        eprintln!("[vity] images: {e}");
    }
}

/// The images any note links to, those in the trash included.
fn linked(conn: &Connection) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare("SELECT content FROM pages WHERE instr(content, ?1) > 0").map_err(|e| e.to_string())?;
    let contents = stmt
        .query_map([PREFIX], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    Ok(contents.iter().flat_map(|c| refs(c)).map(String::from).collect())
}

/// Whether `name` is the name of an image file vity made.
pub fn is_name(name: &str) -> bool {
    name_at(name) == Some(name)
}

/// The images of `dir`, by name, in order; any other file is left out.
pub fn names(dir: &Path) -> Result<Vec<String>> {
    let mut all: Vec<String> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| is_name(n))
        .collect();
    all.sort();
    Ok(all)
}

/// Deletes the images of `dir` no note links to, but those changed after `spare_after`.
/// Returns how many went.
pub fn prune(conn: &Connection, dir: &Path, spare_after: SystemTime) -> Result<usize> {
    let linked = linked(conn)?;
    let mut gone = 0;
    for name in names(dir)?.into_iter().filter(|n| !linked.contains(n)) {
        let path = dir.join(name);
        let old = std::fs::metadata(&path).and_then(|m| m.modified()).is_ok_and(|t| t < spare_after);
        if old && std::fs::remove_file(path).is_ok() {
            gone += 1;
        }
    }
    Ok(gone)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::notes;

    /// An empty folder of its own for each test.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vity-images-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n then the rest of a picture";
    const JPEG: &[u8] = b"\xff\xd8\xff\xe0 a photo";
    const WEBP: &[u8] = b"RIFF\0\0\0\0WEBPVP8 a picture";

    #[test]
    fn an_image_is_stored_once_under_the_name_of_its_content() {
        let dir = folder("save");
        let link = save(&dir, PNG).unwrap();
        use sha2::Digest;
        assert_eq!(link, format!("images/{:x}.png", sha2::Sha256::digest(PNG)));
        assert_eq!(std::fs::read(dir.join(&link[7..])).unwrap(), PNG);
        // The same image again: the same file, written once.
        assert_eq!(save(&dir, PNG).unwrap(), link);
        assert!(save(&dir, JPEG).unwrap().ends_with(".jpg"));
        assert!(save(&dir, WEBP).unwrap().ends_with(".webp"));
        assert_eq!(files(&dir).len(), 3, "no .part left: {:?}", files(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_images_are_stored() {
        let dir = folder("refuse");
        assert!(save(&dir, b"<svg onload='x'/>").is_err());
        assert!(save(&dir, b"MZ\x90\0 a program").is_err());
        assert!(files(&dir).is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_scheme_serves_the_folder_s_images_and_nothing_else() {
        let dir = Path::new("C:/data/images");
        let name = format!("{}.webp", "a1".repeat(32));
        assert_eq!(file_for(dir, &format!("/{name}")), Some(dir.join(&name)));
        for path in [
            "/../vity.db",
            "/..%2Fvity.db",
            "/vity.db",
            &format!("/{}.webp", "A1".repeat(32)),
            &format!("/{}.exe", "a1".repeat(32)),
            &format!("/sub/{name}"),
            &format!("/{name}/.."),
            "/",
        ] {
            assert_eq!(file_for(dir, path), None, "{path}");
        }
        assert_eq!(mime(&name), "image/webp");
        assert_eq!(mime("x.jpg"), "image/jpeg");
    }

    #[test]
    fn a_note_s_images_are_found_in_its_markdown() {
        let (a, b) = ("a".repeat(64), "b".repeat(64));
        let md = format!("![cat](images/{a}.webp) and ![](images/{b}.png \"t\")\n\nimages/nothing.png, images/{a}.exe, ![x](https://e.x/images/{b}.gif)");
        assert_eq!(refs(&md), vec![format!("{a}.webp"), format!("{b}.png"), format!("{b}.gif")]);
    }

    #[test]
    fn an_image_given_a_width_is_found_all_the_same() {
        let (a, b) = ("a".repeat(64), "b".repeat(64));
        // Its width follows its text, as Obsidian writes it; in a table cell, the bar is escaped.
        let md = format!("![plan|320](images/{a}.webp)\n\n| Photo |\n| --- |\n| ![|80](images/{b}.png) ![x\\|80](images/{a}.gif) |");
        assert_eq!(refs(&md), vec![format!("{a}.webp"), format!("{b}.png"), format!("{a}.gif")]);
    }

    #[test]
    fn an_image_goes_once_no_note_links_to_it_and_not_while_a_trashed_one_does() {
        let dir = folder("prune");
        let c = Connection::open_in_memory().unwrap();
        crate::db::migrate(&c).unwrap();
        let kept = save(&dir, PNG).unwrap();
        let trashed = save(&dir, JPEG).unwrap();
        let orphan = save(&dir, WEBP).unwrap();
        std::fs::write(dir.join("notes.txt"), "not an image of vity").unwrap();
        notes::create_page(&c, None, "Live", &format!("![]({kept})"), "user").unwrap();
        let gone = notes::create_page(&c, None, "Old", &format!("see ![]({trashed})"), "user").unwrap();
        notes::trash_page(&c, gone.id).unwrap();

        // Just written: spared, its note may still be on its way.
        assert_eq!(prune(&c, &dir, SystemTime::now() - SPARE).unwrap(), 0);
        let later = SystemTime::now() + Duration::from_secs(1);
        assert_eq!(prune(&c, &dir, later).unwrap(), 1);
        assert!(!dir.join(&orphan[7..]).exists());
        assert!(dir.join(&kept[7..]).exists() && dir.join(&trashed[7..]).exists());

        notes::purge(&c, Some(gone.id)).unwrap();
        assert_eq!(prune(&c, &dir, later).unwrap(), 1);
        assert_eq!(files(&dir), vec![kept[7..].to_string(), "notes.txt".to_string()]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
