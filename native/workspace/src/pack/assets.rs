//! Shared path rules for library previews and portable preset packs.
use crate::files::{self, invalid};
use serde_json::Value;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(crate) const IMAGE_KEYS: [&str; 10] = [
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
];

pub(crate) fn icon(row: &Value) -> Option<&str> {
    let icon = &row["icon"];
    if let Some(text) = icon.as_str() {
        return image(Path::new(text)).then_some(text);
    }
    if icon["type"] != "image" {
        return None;
    }
    IMAGE_KEYS
        .iter()
        .find_map(|key| icon.pointer(key)?.as_str())
}

pub(crate) fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|part| part.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}

pub(crate) fn image(path: &Path) -> bool {
    matches!(
        extension(path).as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg"
    )
}

pub(crate) fn portable(relative: &Path) -> io::Result<String> {
    let text = relative
        .to_str()
        .ok_or_else(|| invalid("asset path encoding"))?
        .replace(std::path::MAIN_SEPARATOR, "/");
    if text.contains([':', '\\']) || text.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return Err(invalid("portable asset path"));
    }
    Ok(text)
}

/// Only open a checked, managed file. In particular, external URLs and
/// absolute authoring paths in legacy metadata never trigger reads.
pub fn managed_file(root: &Path, path: &Path) -> io::Result<PathBuf> {
    files::file(root, files::managed(root, path)?)
}

pub(crate) fn directory(root: &Path, relative: &Path) -> io::Result<PathBuf> {
    let mut current = root.to_owned();
    for part in files::managed(root, relative)?.components() {
        current.push(part);
        if !files::metadata(&current)?.is_dir() {
            return Err(invalid("asset directory"));
        }
    }
    Ok(current)
}

/// Resolve siblings from the current filename every time. Never persist
/// a derived icon into an imported preset.
pub fn siblings(root: &Path, path: &Path) -> io::Result<Vec<PathBuf>> {
    let relative = files::managed(root, path)?;
    let parent = relative.parent().ok_or_else(|| invalid("asset parent"))?;
    siblings_in(&directory(root, parent)?, relative)
}

pub(crate) fn siblings_in(directory: &Path, relative: &Path) -> io::Result<Vec<PathBuf>> {
    let Some(parent) = relative.parent() else {
        return Ok(vec![]);
    };
    let Some(stem) = relative.file_stem().and_then(|s| s.to_str()) else {
        return Ok(vec![]);
    };
    let stem = stem.to_lowercase();
    let mut matches = Vec::new();
    for item in fs::read_dir(directory)? {
        let item = item?;
        let candidate = parent.join(item.file_name());
        if image(&candidate)
            && candidate
                .file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|name| name.to_lowercase() == stem)
            && files::metadata(&item.path())?.is_file()
        {
            matches.push(candidate);
        }
    }
    matches.sort();
    Ok(matches)
}
