//! Metadata-only edits. Groups hold ordered IDs; they are never executable batches.
use super::{
    documents::{Documents, RECIPES},
    modify, ChangeError, Entry,
};
use crate::{
    catalog::{id, GROUPS, PRESETS},
    files::{self, invalid},
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub enum New {
    Local(PathBuf),
    Group(Vec<Entry>),
    Recipe {
        operation: String,
        definition: String,
    },
}

pub enum Edit {
    Rename(String),
    Duplicate(String),
    Place(u8),
    Relink(PathBuf),
    Replace(String),
    Members(Vec<Entry>),
}

fn title(value: &str) -> io::Result<&str> {
    let value = value.trim();
    if value.is_empty() {
        return Err(invalid("preset title"));
    }
    Ok(value)
}

pub(super) fn unique() -> io::Result<String> {
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?;
    Ok(format!("native-{}-{}", std::process::id(), time.as_nanos()))
}

fn source(root: &Path, path: &Path) -> io::Result<Value> {
    let relative = files::managed(root, path)?;
    let asset = files::file(root, relative)?;
    let extension = asset
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let kind = match extension.as_str() {
        "jsx" | "js" | "jsxbin" => "script",
        "ffx" => "preset",
        _ => return Err(invalid("supported preset file")),
    };
    let mut digest = Sha256::new();
    if io::copy(&mut File::open(&asset)?, &mut digest)? == 0 {
        return Err(invalid("empty file"));
    }
    let file = relative.to_str().ok_or_else(|| invalid("asset path"))?;
    Ok(json!({"filePath":file,"type":kind,"nativeSha256":format!("{:x}",digest.finalize())}))
}

fn members(docs: &Documents, root: &Path, selected: &[Entry]) -> io::Result<Vec<String>> {
    let entries = docs.entries(root)?;
    let mut ids = vec![];
    for entry in selected {
        if !entries.contains(entry) || entry.path.is_none() || ids.contains(&entry.id) {
            return Err(invalid("group member"));
        }
        ids.push(entry.id.clone());
    }
    Ok(ids)
}

impl Documents {
    fn records(&mut self, name: &str) -> io::Result<&mut Vec<Value>> {
        let field = if name == GROUPS { "groups" } else { "presets" };
        let doc = self
            .data
            .entry(name.to_owned())
            .or_insert_with(|| json!({"version":1,(field):[]}));
        doc[field].as_array_mut().ok_or_else(|| invalid(name))
    }

    fn insert(&mut self, name: &str, mut row: Value, label: &str) -> io::Result<String> {
        let key = unique()?;
        row["id"] = json!(key);
        row["title"] = json!(title(label)?);
        self.records(name)?.push(row);
        Ok(key)
    }

    pub fn create(&mut self, root: &Path, label: &str, kind: New) -> io::Result<String> {
        match kind {
            New::Local(path) => self.insert(PRESETS, source(root, &path)?, label),
            New::Group(selected) => {
                let ids = members(self, root, &selected)?;
                self.insert(GROUPS, json!({"presetIds":ids}), label)
            }
            New::Recipe {
                operation,
                definition,
            } => self.insert(
                RECIPES,
                json!({"type":operation,"definition":definition,"panels":[]}),
                label,
            ),
        }
    }

    pub fn edit(&mut self, root: &Path, entry: &Entry, change: Edit) -> io::Result<String> {
        let name = match (&entry.definition, &entry.path) {
            (Some(_), _) => RECIPES,
            (_, Some(_)) => PRESETS,
            _ => GROUPS,
        };
        let mut row = self
            .records(name)?
            .iter()
            .find(|row| id(&row["id"]).ok() == Some(&entry.id))
            .ok_or_else(|| invalid("registration"))?
            .clone();
        match change {
            Edit::Rename(label) => row["title"] = json!(title(&label)?),
            Edit::Duplicate(label) => {
                if name == RECIPES {
                    row["panels"] = json!([]);
                }
                if let Some(record) = row.as_object_mut() {
                    record.remove("nativeDownload");
                }
                return self.insert(name, row, &label);
            }
            Edit::Place(panel) if (1..=5).contains(&panel) => {
                if name == RECIPES {
                    let panels = row["panels"]
                        .as_array_mut()
                        .ok_or_else(|| invalid("operation panels"))?;
                    panels.push(json!(panel));
                } else {
                    self.place(entry, panel)?;
                }
            }
            Edit::Replace(definition) if name == RECIPES => row["definition"] = json!(definition),
            Edit::Members(selected) if name == GROUPS => {
                row["presetIds"] = json!(members(self, root, &selected)?)
            }
            Edit::Relink(path) if name == PRESETS => {
                let verified = source(root, &path)?;
                if row["type"] != verified["type"] || row.get("nativeDownload").is_some() {
                    return Err(invalid("replacement type or verified download"));
                }
                row["filePath"] = verified["filePath"].clone();
                row["nativeSha256"] = verified["nativeSha256"].clone();
            }
            _ => return Err(invalid("unsupported edit")),
        }
        let current = self
            .records(name)?
            .iter_mut()
            .find(|row| id(&row["id"]).ok() == Some(&entry.id))
            .ok_or_else(|| invalid("changed registration"))?;
        *current = row;
        Ok(entry.id.clone())
    }
}

/// Register a single verified loose download after the worker releases its lock.
/// A repeated completion cannot replace another revision or an altered file.
pub fn register_download(
    root: &Path,
    key: &str,
    label: &str,
    path: &Path,
    sha256: &str,
) -> io::Result<String> {
    modify(root, None, false, |docs, root| {
        let mut row = source(root, path)?;
        let relative = files::managed(root, path)?;
        if key.is_empty()
            || matches!(key, "." | "..")
            || key.contains(['/', '\\'])
            || relative.parent() != Some(Path::new("downloads").join(key).as_path())
            || row["nativeSha256"] != sha256
        {
            return Err(invalid("download path or digest"));
        }
        if let Some(old) = docs
            .records(PRESETS)?
            .iter()
            .find(|old| old["nativeDownload"] == key)
        {
            if old["filePath"] != row["filePath"]
                || old["nativeSha256"] != sha256
                || old["type"] != row["type"]
            {
                return Err(invalid("changed download"));
            }
            return Ok(id(&old["id"])?.to_owned());
        }
        row["nativeDownload"] = json!(key);
        docs.insert(PRESETS, row, label)
    })
    .map_err(|error| match error {
        ChangeError::Unchanged(error) => error,
        ChangeError::Partial(_) | ChangeError::Unknown(_) => {
            io::Error::other("Check the download registration before retrying.")
        }
    })
}
