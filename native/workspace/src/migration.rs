//! Copy a quiescent workspace on a storage worker. Only the verified copy is published.
#[path = "recovery/paths.rs"]
pub(crate) mod paths;
use crate::{
    catalog::{Catalog, GROUPS, PRESETS},
    files::{self, invalid},
    layout::Layout,
    lock,
};
use serde_json::Value;
use std::{
    fs,
    io::{self, Error, ErrorKind, Read},
    path::{Path, PathBuf},
};

/// Never follow a reference outside the original managed tree. Preserve such
/// authoring paths for relinking; only managed paths become portable.
fn relocate(value: &mut Value, original: &Path, source: &Path, stage: &Path) -> io::Result<()> {
    let Some(raw) = value.as_str() else {
        return Ok(());
    };
    let path = Path::new(raw);
    let relative = path
        .strip_prefix(original)
        .or_else(|_| path.strip_prefix(source))
        .unwrap_or(path);
    if path.is_absolute() && relative == path {
        if path.starts_with(stage.with_file_name("ty-plus")) {
            return Err(invalid("external reference to the migration destination"));
        }
        return Ok(());
    }
    match files::managed(stage, relative) {
        Ok(asset) => {
            files::file(stage, asset)?;
            if path.is_absolute() {
                *value = asset
                    .to_str()
                    .ok_or_else(|| invalid("asset encoding"))?
                    .replace(std::path::MAIN_SEPARATOR, "/")
                    .into();
            }
        }
        Err(e) if e.kind() == ErrorKind::PermissionDenied => (),
        Err(e) => return Err(e),
    }
    Ok(())
}

fn write_changed(stage: &Path, file: &str, before: &Value, doc: &Value) -> io::Result<()> {
    if doc != before {
        let mut output = fs::File::create(stage.join(file))?;
        serde_json::to_writer(&mut output, doc)?;
        output.sync_all()?;
        if files::document(stage, file)? != *doc {
            return Err(invalid(file));
        }
    }
    Ok(())
}

fn rewrite_icon(row: &mut Value, original: &Path, source: &Path, stage: &Path) -> io::Result<()> {
    let Some(icon) = row.get_mut("icon") else {
        return Ok(());
    };
    if icon.is_string() {
        return relocate(icon, original, source, stage);
    }
    if icon["type"] == "image" {
        for pointer in [
            "/param/src",
            "/param/url",
            "/param/href",
            "/param/value",
            "/value",
            "/data",
            "/imagePath",
            "/src",
            "/url",
            "/href",
        ] {
            if let Some(value) = icon.pointer_mut(pointer) {
                relocate(value, original, source, stage)?;
            }
        }
    }
    Ok(())
}

pub(crate) fn rewrite_assets(
    original: &Path,
    source: &Path,
    stage: &Path,
    archive: bool,
) -> io::Result<()> {
    for (file, field) in [(PRESETS, "presets"), (GROUPS, "groups")] {
        let mut doc = files::document(stage, file)?;
        let before = doc.clone();
        for row in doc
            .get_mut(field)
            .and_then(Value::as_array_mut)
            .ok_or_else(|| invalid(file))?
        {
            for pointer in ["/filePath", "/descriptionImage"] {
                if let Some(value) = row.pointer_mut(pointer) {
                    if let Some(path) = value.as_str().filter(|_| archive && pointer == "/filePath")
                    {
                        let path = Path::new(path);
                        let asset = path
                            .strip_prefix(original)
                            .or_else(|_| path.strip_prefix(source))
                            .unwrap_or(path);
                        if asset.starts_with("assets/workspace/footage") {
                            *value = asset
                                .to_string_lossy()
                                .replace(std::path::MAIN_SEPARATOR, "/")
                                .into();
                            continue;
                        }
                    }
                    relocate(value, original, source, stage)?;
                }
            }
            rewrite_icon(row, original, source, stage)?;
            if let Some(rules) = row.get_mut("iconRules").and_then(Value::as_array_mut) {
                for rule in rules {
                    rewrite_icon(rule, original, source, stage)?;
                }
            }
        }
        write_changed(stage, file, &before, &doc)?;
    }
    for panel in 1..=5 {
        let file = format!("workspaces/background/background-{panel}.json");
        let mut doc = match files::document(stage, &file) {
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            other => other?,
        };
        let before = doc.clone();
        if doc["type"] == "image" {
            for key in ["path", "value"] {
                if let Some(path) = doc.get_mut(key) {
                    relocate(path, original, source, stage)?;
                }
            }
        }
        if let Some(layers) = doc.get_mut("layers").and_then(Value::as_array_mut) {
            for layer in layers {
                if let Some(path) = layer.get_mut("imagePath") {
                    relocate(path, original, source, stage)?;
                }
            }
        }
        write_changed(stage, &file, &before, &doc)?;
    }
    Ok(())
}

