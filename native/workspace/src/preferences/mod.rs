//! Persist the panel's owned settings without rewriting unrelated preferences.
mod publish;
mod theme;
use crate::{files, lock};
pub use publish::{Failure, Receipt, Saved};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Arc,
};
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
    /// Only portable presentation and input choices. Never copy an authoring
    /// path, update channel, recent file, approval or unknown extension here.
    pub fn export(self) -> String {
        json!({"tyPlusPreferences":1,"settings":self.fields()}).to_string()
    }

    pub fn import(input: &str) -> io::Result<Self> {
        if input.len() > 65536 {
            return Err(invalid());
        }
        let doc: Value = serde_json::from_str(input).map_err(|_| invalid())?;
        let values = decode(&doc["settings"])?;
        if doc != json!({"tyPlusPreferences":1,"settings":values.fields()}) {
            return Err(invalid());
        }
        Ok(values)
    }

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
    legacy: Result<Option<Palette>, &'static str>,
    generation: crate::library::Generation,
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
        let generation = crate::library::Generation::read(&root);
        let source = read(&root, APP)?;
        let backup = read(&root, BACKUP)?;
        let previous = if backup.is_some() {
            parse(&backup).ok().map(|(_, p)| p)
        } else {
            None
        };
        let current = parse(&source).ok().map(|(_, p)| p);
        let legacy=read(&root,"styles/theme.css")
            .and_then(|css|match css {
                Some(data)=>current.unwrap_or_default().palette.import_css(&data),
                None=>Ok(None),
            })
            .map_err(|_|"Cannot read legacy colors. Panel settings are still available. Fix styles/theme.css and reload.");
        // Unknown but parseable settings may be owned by a newer version. Do
        // not offer a reset for such a document.
        let damaged = current.is_none()
            && source.as_deref().is_some_and(|bytes| {
                !serde_json::from_slice::<Value>(bytes).is_ok_and(|doc| doc.is_object())
            });
        Ok(Self {
            legacy,
            generation,
            root,
            source,
            backup,
            current,
            previous,
            damaged,
        })
    }

    pub fn legacy_colors(&self) -> Result<Option<Palette>, &'static str> {
        self.legacy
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

#[cfg(test)]
mod tests;
