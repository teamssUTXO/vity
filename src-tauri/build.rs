fn main() {
    // tauri-build puts icon.ico in the exe but does not watch it: a new icon would be left out.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
