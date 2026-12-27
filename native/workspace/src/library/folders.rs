//! A CEP folder group contains all its descendant preset IDs in order.
//! Parent and child groups share registrations and never execute as a batch.
use super::{documents::Documents, records::source};
use crate::{
    assets::{directory, extension, portable},
    catalog::{id, GROUPS, PRESETS},
    files::{self, invalid},
};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
};

fn scan(
    root: &Path,
    folder: &Path,
    recursive: bool,
    active: &dyn Fn() -> bool,
) -> io::Result<Vec<PathBuf>> {
    let mut pending = vec![folder.to_owned()];
    let mut paths = vec![];
    while let Some(relative) = pending.pop() {
        if relative.components().count() > 64 {
            return Err(invalid("folder depth"));
        }
        for item in fs::read_dir(directory(root, &relative)?)? {
            if !active() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            let item = item?;
            if item.file_name().to_string_lossy().starts_with("._") {
                continue;
            }
            let path = relative.join(item.file_name());
            if files::metadata(&item.path())?.is_dir() {
                if recursive {
                    pending.push(path);
                }
            } else if extension(&path) == "ffx" {
                paths.push(path);
            }
        }
    }
    if paths.is_empty() {
        return Err(invalid("folder with at least one FFX file"));
    }
    paths.sort();
    Ok(paths)
}

fn basename(path: &Path) -> io::Result<&str> {
    path.file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| invalid("folder name"))
}

impl Documents {
    pub(super) fn folder(
        &mut self,
        root: &Path,
        path: &Path,
        label: &str,
        recursive: bool,
        active: &dyn Fn() -> bool,
    ) -> io::Result<String> {
        let folder = files::managed(root, path)?;
        let paths = scan(root, folder, recursive, active)?;
        let mut known = BTreeMap::<PathBuf, Vec<Value>>::new();
        for row in self.records(PRESETS)?.iter() {
            let source = Path::new(
                row["filePath"]
                    .as_str()
                    .ok_or_else(|| invalid("preset path"))?,
            );
            if let Ok(relative) = files::managed(root, source) {
                if relative.starts_with(folder) {
                    known
                        .entry(relative.to_owned())
                        .or_default()
                        .push(row.clone());
                }
            }
        }
        let mut groups = BTreeMap::<PathBuf, Vec<String>>::new();
        for file in paths {
            if !active() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            let verified = source(root, &file)?;
            let key = match known.get(&file).map(Vec::as_slice) {
                Some([row])
                    if row["type"] == "preset"
                        && row
                            .get("nativeSha256")
                            .is_none_or(|hash| hash == &verified["nativeSha256"]) =>
                {
                    id(&row["id"])?.to_owned()
                }
                None => {
                    let name = file
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .ok_or_else(|| invalid("file name"))?;
                    self.insert(PRESETS, verified, name)?
                }
                _ => return Err(invalid("changed or ambiguous folder registration")),
            };
            let parent = file
                .parent()
                .ok_or_else(|| invalid("missing preset folder"))?;
            for ancestor in parent.ancestors().take_while(|dir| dir.starts_with(folder)) {
                groups
                    .entry(ancestor.to_owned())
                    .or_default()
                    .push(key.clone());
            }
        }
        let mut result = None;
        for (dir, members) in groups {
            let relative = portable(&dir)?;
            let name = if dir == folder && !label.trim().is_empty() {
                label.trim()
            } else {
                basename(&dir)?
            };
            let mut existing = None;
            for row in self.records(GROUPS)?.iter() {
                let from_folder = row["nativeFolder"] == relative;
                if !from_folder && (row.get("nativeFolder").is_some() || row["title"] != name) {
                    continue;
                }
                let ids = row["presetIds"]
                    .as_array()
                    .ok_or_else(|| invalid(GROUPS))?
                    .iter()
                    .map(id)
                    .collect::<io::Result<Vec<_>>>()?;
                if ids.iter().copied().eq(members.iter().map(String::as_str)) {
                    if existing.is_some() {
                        return Err(invalid("ambiguous folder group"));
                    }
                    existing = Some(id(&row["id"])?.to_owned());
                } else if from_folder {
                    return Err(invalid(
                        "folder membership changed; edit the existing group",
                    ));
                }
            }
            let group = match existing {
                Some(key) => key,
                None => self.insert(
                    GROUPS,
                    json!({"nativeFolder":relative,"presetIds":members}),
                    name,
                )?,
            };
            if dir == folder {
                result = Some(group);
            }
        }
        result.ok_or_else(|| invalid("folder group"))
    }
}