pub fn validate(root: &Path) -> io::Result<()> {
    let catalog = Catalog::read(root, true)?;
    let settings = match files::document(root, "settings/app.json") {
        Err(e) if e.kind() == ErrorKind::NotFound => Value::Null,
        Ok(doc) if !doc.is_object() => return Err(invalid("settings/app.json")),
        other => other?,
    };
    for panel in 1..=5 {
        if let Some(layout) = Layout::read(root, panel)? {
            catalog.placements(&layout)?;
        } else {
            let state = &settings["workspace"]["workspacePanels"][format!("panel{panel}")];
            for key in ["presetIds", "panelPresetIds"] {
                if state
                    .get(key)
                    .is_some_and(|ids| ids.as_array().is_none_or(|items| !items.is_empty()))
                {
                    return Err(invalid("missing panel layout with saved presets"));
                }
            }
        }
    }
    Ok(())
}

fn transient(relative: &Path) -> bool {
    let name = relative.file_name().unwrap().to_string_lossy();
    [
        "locks",
        "tool-handoff",
        "cache/layout-undo",
        "control",
        ".ty-plus-test-copy",
        "ty-plus-init.json",
    ]
    .iter()
    .any(|entry| relative.starts_with(entry))
        || name.contains(".json.tmp-")
        || name.starts_with(".migration-")
}

fn copy_tree(source: &Path, stage: &Path) -> io::Result<()> {
    let mut pending = vec![PathBuf::new()];
    while let Some(relative) = pending.pop() {
        if relative.components().count() > 64 {
            return Err(invalid("directory depth"));
        }
        for entry in fs::read_dir(source.join(&relative))? {
            let key = relative.join(entry?.file_name());
            if transient(&key) {
                continue;
            }
            let from = source.join(&key);
            let to = stage.join(&key);
            if files::metadata(&from)?.is_dir() {
                fs::create_dir(&to)?;
                pending.push(key);
            } else {
                let mut output = fs::File::create_new(&to)?;
                io::copy(&mut fs::File::open(&from)?, &mut output)?;
                output.sync_all()?;
                let mut original = fs::File::open(&from)?;
                let mut copied = fs::File::open(&to)?;
                let mut a = [0; 16384];
                let mut b = [0; 16384];
                loop {
                    let n = original.read(&mut a)?;
                    if n == 0 {
                        break;
                    }
                    copied.read_exact(&mut b[..n])?;
                    if a[..n] != b[..n] {
                        return Err(invalid("copy contents"));
                    }
                }
                if copied.read(&mut b)? != 0 {
                    return Err(invalid("copy length"));
                }
            }
        }
    }
    Ok(())
}

/// Create a separate empty catalog with the same on-disk shape as an imported copy.
pub fn create(native_session: &Path) -> io::Result<PathBuf> {
    let parent = files::root(native_session)?;
    let dest = parent.join("ty-plus");
    let stage = tempfile::Builder::new()
        .prefix(".migration-")
        .tempdir_in(parent)?;
    for key in ["presets", "groups", "widgets"] {
        let directory = stage.path().join(key);
        fs::create_dir(&directory)?;
        let mut output = fs::File::create_new(directory.join(format!("{key}.json")))?;
        serde_json::to_writer(&mut output, &serde_json::json!({"version": 1, (key): []}))?;
        output.sync_all()?;
    }
    for folder in [
        "workspaces",
        "settings",
        "downloads",
        "assets/workspace",
        "presets/assets",
    ] {
        fs::create_dir_all(stage.path().join(folder))?;
    }
    validate(stage.path())?;
    files::publish(stage.path(), &dest)?;
    Ok(dest)
}

/// Publish a new root by sibling rename. An existing root is never overwritten.
/// The caller supplies an isolated, private native session with writers stopped.
pub fn migrate(original: &Path, native_session: &Path) -> io::Result<PathBuf> {
    let source = files::root(original)?;
    let parent = files::root(native_session)?;
    if parent.starts_with(&source) || source.starts_with(&parent) {
        return Err(invalid("nested source and destination"));
    }
    let dest = parent.join("ty-plus");
    if dest.try_exists()? {
        return Err(Error::new(
            ErrorKind::AlreadyExists,
            "Native workspace already exists",
        ));
    }
    let stage = tempfile::Builder::new()
        .prefix(".migration-")
        .tempdir_in(parent)?;
    lock::snapshot(&source, || copy_tree(&source, stage.path()))?;
    rewrite_assets(original, &source, stage.path(), false)?;
    paths::relocate(stage.path(), Some(&source), &dest)?;
    validate(stage.path())?;
    files::publish(stage.path(), &dest)?;
    Ok(dest)
}
