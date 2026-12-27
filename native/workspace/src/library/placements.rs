//! Normalize operation slots in the same documents as the panel editor.
//! Publish the grids before clearing the legacy panel numbers. If publication
//! stops, only the missing occurrences are appended on the next open.
use super::{documents::Documents, modify_while, ChangeError};
use crate::{
    catalog::{id, key, RECIPES},
    files::{self, invalid},
    layout::Layout,
};
use serde_json::json;
use std::{collections::BTreeMap, io, path::Path};

/// Called on the storage worker before it reads a panel. Never run the
/// migration against an unselected source or a pack directory.
pub fn prepare_placements(root: &Path, active: impl Fn() -> bool) -> Result<(), ChangeError> {
    if !active() {
        return Err(ChangeError::Expired);
    }
    // A panel without legacy slots needs no write transaction. The decision
    // to change a document is always recomputed under the snapshot lock.
    let operations = match files::document(root, RECIPES) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        result => result?,
    };
    if operations["version"] != 1
        || !operations["presets"].as_array().is_some_and(|rows| {
            rows.iter()
                .any(|row| row["panels"].as_array().is_some_and(|p| !p.is_empty()))
        })
    {
        return Ok(());
    }
    modify_while(root, None, false, &active, |docs, root| {
        docs.upgrade_placements(root, &active)
    })
}

impl Documents {
    /// Keep panel-local placement IDs distinct from the normalized registration
    /// they resolve. Legacy direct IDs (including groups) need no roster.
    pub(super) fn grid_references(&self, panel: u8) -> io::Result<Vec<(String, String)>> {
        let Some(raw) = self.data.get(&format!("workspaces/workspace-{panel}.json")) else {
            return Ok(Vec::new());
        };
        let layout = Layout::load(raw.clone()).ok_or_else(|| invalid("panel layout"))?;
        let doc = layout.document();
        let mut bindings = BTreeMap::new();
        for row in doc["presetLayoutRoster"].as_array().into_iter().flatten() {
            let placement = row["placementId"]
                .as_str()
                .ok_or_else(|| invalid("placement"))?;
            bindings.insert(placement, id(&row["presetRefId"])?);
        }
        let mut refs = Vec::new();
        for cell in doc["gridCells"].as_array().ok_or_else(|| invalid("grid"))? {
            let value = cell["id"].as_str().ok_or_else(|| invalid("cell ID"))?;
            let registration = bindings.get(value).copied().unwrap_or(key(value)?);
            refs.push((value.to_owned(), registration.to_owned()));
        }
        Ok(refs)
    }

    pub(super) fn placement_panels(&self) -> io::Result<BTreeMap<String, Vec<u8>>> {
        let mut panels = BTreeMap::<String, Vec<u8>>::new();
        for panel in 1..=5 {
            for (_, registration) in self.grid_references(panel)? {
                panels.entry(registration).or_default().push(panel);
            }
        }
        Ok(panels)
    }

    pub(super) fn upgrade_placements(
        &mut self,
        root: &Path,
        active: &dyn Fn() -> bool,
    ) -> io::Result<()> {
        let Some(doc) = self.data.get(RECIPES) else {
            return Ok(());
        };
        let mut pending = BTreeMap::new();
        for (index, row) in doc["presets"]
            .as_array()
            .ok_or_else(|| invalid(RECIPES))?
            .iter()
            .enumerate()
        {
            if row["panels"].as_array().is_some_and(|p| !p.is_empty()) {
                pending.insert(id(&row["id"])?.to_owned(), index);
            }
        }
        if pending.is_empty() {
            return Ok(());
        }
        let mut placed = self.placement_panels()?;
        for entry in self.entries(root)? {
            let Some(&index) = pending.get(&entry.id) else {
                continue;
            };
            if entry.definition.is_none() {
                // Preserve opaque future operations, including legacy metadata.
                continue;
            }
            let existing = placed.entry(entry.id.clone()).or_default();
            for &panel in &entry.panels {
                if !active() {
                    return Err(io::ErrorKind::Interrupted.into());
                }
                if let Some(at) = existing.iter().position(|p| *p == panel) {
                    existing.swap_remove(at);
                    self.remember(&entry, panel)?;
                } else {
                    self.place(&entry, panel)?;
                }
            }
            self.records(RECIPES)?[index]["panels"] = json!([]);
        }
        Ok(())
    }
}

/// A grid occurrence already published for this panel satisfies one legacy
/// occurrence. Never coalesce two placements on the same panel into one.
pub(super) fn combine(mut grid: Vec<u8>, legacy: Vec<u8>) -> Vec<u8> {
    let mut remaining = grid.clone();
    for number in legacy {
        if let Some(index) = remaining.iter().position(|&p| p == number) {
            remaining.swap_remove(index);
        } else {
            grid.push(number);
        }
    }
    grid.sort_unstable();
    grid
}
