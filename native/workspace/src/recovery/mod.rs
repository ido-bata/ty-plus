//! A local recovery copy, not a shareable library pack. Authorizations,
//! runtime state and the workspace locator are never imported.
mod inventory;
use crate::{
    board,
    files::{self, invalid},
    library, lock, migration,
    preferences::Snapshot,
    subscription::Subscription,
};
use inventory::{check, scan, Index};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
};

type Validate = fn(&str, &[u8]) -> io::Result<()>;
const INDEX: &str = "manifest.json";

fn prepare(source: &Path, destination: &Path) -> io::Result<(PathBuf, PathBuf)> {
    let source = files::root(source)?;
    let parent = files::root(destination)?;
    if parent.starts_with(&source)
        || source.starts_with(&parent)
        || fs::read_dir(&parent)?.next().is_some()
    {
        return Err(invalid("choose a separate empty backup destination"));
    }
    Ok((source, parent))
}

fn validate(stage: &Path, index: &Index, operation: Validate) -> io::Result<()> {
    migration::validate(stage)?;
    let preferences = Snapshot::read(stage)?;
    if preferences.current().is_none()
        || (index.contains_key("settings/app.previous.json") && preferences.previous().is_none())
    {
        return Err(invalid("repair settings before transferring"));
    }
    Subscription::read(stage)?;
    for panel in 1..=5 {
        board::Board::read(stage, panel)?;
        if index.contains_key(&format!(".ty-plus-layout-{panel}.json")) {
            board::load_snapshot(stage, panel)?;
        }
    }
    for name in index.keys().filter(|key| {
        key.ends_with(".json")
            && !["assets/", "downloads/", "presets/assets/"]
                .iter()
                .any(|base| key.starts_with(base))
    }) {
        let data = fs::read(stage.join(name))?;
        if name.starts_with("workspaces/workspace-") && data.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        let value: Value = serde_json::from_slice(&data).map_err(|_| invalid(name))?;
        if name.starts_with("workspaces/background/") && !value.is_object() {
            return Err(invalid(name));
        }
    }
    for item in library::entries(stage)? {
        if let Some(text) = item.definition {
            operation(&item.kind, text.as_bytes())?;
        }
        if let (Some(path), Some(digest)) = (item.path, item.digest) {
            let key = path.replace(std::path::MAIN_SEPARATOR, "/");
            if !key.starts_with("assets/workspace/footage/")
                && files::managed(stage, Path::new(&path)).is_ok()
                && index.get(&key) != Some(&digest)
            {
                return Err(invalid("registered asset changed; relink it first"));
            }
        }
    }
    for kind in ["motion", "easing"] {
        let name = format!(".ty-plus-{kind}.json");
        if index.contains_key(&name) {
            operation(kind, &fs::read(stage.join(name))?)?;
        }
    }
    Ok(())
}

fn manifest(index: &Index) -> Value {
    json!({"format":"ty-plus-backup","version":1,"files":index})
}

fn read_manifest(root: &Path) -> io::Result<Value> {
    let mut data = Vec::new();
    File::open(files::file(root, Path::new(INDEX))?)?
        .take((16 << 20) + 1)
        .read_to_end(&mut data)?;
    if data.len() > 16 << 20 {
        return Err(invalid("backup manifest size"));
    }
    let doc: Value = serde_json::from_slice(&data).map_err(|_| invalid("backup manifest"))?;
    if doc["format"] != "ty-plus-backup" || doc["version"] != 1 || !doc["files"].is_object() {
        return Err(invalid("unsupported backup format"));
    }
    Ok(doc)
}

fn copy(source: &Path, stage: &Path, active: &dyn Fn() -> bool) -> io::Result<Index> {
    let copied = scan(source, Some(stage), active)?;
    if copied != scan(stage, None, active)? || copied != scan(source, None, active)? {
        return Err(invalid("backup changed during transfer"));
    }
    Ok(copied)
}

pub fn export(
    original: &Path,
    destination: &Path,
    active: impl Fn() -> bool,
    operation: Validate,
) -> io::Result<PathBuf> {
    let (root, parent) = prepare(original, destination)?;
    let target = parent.join("ty-plus-backup");
    let stage = tempfile::tempdir_in(&parent)?;
    let data = stage.path().join("data");
    fs::create_dir(&data)?;
    lock::snapshot(&root, || {
        let original_files = copy(&root, &data, &active)?;
        migration::rewrite_assets(original, &root, &data, true)?;
        let index = scan(&data, None, &active)?;
        validate(&data, &index, operation)?;
        let doc = manifest(&index);
        let mut output = File::create_new(stage.path().join(INDEX))?;
        serde_json::to_writer(&mut output, &doc)?;
        output.sync_all()?;
        if read_manifest(stage.path())? != doc || original_files != scan(&root, None, &active)? {
            return Err(invalid("workspace changed; retry backup"));
        }
        Ok(())
    })?;
    check(&active)?;
    files::publish(stage.path(), &target)?;
    Ok(target)
}

pub fn restore(
    backup: &Path,
    destination: &Path,
    active: impl Fn() -> bool,
    operation: Validate,
) -> io::Result<PathBuf> {
    let (root, parent) = prepare(backup, destination)?;
    let target = parent.join("ty-plus");
    let expected = read_manifest(&root)?;
    let source = files::root(&root.join("data"))?;
    let stage = tempfile::tempdir_in(&parent)?;
    for folder in [
        "downloads",
        "assets/workspace",
        "presets/assets",
        "settings",
        "workspaces",
    ] {
        fs::create_dir_all(stage.path().join(folder))?;
    }
    let copied = copy(&source, stage.path(), &active)?;
    if expected != manifest(&copied) {
        return Err(invalid("backup contents changed; choose an intact backup"));
    }
    migration::rewrite_assets(&source, &source, stage.path(), true)?;
    validate(stage.path(), &copied, operation)?;
    if copied != scan(stage.path(), None, &active)? || read_manifest(&root)? != expected {
        return Err(invalid("backup changed; retry restore"));
    }
    migration::paths::relocate(stage.path(), None, &target)?;
    validate(stage.path(), &copied, operation)?;
    check(&active)?;
    files::publish(stage.path(), &target)?;
    Ok(target)
}
