//! Persist the panel's owned settings without rewriting unrelated preferences.
mod theme;
use crate::{files, lock};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
};
use tempfile::NamedTempFile;
pub use theme::{Mode, Palette};

const APP: &str = "settings/app.json";
const BACKUP: &str = "settings/app.previous.json";
const EMPTY: &[u8] = br#"{"version":2}"#;
const LIMIT: usize = 1_048_576;
type Bytes = Option<Arc<[u8]>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Preferences {
    pub japanese: bool,
    pub palette: Palette,
    pub alignment: bool,
    pub anchor_point: bool,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            japanese: false,
            palette: Palette::default(),
            alignment: true,
            anchor_point: true,
        }
    }
}

fn invalid() -> io::Error {
    files::invalid("settings/app.json format or version")
}

fn stale() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "Settings changed. Reload before saving.",
    )
}

fn read(root: &Path, key: &str) -> io::Result<Bytes> {
    let path = match files::file(root, Path::new(key)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    let mut bytes = Vec::new();
    File::open(path)?
        .take(LIMIT as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > LIMIT {
        return Err(files::invalid("settings size"));
    }
    Ok(Some(bytes.into()))
}

fn parse(raw: &Bytes) -> io::Result<(Value, Preferences)> {
    let doc = match raw {
        Some(bytes) => serde_json::from_slice(bytes).map_err(|_| invalid())?,
        None => json!({"version":2}),
    };
    let value = decode(&doc)?;
    Ok((doc, value))
}

fn decode(doc: &Value) -> io::Result<Preferences> {
    if !doc.is_object()
        || doc.get("version").is_some_and(|v| v != 2)
        || ["/ui", "/gestures", "/ui/widget", "/ui/panel"]
            .iter()
            .any(|p| doc.pointer(p).is_some_and(|v| !v.is_object()))
    {
        return Err(invalid());
    }
    let japanese = match doc["ui"].get("language") {
        None => false,
        Some(v) if v == "en" => false,
        Some(v) if v == "ja" => true,
        _ => return Err(invalid()),
    };
    let gesture = |name: &str| match doc["gestures"].get(name) {
        Some(v) => v.as_bool().ok_or_else(invalid),
        None => Ok(true),
    };
    Ok(Preferences {
        japanese,
        palette: Palette::from_ui(&doc["ui"])?,
        alignment: gesture("alignment")?,
        anchor_point: gesture("anchorPoint")?,
    })
}

impl Preferences {
    fn fields(self) -> Value {
        let mut ui = self.palette.fields();
        ui["language"] = json!(if self.japanese { "ja" } else { "en" });
        json!({"ui":ui, "gestures":{"alignment":self.alignment,"anchorPoint":self.anchor_point}})
    }
}

// Three-way merge only the leaves this editor changed. A layout or subscription
// save, including one nested in the same object, must not be lost.
fn merge(base: &Value, current: &Value, next: &Value, target: &mut Value) -> io::Result<()> {
    if base == next {
        return Ok(());
    }
    if let Some(fields) = next.as_object() {
        for (key, child) in fields {
            if base[key] != *child {
                merge(&base[key], &current[key], child, &mut target[key])?;
            }
        }
    } else if current == base || current == next {
        *target = next.clone();
    } else {
        return Err(stale());
    }
    Ok(())
}

#[derive(Clone, Debug)]
pub struct Snapshot {
    root: PathBuf,
    source: Bytes,
    backup: Bytes,
    current: Option<Preferences>,
    previous: Option<Preferences>,
    damaged: bool,
}

impl Snapshot {
    pub fn read(root: &Path) -> io::Result<Self> {
        let root = files::root(root)?;
        let source = read(&root, APP)?;
        let backup = read(&root, BACKUP)?;
        let previous = if backup.is_some() {
            parse(&backup).ok().map(|(_, p)| p)
        } else {
            None
        };
        let current = parse(&source).ok().map(|(_, p)| p);
        // Unknown but parseable settings may be owned by a newer version. Do
        // not offer a reset for such a document.
        let damaged = current.is_none()
            && source.as_deref().is_some_and(|bytes| {
                !serde_json::from_slice::<Value>(bytes).is_ok_and(|doc| doc.is_object())
            });
        Ok(Self {
            root,
            source,
            backup,
            current,
            previous,
            damaged,
        })
    }

    pub fn current(&self) -> Option<Preferences> {
        self.current
    }

    pub fn previous(&self) -> Option<Preferences> {
        self.previous
    }

    pub fn damaged(&self) -> bool {
        self.damaged
    }

    pub fn edit(&self, next: Preferences) -> Edit {
        Edit {
            base: self.clone(),
            next: Some(next),
            restore: false,
        }
    }

    /// Restoring a valid file changes only preference fields. Restoring an
    /// unreadable document requires an explicit decision and keeps its bytes.
    pub fn restore(&self) -> Option<Edit> {
        let next = if self.current.is_some() {
            Some(self.previous?)
        } else if self.damaged && (self.previous.is_some() || self.backup.is_none()) {
            None
        } else {
            return None;
        };
        Some(Edit {
            base: self.clone(),
            next,
            restore: true,
        })
    }
}

pub struct Edit {
    base: Snapshot,
    next: Option<Preferences>,
    restore: bool,
}

fn stage(folder: &Path, data: &[u8]) -> io::Result<NamedTempFile> {
    if data.len() > LIMIT {
        return Err(files::invalid("settings size"));
    }
    let mut file = tempfile::Builder::new()
        .prefix("app.json.tmp-")
        .tempfile_in(folder)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    Ok(file)
}

fn writable(root: &Path, key: &str) -> io::Result<()> {
    match files::metadata(&root.join(key)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Ok(meta) if meta.is_file() && !meta.permissions().readonly() => Ok(()),
        _ => Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Check settings permissions.",
        )),
    }
}

