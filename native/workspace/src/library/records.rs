//! Metadata-only edits. Groups hold ordered IDs; they are never executable batches.
use super::{
    documents::{supported, Documents},
    modify, ChangeError, Entry,
};
use crate::{
    catalog::{id, GROUPS, PRESETS, RECIPES},
    downloads,
    files::{self, invalid},
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

pub enum New {
    Local(PathBuf),
    Folder {
        path: PathBuf,
        recursive: bool,
    },
    Group(Vec<Entry>),
    Recipe {
        operation: String,
        definition: String,
    },
}

pub enum Edit {
    Rename(String),
    Description(String),
    Picture {
        path: PathBuf,
        sha256: String,
        icon: bool,
    },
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
    // Rapid upgrades can create several placements within one clock tick.
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(io::Error::other)?;
    Ok(format!(
        "native-{}-{}-{}",
        std::process::id(),
        time.as_nanos(),
        SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ))
}

pub(super) fn source(root: &Path, path: &Path) -> io::Result<Value> {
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
        "aex" | "plugin" => "plugin",
        "" => return Err(invalid("asset file extension")),
        _ => "footage",
    };
    let mut digest = Sha256::new();
    if io::copy(&mut File::open(&asset)?, &mut digest)? == 0 {
        return Err(invalid("empty file"));
    }
    let file = crate::assets::portable(relative)?;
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
    pub(super) fn records(&mut self, name: &str) -> io::Result<&mut Vec<Value>> {
        let field = if name == GROUPS { "groups" } else { "presets" };
        let doc = self
            .data
            .entry(name.to_owned())
            .or_insert_with(|| json!({"version":1,(field):[]}));
        doc.get_mut(field)
            .and_then(Value::as_array_mut)
            .ok_or_else(|| invalid(name))
    }

    pub(super) fn insert(&mut self, name: &str, mut row: Value, label: &str) -> io::Result<String> {
        let key = unique()?;
        row["id"] = json!(key);
        row["title"] = json!(title(label)?);
        self.records(name)?.push(row);
        Ok(key)
    }

    pub fn create(
        &mut self,
        root: &Path,
        label: &str,
        kind: New,
        active: &dyn Fn() -> bool,
    ) -> io::Result<String> {
        match kind {
            New::Local(path) => self.insert(PRESETS, source(root, &path)?, label),
            New::Folder { path, recursive } => self.folder(root, &path, label, recursive, active),
            New::Group(selected) => {
                let ids = members(self, root, &selected)?;
                self.insert(GROUPS, json!({"presetIds":ids}), label)
            }
            New::Recipe {
                operation,
                definition,
            } => {
                if !supported(&operation, &definition) {
                    return Err(invalid("unsupported operation or version"));
                }
                self.insert(
                    RECIPES,
                    json!({"type":operation,"definition":definition,"panels":[]}),
                    label,
                )
            }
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
            Edit::Description(text) if name != RECIPES => row["description"] = json!(text.trim()),
            Edit::Picture { path, sha256, icon } if name != RECIPES => {
                let verified = source(root, &path)?;
                if !crate::assets::image(&path) || verified["nativeSha256"] != sha256 {
                    return Err(invalid("changed image"));
                }
                if icon {
                    row["icon"] = json!({"type":"image","param":{"src":verified["filePath"]}});
                } else {
                    row["descriptionImage"] = verified["filePath"].clone();
                }
            }
            Edit::Duplicate(label) => {
                if name == RECIPES {
                    row["panels"] = json!([]);
                }
                if let Some(record) = row.as_object_mut() {
                    record.remove("nativeFolder");
                    record.remove("nativeDownload");
                    if let Some(data) = record.get_mut("data").and_then(Value::as_object_mut) {
                        data.remove("sourceCatalogId");
                    }
                }
                return self.insert(name, row, &label);
            }
            Edit::Place(panel) if (1..=5).contains(&panel) => {
                if name == RECIPES {
                    self.upgrade_placements(root, &|| true)?;
                }
                self.place(entry, panel)?;
                return Ok(entry.id.clone());
            }
            Edit::Replace(definition) if name == RECIPES && supported(&entry.kind, &definition) => {
                row["definition"] = json!(definition);
            }
            Edit::Members(selected) if name == GROUPS => {
                row["presetIds"] = json!(members(self, root, &selected)?)
            }
            Edit::Relink(path) if name == PRESETS => {
                let verified = source(root, &path)?;
                if row["type"] != verified["type"]
                    || row.get("nativeDownload").is_some()
                    || row.pointer("/data/sourceCatalogId").is_some()
                {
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

/// A package copy belongs to a specific revision. Neither the catalog ID of
/// a loose download nor the currently selected package can retarget this row.
pub fn register_package_asset(
    root: &Path,
    path: &Path,
    label: &str,
    sha256: &str,
    active: impl Fn() -> bool,
) -> Result<String, ChangeError> {
    modify(root, None, false, |docs, root| {
        let relative = files::managed(root, path)?;
        let row = source(root, relative)?;
        if !relative.starts_with("assets/workspace/packages") || row["nativeSha256"] != sha256 {
            return Err(invalid("package asset path or digest"));
        }
        let mut owner = None;
        for entry in docs.entries(root)? {
            if entry
                .path
                .as_deref()
                .is_some_and(|p| files::managed(root, Path::new(p)).ok() == Some(relative))
            {
                if owner.is_some()
                    || entry.digest.as_deref() != Some(sha256)
                    || row["type"] != entry.kind
                {
                    return Err(invalid("ambiguous or changed package asset"));
                }
                owner = Some(entry.id);
            }
        }
        if !active() {
            return Err(invalid("expired package registration"));
        }
        match owner {
            Some(id) => Ok(id),
            None => docs.insert(PRESETS, row, label),
        }
    })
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
        if row["nativeSha256"] != sha256 {
            return Err(invalid("download path or digest"));
        }
        if let Some(id) = downloads::owner(root, key, path, sha256)? {
            return Ok(id);
        }
        row["nativeDownload"] = json!(key);
        row["data"] = json!({"sourceCatalogId": downloads::catalog_id(key)?});
        docs.insert(PRESETS, row, label)
    })
    .map_err(|error| match error {
        ChangeError::Expired => io::Error::other("Download registration expired."),
        ChangeError::Unchanged(error) => error,
        ChangeError::Partial(_) | ChangeError::Unknown(_) => {
            io::Error::other("Check the download registration before retrying.")
        }
    })
}
