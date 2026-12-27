//! Read the complete reference graph before editing any file. Publish references
//! before the registration, so a stopped edit never leaves a dangling tile.
use super::{ChangeError, Entry, Visibility};
use crate::{
    catalog::{id, key, Catalog, GROUPS, PRESETS, RECIPES},
    files::{self, invalid},
    layout::Layout,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    io::{self, Write},
    path::Path,
};

const SETTINGS: &str = "settings/app.json";

pub(super) fn supported(kind: &str, definition: &str) -> bool {
    matches!(kind, "easing" | "motion")
        && serde_json::from_str::<Value>(definition).is_ok_and(|data| {
            data["version"] == 1 && data["operation"] == kind && data["arguments"].is_object()
        })
}

pub(super) struct Documents {
    originals: BTreeMap<String, Value>,
    pub data: BTreeMap<String, Value>,
}

fn panel_path(panel: u8) -> String {
    format!("workspaces/workspace-{panel}.json")
}

fn strip_ids(list: &mut Value, removed: &HashSet<String>) -> io::Result<()> {
    let list = list.as_array_mut().ok_or_else(|| invalid("preset list"))?;
    for value in list.iter() {
        id(value)?;
    }
    list.retain(|value| !id(value).is_ok_and(|key| removed.contains(key)));
    Ok(())
}

fn cells(doc: &mut Value) -> &mut Value {
    if doc.is_array() {
        doc
    } else if doc.get("items").is_some() {
        &mut doc["items"]
    } else {
        &mut doc["gridCells"]
    }
}

fn remove_cells(
    doc: &mut Value,
    removed: &str,
    references: &mut HashSet<String>,
) -> io::Result<()> {
    let mut refs = BTreeMap::new();
    if let Some(roster) = doc.get_mut("presetLayoutRoster") {
        let roster = roster.as_array_mut().ok_or_else(|| invalid("roster"))?;
        for row in roster.iter() {
            refs.insert(
                row["placementId"].as_str().unwrap().trim().to_owned(),
                id(&row["presetRefId"])?.to_owned(),
            );
        }
        for (placement, target) in &refs {
            if target == removed {
                references.insert(key(placement)?.to_owned());
            }
        }
        roster.retain(|row| id(&row["presetRefId"]).ok() != Some(removed));
    }
    cells(doc)
        .as_array_mut()
        .ok_or_else(|| invalid("layout"))?
        .retain(|cell| {
            let key = cell["id"].as_str().unwrap().trim();
            refs.get(key)
                .map(String::as_str)
                .or_else(|| id(&cell["id"]).ok())
                != Some(removed)
        });
    Ok(())
}