impl Edit {
    pub fn is_restore(&self) -> bool {
        self.restore
    }

    pub fn apply(self, root: &Path, active: impl Fn() -> bool) -> io::Result<()> {
        if files::root(root)? != self.base.root || !active() {
            return Err(stale());
        }
        lock::snapshot(root, || {
            let raw = read(root, APP)?;
            let backup = read(root, BACKUP)?;
            if self.restore && self.base.backup != backup {
                return Err(stale());
            }
            let bytes = if let Some(next) = self.next {
                let base = self.base.current.ok_or_else(invalid)?;
                let (mut doc, now) = parse(&raw)?;
                if self.base.source.is_some() && raw.is_none() {
                    return Err(stale());
                }
                merge(&base.fields(), &now.fields(), &next.fields(), &mut doc)?;
                if now == decode(&doc)? {
                    return Ok(());
                }
                if backup.is_some() {
                    parse(&backup)
                        .map_err(|_| files::invalid("settings/app.previous.json before saving"))?;
                }
                serde_json::to_vec(&doc)?
            } else {
                if self.base.source != raw || self.base.current.is_some() {
                    return Err(stale());
                }
                backup.as_deref().unwrap_or(EMPTY).to_vec()
            };
            let folder = root.join("settings");
            match files::metadata(&folder) {
                Ok(meta) if meta.is_dir() => (),
                Err(e) if e.kind() == io::ErrorKind::NotFound => fs::create_dir(&folder)?,
                _ => return Err(invalid()),
            }
            writable(root, APP)?;
            let output = stage(&folder, &bytes)?;
            if !active() || read(root, APP)? != raw || read(root, BACKUP)? != backup {
                return Err(stale());
            }
            let previous = if self.next.is_some() {
                writable(root, BACKUP)?;
                stage(&folder, raw.as_deref().unwrap_or(EMPTY))?
            } else {
                let mut damaged = tempfile::Builder::new()
                    .prefix("app-damaged-")
                    .suffix(".json")
                    .tempfile_in(&folder)?;
                damaged.write_all(raw.as_deref().ok_or_else(invalid)?)?;
                damaged.as_file().sync_all()?;
                damaged
            };
            // A cancellation while staging must leave the last good backup intact.
            // Publish the pair under the same lock after the final session check.
            if read(root, APP)? != raw || read(root, BACKUP)? != backup || !active() {
                return Err(stale());
            }
            if self.next.is_some() {
                previous.persist(root.join(BACKUP)).map_err(|e| e.error)?;
            } else {
                previous.keep().map_err(|e| e.error)?;
            }
            output.persist(root.join(APP)).map_err(|e| e.error)?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests;
