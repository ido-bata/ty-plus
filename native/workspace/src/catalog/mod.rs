//! Distinguish a grid placement, a preset record and a group or widget.
pub mod downloads;
use crate::{
    files::{document, invalid},
    layout::Layout,
};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    io,
    path::Path,
};

pub(crate) const PRESETS: &str = "presets/presets.json";
pub(crate) const GROUPS: &str = "groups/groups.json";
pub(crate) const WIDGETS: &str = "widgets/widgets.json";
pub(crate) const RECIPES: &str = ".ty-plus-library.json";

pub(crate) struct Catalog {
    pub presets: HashMap<String, Value>,
    other: HashSet<String>,
    widgets: HashMap<String, Value>,
    operations: HashSet<String>,
}

fn records(root: &Path, path: &str, key: &str, required: bool) -> io::Result<Vec<Value>> {
    let mut data = match document(root, path) {
        Err(e) if !required && e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
        result => result?,
    };
    if path == WIDGETS && data.get("version").is_none() && data["id"].is_string() {
        return Ok(vec![data]);
    }
    if data["version"] != 1 {
        return Err(invalid(path));
    }
    match data[key].take() {
        Value::Array(rows) => Ok(rows),
        _ => Err(invalid(path)),
    }
}

pub(crate) fn id(value: &Value) -> io::Result<&str> {
    key(value.as_str().ok_or_else(|| invalid("record ID"))?)
}

pub(crate) fn key(raw: &str) -> io::Result<&str> {
    let mut key = raw.trim();
    for _ in 0..4 {
        if key.get(..4).is_some_and(|prefix| {
            matches!(
                prefix.to_ascii_lowercase().as_str(),
                "pcl:" | "ppi:" | "wsi:"
            )
        }) {
            key = &key[4..];
        } else {
            break;
        }
    }
    if key.is_empty() {
        return Err(invalid("empty record ID"));
    }
    Ok(key)
}

impl Catalog {
    pub fn read(root: &Path, require_all: bool) -> io::Result<Self> {
        let mut presets = HashMap::new();
        for row in records(root, PRESETS, "presets", true)? {
            let key = id(&row["id"])?;
            if row["filePath"]
                .as_str()
                .is_none_or(|path| path.trim().is_empty())
                || !matches!(
                    row["type"].as_str(),
                    Some("script" | "preset" | "plugin" | "footage")
                )
                || presets.insert(key.to_owned(), row).is_some()
            {
                return Err(invalid(PRESETS));
            }
        }
        let mut other = HashSet::new();
        for group in records(root, GROUPS, "groups", require_all)? {
            let key = id(&group["id"])?;
            if presets.contains_key(key) || !other.insert(key.to_owned()) {
                return Err(invalid(GROUPS));
            }
            for member in group["presetIds"]
                .as_array()
                .ok_or_else(|| invalid(GROUPS))?
            {
                if !presets.contains_key(id(member)?) {
                    return Err(invalid("group preset reference"));
                }
            }
        }
        let mut widgets = HashMap::new();
        for widget in records(root, WIDGETS, "widgets", require_all)? {
            let key = id(&widget["id"])?;
            if presets.contains_key(key)
                || !other.insert(key.to_owned())
                || !matches!(
                    widget["type"].as_str(),
                    Some(
                        "search"
                            | "quick-actions"
                            | "menu"
                            | "info"
                            | "easing"
                            | "loop"
                            | "align"
                            | "anchor-point"
                            | "directory-browser"
                            | "layout-lock"
                            | "font-viewer"
                    )
                )
                || widget.get("param").is_some_and(|p| !p.is_object())
            {
                return Err(invalid(WIDGETS));
            }
            widgets.insert(key.to_owned(), widget);
        }
        // Only a known envelope can supply operation IDs for explicit grid
        // references. A future envelope must not hide unrelated legacy FFX.
        let mut operations = HashSet::new();
        match document(root, RECIPES) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
            Ok(doc) if doc["version"] == 1 => {
                for row in doc["presets"].as_array().ok_or_else(|| invalid(RECIPES))? {
                    let key = id(&row["id"])?;
                    if presets.contains_key(key)
                        || other.contains(key)
                        || !operations.insert(key.to_owned())
                    {
                        return Err(invalid("ambiguous operation ID"));
                    }
                }
            }
            Ok(_) => {}
        }
        Ok(Self {
            presets,
            other,
            widgets,
            operations,
        })
    }

    pub fn widget(&self, cell: &Value) -> Option<&str> {
        self.widgets.get(id(&cell["id"]).ok()?)?["type"].as_str()
    }

    pub fn widgets(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.widgets
            .iter()
            .map(|(id, record)| (id.as_str(), record))
    }

    pub fn contains(&self, id: &str) -> bool {
        self.presets.contains_key(id) || self.other.contains(id) || self.operations.contains(id)
    }

    pub fn record_count(&self) -> usize {
        self.presets.len() + self.other.len() + self.operations.len()
    }

    pub fn add_widget(&mut self, record: Value) -> io::Result<()> {
        let key = id(&record["id"])?.to_owned();
        if self.contains(&key) {
            return Err(invalid("widget ID already exists"));
        }
        self.other.insert(key.clone());
        self.widgets.insert(key, record);
        Ok(())
    }

    /// Preserve distinct placements even when multiple cells share a catalog row.
    pub fn placements<'a>(&'a self, layout: &'a Layout) -> io::Result<Vec<(&'a Value, &'a str)>> {
        let doc = layout.document();
        let mut roster = HashMap::new();
        for row in doc["presetLayoutRoster"].as_array().into_iter().flatten() {
            let key = id(&row["presetRefId"])?;
            if !self.presets.contains_key(key) && !self.operations.contains(key) {
                return Err(invalid("preset reference"));
            }
            let placement = row["placementId"].as_str().unwrap();
            if self.operations.contains(self::key(placement)?) {
                return Err(invalid("operation ID used as placement ID"));
            }
            roster.insert(placement, key);
        }
        let mut placements = Vec::new();
        for cell in doc["gridCells"].as_array().unwrap() {
            let placement = cell["id"].as_str().unwrap();
            let key = id(&cell["id"])?;
            let reference = roster.get(placement).copied();
            if self.other.contains(key) && reference.is_none() {
                continue;
            }
            let preset = reference.unwrap_or(key);
            if self.other.contains(key)
                || (!self.presets.contains_key(preset)
                    && !reference.is_some_and(|id| self.operations.contains(id)))
            {
                return Err(invalid("tile reference"));
            }
            placements.push((cell, preset));
        }
        Ok(placements)
    }
}