impl Documents {
    pub fn open(root: &Path) -> io::Result<Self> {
        let catalog = Catalog::read(root, false)?;
        let mut data = BTreeMap::new();
        data.insert(PRESETS.to_owned(), files::document(root, PRESETS)?);
        for path in [GROUPS, SETTINGS, RECIPES] {
            match files::document(root, path) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Ok(value) if value.is_object() => {
                    if path == RECIPES && value["version"] != 1 {
                        return Err(invalid("unsupported operation library version"));
                    }
                    data.insert(path.to_owned(), value);
                }
                _ => return Err(invalid(path)),
            }
        }
        for panel in 1..=5 {
            if let Some(layout) = Layout::read(root, panel)? {
                catalog.placements(&layout)?;
                let path = panel_path(panel);
                let doc = files::document(root, &path)?;
                if !Layout::load(doc.clone()).is_some_and(|now| now.document() == layout.document())
                {
                    return Err(invalid("changed panel layout"));
                }
                if doc.get("version").is_some_and(|v| v != 1 && v != 2) {
                    return Err(invalid("unsupported layout version"));
                }
                data.insert(path, doc);
            }
        }
        Ok(Self {
            originals: data.clone(),
            data,
        })
    }

    pub fn entries(&self, root: &Path) -> io::Result<Vec<Entry>> {
        let mut hash = Sha256::new();
        hash.update(root.as_os_str().as_encoded_bytes());
        hash.update([0]);
        hash.update(super::Generation::read(root).bytes());
        serde_json::to_writer(&mut hash, &self.data).map_err(io::Error::other)?;
        let revision = format!("{:x}", hash.finalize());
        let mut result = Vec::new();
        let mut seen = HashSet::new();
        let mut placements = self.placement_panels()?;
        for (path, field) in [
            (PRESETS, "presets"),
            (GROUPS, "groups"),
            (RECIPES, "presets"),
        ] {
            let Some(doc) = self.data.get(path) else {
                continue;
            };
            let rows = doc[field].as_array().ok_or_else(|| invalid(path))?;
            for row in rows {
                let key = id(&row["id"])?;
                if !seen.insert(key) {
                    return Err(invalid("duplicate preset"));
                }
                let members = if path == GROUPS {
                    row["presetIds"]
                        .as_array()
                        .ok_or_else(|| invalid(path))?
                        .iter()
                        .map(|v| id(v).map(str::to_owned))
                        .collect::<io::Result<_>>()?
                } else {
                    Vec::new()
                };
                let kind = if path == GROUPS {
                    "group"
                } else {
                    row["type"].as_str().ok_or_else(|| invalid(path))?
                };
                let mut panels = placements.remove(key).unwrap_or_default();
                let mut definition = None;
                let mut operation_revision = None;
                let mut unavailable = None;
                if path == RECIPES {
                    if let Some(text) = row["definition"].as_str().filter(|s| supported(kind, s)) {
                        definition = Some(text.to_owned());
                        let mut registration = row.clone();
                        registration["panels"] = json!([]);
                        let mut digest = Sha256::new();
                        digest.update(root.as_os_str().as_encoded_bytes());
                        digest.update([0]);
                        serde_json::to_writer(&mut digest, &registration)
                            .map_err(io::Error::other)?;
                        operation_revision = Some(format!("{:x}", digest.finalize()));
                    } else {
                        unavailable = Some(
                            "Unsupported operation or version. Preserved for a compatible editor.",
                        );
                    }
                    let legacy = row["panels"]
                        .as_array()
                        .ok_or_else(|| invalid(RECIPES))?
                        .iter()
                        .map(|v| {
                            v.as_u64()
                                .filter(|n| (1..=5).contains(n))
                                .map(|n| n as u8)
                                .ok_or_else(|| invalid(RECIPES))
                        })
                        .collect::<io::Result<Vec<_>>>()?;
                    panels = super::placements::combine(panels, legacy);
                }
                result.push(Entry {
                    visible: Visibility::bind(root, key),
                    operation_revision,
                    description: row["description"].as_str().unwrap_or_default().to_owned(),
                    picture: row["descriptionImage"].as_str().map(str::to_owned),
                    icon: crate::assets::icon(row).map(str::to_owned),
                    digest: row
                        .get("nativeSha256")
                        .map(|value| {
                            value
                                .as_str()
                                .map(str::to_owned)
                                .ok_or_else(|| invalid("file digest"))
                        })
                        .transpose()?,
                    definition,
                    unavailable,
                    panels,
                    path: if path == PRESETS {
                        row["filePath"].as_str().map(str::to_owned)
                    } else {
                        None
                    },
                    id: key.to_owned(),
                    revision: revision.clone(),
                    kind: kind.to_owned(),
                    members,
                    title: row["title"]
                        .as_str()
                        .map(str::trim)
                        .filter(|v| !v.is_empty())
                        .unwrap_or(key)
                        .to_owned(),
                });
            }
        }
        Ok(result)
    }

    pub fn remove(&mut self, entry: &Entry) -> io::Result<()> {
        if entry.definition.is_some() {
            let doc = self.data.get_mut(RECIPES).ok_or_else(|| invalid(RECIPES))?;
            doc["presets"]
                .as_array_mut()
                .ok_or_else(|| invalid(RECIPES))?
                .retain(|row| id(&row["id"]).ok() != Some(&entry.id));
        }
        let original = HashSet::from([entry.id.clone()]);
        for panel in 1..=5 {
            let mut references = original.clone();
            if let Some(doc) = self.data.get_mut(&panel_path(panel)) {
                remove_cells(doc, &entry.id, &mut references)?;
            }
            if let Some(settings) = self.data.get_mut(SETTINGS) {
                let name = format!("panel{panel}");
                if settings.get("workspace").is_some_and(|v| !v.is_object())
                    || settings["workspace"]
                        .get("workspacePanels")
                        .is_some_and(|v| !v.is_object())
                {
                    return Err(invalid("workspace settings"));
                }
                if let Some(state) = settings
                    .get_mut("workspace")
                    .and_then(|v| v.get_mut("workspacePanels"))
                    .and_then(|v| v.get_mut(&name))
                {
                    if !state.is_object() {
                        return Err(invalid("panel settings"));
                    }
                    if let Some(layouts) = state.get_mut("workspacePresetLayouts") {
                        let saved = layouts
                            .as_object_mut()
                            .ok_or_else(|| invalid("saved placements"))?;
                        saved.retain(|raw, _| !key(raw).is_ok_and(|key| references.contains(key)));
                    }
                    for field in ["presetIds", "panelPresetIds"] {
                        if let Some(ids) = state.get_mut(field) {
                            strip_ids(ids, &references)?;
                        }
                    }
                }
            }
        }
        if let Some(doc) = self.data.get_mut(GROUPS) {
            let groups = doc["groups"]
                .as_array_mut()
                .ok_or_else(|| invalid(GROUPS))?;
            groups.retain(|row| id(&row["id"]).ok() != Some(&entry.id));
            for group in groups {
                strip_ids(&mut group["presetIds"], &original)?;
            }
        }
        let records = self.data.get_mut(PRESETS).ok_or_else(|| invalid(PRESETS))?;
        records["presets"]
            .as_array_mut()
            .ok_or_else(|| invalid(PRESETS))?
            .retain(|row| id(&row["id"]).ok() != Some(&entry.id));
        Ok(())
    }

    pub fn place(&mut self, entry: &Entry, panel: u8) -> io::Result<()> {
        let path = panel_path(panel);
        let doc = self
            .data
            .entry(path)
            .or_insert_with(|| json!({"gridCells":[]}));
        if doc.is_array() {
            *doc = json!({"gridCells":doc.take()});
        }
        let y = {
            let layout = Layout::load(doc.clone()).ok_or_else(|| invalid("placement"))?;
            layout.document()["gridCells"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(crate::layout::geometry)
                .map(|r| r.y + r.height)
                .max()
                .unwrap_or_default()
        };
        if y == u32::MAX {
            return Err(invalid("full panel"));
        }
        let placement = if entry.kind == "group" {
            entry.id.clone()
        } else {
            super::records::unique()?
        };
        let grid = cells(doc).as_array_mut().ok_or_else(|| invalid("grid"))?;
        if grid
            .iter()
            .any(|row| id(&row["id"]).ok() == Some(&placement))
        {
            return Err(invalid("duplicate placement"));
        }
        let width = if entry.definition.is_some() { 2 } else { 1 };
        grid.push(json!({"id":placement,"x":0,"y":y,"height":1,"width":width}));
        if entry.kind != "group" {
            doc.as_object_mut()
                .unwrap()
                .entry("presetLayoutRoster")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .ok_or_else(|| invalid("roster"))?
                .push(json!({"placementId":placement,"presetRefId":entry.id}));
        }
        Layout::load(doc.clone()).ok_or_else(|| invalid("new layout"))?;
        self.remember(entry, panel)
    }

    pub(super) fn remember(&mut self, entry: &Entry, panel: u8) -> io::Result<()> {
        if let Some(settings) = self.data.get_mut(SETTINGS) {
            let name = format!("panel{panel}");
            if settings
                .get("workspace")
                .is_some_and(|state| !state.is_object())
                || settings["workspace"]
                    .get("workspacePanels")
                    .is_some_and(|state| !state.is_object())
            {
                return Err(invalid("workspace settings"));
            }
            if let Some(state) = settings
                .get_mut("workspace")
                .and_then(|v| v.get_mut("workspacePanels"))
                .and_then(|p| p.get_mut(&name))
            {
                if !state.is_object() {
                    return Err(invalid("panel settings"));
                }
                for key in ["presetIds", "panelPresetIds"] {
                    if let Some(ids) = state.get_mut(key) {
                        let ids = ids.as_array_mut().ok_or_else(|| invalid("panel roster"))?;
                        let mut present = false;
                        for value in ids.iter() {
                            present |= id(value)? == entry.id;
                        }
                        if !present {
                            ids.push(json!(entry.id));
                        }
                    }
                }
            }
        }
        Ok(())
    }

    pub fn commit(self, root: &Path, active: &dyn Fn() -> bool) -> Result<(), ChangeError> {
        if !active() {
            return Err(ChangeError::Expired);
        }
        let mut staged = Vec::new();
        // Folder registration creates rows and groups in one edit. Publish
        // assets' registrations first so interrupted group writes are retryable.
        let count = |doc: &Value| doc["presets"].as_array().map_or(0, Vec::len);
        let adding = count(&self.data[PRESETS]) > count(&self.originals[PRESETS]);
        for (name, document) in self.data {
            if self.originals.get(&name) == Some(&document) {
                continue;
            }
            let path = root.join(&name);
            let parent = path.parent().ok_or_else(|| invalid(&name))?;
            if !files::metadata(parent)?.is_dir() {
                return Err(invalid(&name).into());
            }
            let mut staged_file = tempfile::NamedTempFile::new_in(parent)?;
            serde_json::to_writer(&mut staged_file, &document).map_err(io::Error::other)?;
            staged_file.flush()?;
            staged_file.as_file().sync_all()?;
            let priority = match name.as_str() {
                PRESETS if adding => 0,
                GROUPS | SETTINGS => 1,
                PRESETS | RECIPES => 2,
                _ => 0,
            };
            staged.push((priority, staged_file, path));
        }
        staged.sort_by_key(|(order, _, _)| *order);
        for (count, (_, contents, path)) in staged.into_iter().enumerate() {
            // A staged file is still private. Check the request immediately before
            // every rename, including the first one after a long scan or fsync.
            if !active() {
                return Err(if count == 0 {
                    ChangeError::Expired
                } else {
                    ChangeError::Partial(io::ErrorKind::Interrupted.into())
                });
            }
            if let Err(error) = contents.persist(path) {
                return Err(if count == 0 {
                    ChangeError::Unchanged(error.error)
                } else {
                    ChangeError::Partial(error.error)
                });
            }
        }
        Ok(())
    }
}
