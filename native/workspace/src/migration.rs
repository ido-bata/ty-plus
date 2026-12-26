//! Runs in the storage worker with the source and destination writers quiesced.
use serde_json::Value;
use std::{
    fs,
    io::{self, Error, ErrorKind},
    path::{Path, PathBuf},
};

fn invalid(path: &Path) -> Error {
    Error::new(
        ErrorKind::InvalidData,
        format!("Unsupported workspace entry: {}", path.display()),
    )
}

fn document(path: &Path) -> io::Result<Value> {
    serde_json::from_slice(&fs::read(path)?).map_err(|_| invalid(path))
}

fn validate(root: &Path) -> io::Result<()> {
    let mut targets = std::collections::HashSet::new();
    let mut members = vec![];
    for key in ["presets", "groups", "widgets"] {
        let path = root.join(format!("{key}/{key}.json"));
        let doc = document(&path)?;
        if doc["version"] != 1 {
            return Err(invalid(&path));
        }
        let mut ids = std::collections::HashSet::new();
        for item in doc[key].as_array().ok_or_else(|| invalid(&path))? {
            let id = item["id"].as_str().ok_or_else(|| invalid(&path))?;
            targets.insert(id.to_owned());
            if key == "groups" {
                for member in item["presetIds"].as_array().ok_or_else(|| invalid(&path))? {
                    members.push(member.as_str().ok_or_else(|| invalid(&path))?.to_owned());
                }
            }
            if id.is_empty() || !ids.insert(id) {
                return Err(invalid(&path));
            }
        }
    }
    if members.iter().any(|id| !targets.contains(id)) {
        return Err(invalid(&root.join("groups/groups.json")));
    }
    for panel in 1..=5 {
        let path = root.join(format!("workspaces/workspace-{panel}.json"));
        let doc = document(&path)?;
        if !crate::layout::valid_layout(&doc)
            || doc.get("version").is_some()
            || doc["gridCells"]
                .as_array()
                .unwrap()
                .iter()
                .any(|c| !targets.contains(c["id"].as_str().unwrap()))
        {
            return Err(invalid(&path));
        }
    }
    Ok(())
}

fn copy_tree(from: &Path, to: &Path, depth: u32) -> io::Result<()> {
    if depth > 64 {
        return Err(invalid(from));
    }
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let source = entry.path();
        let dest = to.join(entry.file_name());
        if kind.is_dir() {
            fs::create_dir(&dest)?;
            copy_tree(&source, &dest, depth + 1)?;
        } else if kind.is_file() {
            let mut output = fs::File::create_new(&dest)?;
            io::copy(&mut fs::File::open(&source)?, &mut output)?;
            output.sync_all()?;
            let mut original = fs::File::open(&source)?;
            let mut copied = fs::File::open(&dest)?;
            use std::io::Read;
            let mut a = [0; 16384];
            let mut b = [0; 16384];
            loop {
                let n = original.read(&mut a)?;
                if n == 0 {
                    break;
                }
                copied.read_exact(&mut b[..n])?;
                if a[..n] != b[..n] {
                    return Err(invalid(&source));
                }
            }
            if copied.read(&mut b)? != 0 {
                return Err(invalid(&source));
            }
        } else {
            return Err(invalid(&source));
        }
    }
    Ok(())
}

/// Publish a new root by sibling rename. An existing root is never overwritten.
/// The caller supplies an isolated, private native session directory.
pub fn migrate(source: &Path, native_session: &Path) -> io::Result<PathBuf> {
    if !source.is_absolute() || !native_session.is_absolute() {
        return Err(invalid(source));
    }
    let source = source.canonicalize()?;
    let parent = native_session.canonicalize()?;
    if parent.starts_with(&source) || source.starts_with(&parent) {
        return Err(invalid(&parent));
    }
    let dest = parent.join("ty-plus");
    if fs::symlink_metadata(&dest).is_ok() {
        return Err(Error::new(
            ErrorKind::AlreadyExists,
            "Native workspace already exists",
        ));
    }
    let stage = tempfile::Builder::new()
        .prefix(".migration-")
        .tempdir_in(parent)?;
    copy_tree(&source, stage.path(), 0)?;
    validate(stage.path())?;
    fs::rename(stage.path(), &dest)?;
    Ok(dest)
}
