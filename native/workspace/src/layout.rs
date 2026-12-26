use serde_json::Value;
use std::{collections::HashSet, io};

#[derive(Clone, Copy, Debug, PartialEq)]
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
    fn overlaps(self, b: Self) -> bool {
        self.x < b.x + b.width
            && b.x < self.x + self.width
            && self.y < b.y + b.height
            && b.y < self.y + self.height
    }
}

pub(crate) fn valid_layout(doc: &Value) -> bool {
    let Some(cells) = doc["gridCells"].as_array() else {
        return false;
    };
    let mut ids = HashSet::new();
    for cell in cells {
        let Some(id) = cell["id"].as_str() else {
            return false;
        };
        if id.is_empty() || !ids.insert(id) || geometry(cell).is_none() {
            return false;
        }
    }
    true
}

fn geometry(cell: &Value) -> Option<Rect> {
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
pub struct Layout {
    current: Value,
    undo: Vec<Value>,
    redo: Vec<Value>,
}
impl Layout {
    pub fn load(doc: Value) -> Option<Self> {
        valid_layout(&doc).then_some(Self {
            current: doc,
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
