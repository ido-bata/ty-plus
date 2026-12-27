use serde_json::{json, Value};
use std::{collections::HashSet, fs, io, path::Path};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}
impl Rect {
    fn valid(self) -> bool {
        self.width > 0
            && self.height > 0
            && self.x.checked_add(self.width).is_some()
            && self.y.checked_add(self.height).is_some()
    }
    pub(crate) fn overlaps(self, b: Self) -> bool {
        self.x < b.x + b.width
            && b.x < self.x + self.width
            && self.y < b.y + b.height
            && b.y < self.y + self.height
    }
}

fn normalize(mut doc: Value) -> Option<Value> {
    if doc.is_array() {
        doc = json!({"gridCells":doc});
    } else {
        let object = doc.as_object_mut()?;
        if object.contains_key("items") && object.contains_key("gridCells") {
            return None;
        }
        if let Some(items) = object.remove("items") {
            object.insert("gridCells".into(), items);
        }
        object.remove("version");
    }
    let mut ids = HashSet::new();
    for cell in doc["gridCells"].as_array_mut()? {
        let id = cell["id"].as_str()?.trim().to_owned();
        if id.is_empty() || !ids.insert(id.clone()) {
            return None;
        }
        cell["id"] = id.into();
        for key in ["x", "y", "width", "height"] {
            let min = if matches!(key, "width" | "height") {
                1.0
            } else {
                0.0
            };
            let n = cell[key].as_f64()?.round().max(min);
            if n > u32::MAX as f64 {
                return None;
            }
            cell[key] = (n as u32).into();
        }
        geometry(cell)?;
    }
    if let Some(rows) = doc.get_mut("presetLayoutRoster") {
        let mut seen = HashSet::new();
        for row in rows.as_array_mut()? {
            let placement = row["placementId"].as_str()?.trim().to_owned();
            let preset = row["presetRefId"].as_str()?.trim().to_owned();
            if preset.is_empty() || !ids.contains(&placement) || !seen.insert(placement.clone()) {
                return None;
            }
            row["placementId"] = placement.into();
            row["presetRefId"] = preset.into();
        }
    }
    Some(doc)
}

pub(crate) fn geometry(cell: &Value) -> Option<Rect> {
    let n = |key: &str| u32::try_from(cell[key].as_u64()?).ok();
    let rect = Rect {
        x: n("x")?,
        y: n("y")?,
        width: n("width")?,
        height: n("height")?,
    };
    rect.valid().then_some(rect)
}

/// One history per panel. Persist successfully before recording the edit.
#[derive(Clone)]
pub struct Layout {
    current: Value,
    undo: Vec<Value>,
    redo: Vec<Value>,
}
impl Layout {
    /// A missing or blank panel has never been used. An unreadable panel is an error.
    pub fn read(root: &Path, panel: u8) -> io::Result<Option<Self>> {
        if !(1..=5).contains(&panel) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Invalid panel number",
            ));
        }
        let path = format!("workspaces/workspace-{panel}.json");
        let raw = match crate::files::file(root, Path::new(&path)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            result => fs::read_to_string(result?)?,
        };
        if raw.trim().is_empty() {
            return Ok(None);
        }
        serde_json::from_str(&raw)
            .ok()
            .and_then(Self::load)
            .map(Some)
            .ok_or_else(|| crate::files::invalid(&path))
    }

    pub fn load(doc: Value) -> Option<Self> {
        Some(Self {
            current: normalize(doc)?,
            undo: vec![],
            redo: vec![],
        })
    }
    pub fn document(&self) -> &Value {
        &self.current
    }
    pub fn place(
        &mut self,
        id: &str,
        rect: Rect,
        save: impl FnOnce(&Value) -> io::Result<()>,
    ) -> io::Result<bool> {
        if !rect.valid() {
            return Ok(false);
        }
        let mut next = self.current.clone();
        let cells = next["gridCells"].as_array_mut().unwrap();
        if cells
            .iter()
            .any(|c| c["id"] != id && rect.overlaps(geometry(c).unwrap()))
        {
            return Ok(false);
        }
        let Some(cell) = cells.iter_mut().find(|c| c["id"] == id) else {
            return Ok(false);
        };
        if geometry(cell) == Some(rect) {
            return Ok(false);
        }
        cell["x"] = rect.x.into();
        cell["y"] = rect.y.into();
        cell["width"] = rect.width.into();
        cell["height"] = rect.height.into();
        self.commit(next, save)
    }

    pub(crate) fn position_all(
        &mut self,
        positions: &[Value],
        save: impl FnOnce(&Value) -> io::Result<()>,
    ) -> io::Result<bool> {
        let invalid = || crate::files::invalid("snapshot placements");
        let mut next = self.current.clone();
        let cells = next["gridCells"].as_array_mut().unwrap();
        if positions.len() != cells.len() {
            return Err(invalid());
        }
        for (index, (cell, position)) in cells.iter_mut().zip(positions).enumerate() {
            let rect = geometry(position).ok_or_else(invalid)?;
            if position["id"] != cell["id"]
                || positions[..index]
                    .iter()
                    .any(|prior| geometry(prior).is_none_or(|other| rect.overlaps(other)))
            {
                return Err(invalid());
            }
            for key in ["x", "y", "width", "height"] {
                cell[key] = position[key].clone();
            }
        }
        self.commit(next, save)
    }

    fn commit(
        &mut self,
        next: Value,
        save: impl FnOnce(&Value) -> io::Result<()>,
    ) -> io::Result<bool> {
        if next == self.current {
            return Ok(false);
        }
        save(&next)?;
        self.undo.push(std::mem::replace(&mut self.current, next));
        self.redo.clear();
        Ok(true)
    }
    pub fn undo(&mut self, save: impl FnOnce(&Value) -> io::Result<()>) -> io::Result<bool> {
        Self::restore(&mut self.current, &mut self.undo, &mut self.redo, save)
    }
    pub fn redo(&mut self, save: impl FnOnce(&Value) -> io::Result<()>) -> io::Result<bool> {
        Self::restore(&mut self.current, &mut self.redo, &mut self.undo, save)
    }
    fn restore(
        current: &mut Value,
        from: &mut Vec<Value>,
        to: &mut Vec<Value>,
        save: impl FnOnce(&Value) -> io::Result<()>,
    ) -> io::Result<bool> {
        let Some(next) = from.last() else {
            return Ok(false);
        };
        save(next)?;
        to.push(std::mem::replace(current, from.pop().unwrap()));
        Ok(true)
    }
}
