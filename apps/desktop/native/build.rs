use std::fs;
use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(
        std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR must be set by Cargo"),
    );
    let frontend_dist = manifest_dir.join("../ui/dist");
    if !frontend_dist.exists() {
        fs::create_dir_all(&frontend_dist)
            .expect("failed to create placeholder ../ui/dist directory");
        fs::write(
            frontend_dist.join("index.html"),
            "<!doctype html><html><head><meta charset=\"utf-8\"><title>Custos</title></head><body></body></html>\n",
        )
        .expect("failed to write placeholder ../ui/dist/index.html");
    }

    tauri_build::build()
}
