//! Change membership independently of the position-only undo stack.
mod publish;
mod settings;
#[cfg(test)]
mod tests;

use super::{name, Board, Rect};
use crate::{catalog::key, files::invalid, library::Visibility, lock};
use publish::Document;
use serde_json::{json, Value};
use std::{io, path::Path};

const GENERATION: &str = "nativePlacementGeneration";

pub(super) fn generation(doc: &Value) -> io::Result<u64> {
    doc.get(GENERATION).map_or(Ok(0), |v| {
        v.as_u64().ok_or_else(|| invalid("placement generation"))
    })
}

// CEP also accepts this object form for old bare arrays. Retain every raw
// cell, including the fractional coordinates that the editor rounds for display.
fn advance(doc: &mut Value) -> io::Result<u64> {
    if doc.is_array() {
        *doc = json!({"gridCells":doc.take()});
    }
    let next = generation(doc)?
        .checked_add(1)
        .ok_or_else(|| invalid("placement generation"))?;
    doc[GENERATION] = next.into();
    Ok(next)
}

fn cells(doc: &mut Value) -> io::Result<&mut Vec<Value>> {
    let field = if doc.get("items").is_some() {
        "items"
    } else {
        "gridCells"
    };
    doc.get_mut(field)
        .and_then(Value::as_array_mut)
        .ok_or_else(|| invalid("layout cells"))
}

struct Tile {
    original: String,
    id: String,
    registration: Option<String>,
    last: bool,
    cell: Value,
    binding: Option<Value>,
    rect: Rect,
}

impl Tile {
    fn take(board: &Board, doc: &mut Value, id: &str) -> io::Result<Self> {
        let (index, (_, rect)) = board
            .cells()
            .enumerate()
            .find(|(_, (k, _))| *k == id)
            .ok_or_else(|| invalid("selected placement"))?;
        let registration = board.registration(id);
        let local = key(id)?;
        if board
            .cells()
            .any(|(other, _)| other != id && key(other).ok() == Some(local))
        {
            return Err(invalid("ambiguous legacy placement ID"));
        }
        let last = !board
            .cells()
            .any(|(other, _)| other != id && board.registration(other) == registration);
        advance(doc)?;
        let cell = cells(doc)?.remove(index);
        let binding = doc
            .get_mut("presetLayoutRoster")
            .and_then(Value::as_array_mut)
            .and_then(|rows| {
                let index = rows
                    .iter()
                    .position(|row| row["placementId"].as_str().map(str::trim) == Some(id))?;
                Some(rows.remove(index))
            });
        Ok(Self {
            original: id.to_owned(),
            id: id.to_owned(),
            registration: registration.map(str::to_owned),
            last,
            cell,
            binding,
            rect,
        })
    }

    fn insert(&mut self, board: &Board, doc: &mut Value, preset: bool) -> io::Result<()> {
        let revision = advance(doc)?;
        let conflicts = |id: &str| {
            board
                .cells()
                .any(|(other, _)| key(other).ok() == key(id).ok())
        };
        if conflicts(&self.id) {
            if !preset {
                return Err(invalid("widget or group already on destination panel"));
            }
            // Only a preset can acquire a fresh placement ID: its separate
            // roster entry continues to point at the original registration.
            self.id = (0..=board.cells().count())
                .map(|counter| format!("moved-{}-{revision}-{counter}", board.panel))
                .find(|candidate| !conflicts(candidate))
                .ok_or_else(|| invalid("placement ID"))?;
            self.cell["id"] = json!(self.id);
            let binding = self
                .binding
                .get_or_insert_with(|| json!({"presetRefId":self.registration}));
            binding["placementId"] = json!(self.id);
        }
        let r = self.rect;
        if board.cells().any(|(_, b)| r.overlaps(b)) {
            let bottom = board
                .cells()
                .map(|(_, b)| b.y + b.height)
                .max()
                .unwrap_or_default();
            bottom
                .checked_add(r.height)
                .ok_or_else(|| invalid("full destination panel"))?;
            self.rect.y = bottom;
            self.cell["y"] = json!(bottom);
        }
        cells(doc)?.push(self.cell.take());
        if let Some(row) = self.binding.take() {
            doc.as_object_mut()
                .ok_or_else(|| invalid("panel"))?
                .entry("presetLayoutRoster")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .ok_or_else(|| invalid("placement roster"))?
                .push(row);
        }
        Ok(())
    }
}

impl Board {
    pub(super) fn transfer(
        &mut self,
        root: &Path,
        id: &str,
        to: Option<u8>,
        active: impl FnOnce() -> bool,
    ) -> io::Result<bool> {
        if to == Some(self.panel) {
            return Ok(false);
        }
        let updated = lock::snapshot(root, || {
            let mut source = Document::layout(root, name(self.panel)?)?;
            let latest = Board::from_source(root, self.panel, source.value.clone())?;
            if !self.same_source(&latest) {
                return Err(invalid("layout changed; reload before moving a tile"));
            }
            let mut tile = Tile::take(self, &mut source.value, id)?;
            let next = Board::from_source(root, self.panel, source.value.clone())?;
            let mut pending = Vec::new();
            let mut empty = false;
            if let Some(panel) = to {
                let mut target = Document::layout(root, name(panel)?)?;
                empty = target.uninitialized();
                let board = Board::from_source(root, panel, target.value.clone())?;
                tile.insert(&board, &mut target.value, self.references.contains_key(id))?;
                Board::from_source(root, panel, target.value.clone())?;
                pending.push(target);
            }
            if let Some(mut app) = Document::settings(root)? {
                let before = app.value.clone();
                settings::move_tile(&mut app.value, self.panel, to, empty, &tile)?;
                if before != app.value {
                    pending.push(app);
                }
            }
            // Publish the source last. Interruption can leave a duplicate, but
            // cannot strand the only copy in an unpublished temporary file.
            pending.push(source);
            publish::commit(root, pending, active)?;
            Visibility::detach(&self.root, self.panel, id);
            Ok(next)
        })?;
        *self = updated;
        Ok(true)
    }
}
