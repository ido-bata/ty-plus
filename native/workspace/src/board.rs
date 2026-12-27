//! Layout edits are stored independently of the After Effects undo stack.
use crate::{
    catalog::Catalog,
    files,
    layout::{geometry, Layout, Rect},
    lock,
};
use serde_json::{json, Value};
use std::{collections::BTreeMap, io, path::Path};

pub enum Change {
    Place { id: String, rect: Rect },
    Undo,
    Redo,
    SaveSnapshot,
    RestoreSnapshot,
}

#[derive(Clone)]
pub struct Board {
    panel: u8,
    layout: Layout,
    original: Value,
    source: Value,
    widgets: BTreeMap<String, String>,
}

// Project edited coordinates back onto the initial raw cells. Undo restores even
// fractional legacy coordinates, original IDs and unrecognized cell properties.
fn project(original: &Value, next: &Value) -> io::Result<Value> {
    let error = || files::invalid("layout history");
    let baseline = Layout::load(original.clone()).ok_or_else(error)?;
    let initial = baseline.document()["gridCells"]
        .as_array()
        .ok_or_else(error)?;
    let cells = next["gridCells"].as_array().ok_or_else(error)?;
    if initial.len() != cells.len() {
        return Err(error());
    }
    let mut output = original.clone();
    let array = if output.is_array() {
        &mut output
    } else if output.get("items").is_some() {
        &mut output["items"]
    } else {
        &mut output["gridCells"]
    };
    for ((raw, before), after) in array
        .as_array_mut()
        .ok_or_else(error)?
        .iter_mut()
        .zip(initial)
        .zip(cells)
    {
        if before["id"] != after["id"] {
            return Err(error());
        }
        for key in ["x", "y", "width", "height"] {
            if before[key] != after[key] {
                raw[key] = after[key].clone();
            }
        }
    }
    Ok(output)
}

fn name(panel: u8) -> io::Result<String> {
    if !(1..=5).contains(&panel) {
        return Err(files::invalid("panel number"));
    }
    Ok(format!("workspaces/workspace-{panel}.json"))
}

fn snapshot_name(panel: u8) -> String {
    format!(".ty-plus-layout-{panel}.json")
}

fn load_snapshot(root: &Path, panel: u8) -> io::Result<Value> {
    let snapshot = files::document(root, &snapshot_name(panel))?;
    let rows = snapshot["positions"]
        .as_array()
        .ok_or_else(|| files::invalid("snapshot data"))?;
    if snapshot["version"] != 1
        || snapshot["panel"] != panel
        || rows
            .iter()
            .any(|row| !row["id"].is_string() || geometry(row).is_none())
    {
        return Err(files::invalid("snapshot format"));
    }
    Ok(snapshot)
}

impl Board {
    pub fn read(root: &Path, panel: u8) -> io::Result<Option<Self>> {
        let path = name(panel)?;
        let data = match files::file(root, Path::new(&path)) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            result => std::fs::read_to_string(result?)?,
        };
        if data.trim().is_empty() {
            return Ok(None);
        }
        let source: Value = serde_json::from_str(&data).map_err(|_| files::invalid(&path))?;
        if source.get("version").is_some_and(|v| v != 1 && v != 2) {
            return Err(files::invalid("layout version"));
        }
        let layout = Layout::load(source.clone()).ok_or_else(|| files::invalid(&path))?;
        let catalog = Catalog::read(root, false)?;
        catalog.placements(&layout)?;
        let widgets = layout.document()["gridCells"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|cell| {
                Some((
                    cell["id"].as_str()?.to_owned(),
                    catalog.widget(cell)?.to_owned(),
                ))
            })
            .collect();
        Ok(Some(Self {
            panel,
            widgets,
            layout,
            original: source.clone(),
            source,
        }))
    }

    pub fn cells(&self) -> impl Iterator<Item = (&str, Rect)> {
        self.layout.document()["gridCells"]
            .as_array()
            .unwrap()
            .iter()
            .map(|cell| (cell["id"].as_str().unwrap(), geometry(cell).unwrap()))
    }

    pub fn widgets(&self) -> Vec<(&str, &str)> {
        let mut items = self
            .cells()
            .filter_map(|(id, rect)| Some(((rect.y, rect.x, id), self.widgets.get(id)?.as_str())))
            .collect::<Vec<_>>();
        items.sort_unstable_by_key(|entry| entry.0);
        items
            .into_iter()
            .map(|((_, _, id), kind)| (id, kind))
            .collect()
    }

    pub fn same_source(&self, other: &Self) -> bool {
        self.panel == other.panel && self.source == other.source && self.widgets == other.widgets
    }

    pub fn edit(
        &mut self,
        root: &Path,
        change: Change,
        active: impl FnOnce() -> bool,
    ) -> io::Result<bool> {
        let path = name(self.panel)?;
        let panel = self.panel;
        if matches!(change, Change::SaveSnapshot) {
            return lock::snapshot(root, || {
                if files::document(root, &path)? != self.source {
                    return Err(files::invalid("layout changed; reload before saving"));
                }
                let positions = self
                    .cells()
                    .map(|(id, r)| {
                        json!({
                            "id":id,"x":r.x,"y":r.y,"width":r.width,"height":r.height
                        })
                    })
                    .collect::<Vec<_>>();
                let record = json!({"version":1,"panel":panel,"positions":positions,
                    "roster":self.layout.document()["presetLayoutRoster"]});
                match load_snapshot(root, panel) {
                    Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                    Ok(previous) if previous == record => return Ok(false),
                    other => {
                        other?;
                    }
                }
                let mut stage = tempfile::NamedTempFile::new_in(root)?;
                serde_json::to_writer(&mut stage, &record)?;
                stage.as_file().sync_all()?;
                if !active() {
                    return Err(files::invalid("panel closed"));
                }
                stage
                    .persist(root.join(snapshot_name(panel)))
                    .map_err(|e| e.error)?;
                Ok(true)
            });
        }
        let save = |next: &Value| {
            let committed = lock::snapshot(root, || {
                if files::document(root, &path)? != self.source {
                    return Err(files::invalid("layout changed; reload before editing"));
                }
                let layout = Layout::load(next.clone()).ok_or_else(|| files::invalid(&path))?;
                Catalog::read(root, false)?.placements(&layout)?;
                let output = project(&self.original, next)?;
                let target = files::file(root, Path::new(&path))?;
                let mut stage = tempfile::NamedTempFile::new_in(target.parent().unwrap())?;
                serde_json::to_writer(&mut stage, &output)?;
                stage.as_file().sync_all()?;
                if !active() {
                    return Err(files::invalid("panel closed"));
                }
                stage.persist(&target).map_err(|error| error.error)?;
                Ok(output)
            })?;
            self.source = committed;
            Ok(())
        };
        match change {
            Change::Place { id, rect } => self.layout.place(&id, rect, save),
            Change::Undo => self.layout.undo(save),
            Change::Redo => self.layout.redo(save),
            Change::SaveSnapshot => unreachable!(),
            Change::RestoreSnapshot => {
                let snapshot = load_snapshot(root, panel)?;
                if snapshot["roster"] != self.layout.document()["presetLayoutRoster"] {
                    return Err(files::invalid("placements changed since snapshot"));
                }
                self.layout
                    .position_all(snapshot["positions"].as_array().unwrap(), save)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;

    #[test]
    fn each_panel_owns_its_history_and_stale_or_hidden_edits_never_overwrite() {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
        fs::create_dir_all(&scratch).unwrap();
        let temp = tempfile::tempdir_in(scratch).unwrap();
        let root = crate::migration::create(temp.path()).unwrap();
        fs::write(
            root.join("widgets/widgets.json"),
            r#"{"version":1,"widgets":[{"id":"w","type":"align"},{"id":"b","type":"easing"}]}"#,
        )
        .unwrap();
        assert!(Board::read(&root, 6).is_err());
        let place = |x| Change::Place {
            id: "w".into(),
            rect: Rect {
                x,
                y: 0,
                width: 2,
                height: 2,
            },
        };
        for panel in 1..=5 {
            let path = root.join(name(panel).unwrap());
            let cells = json!([{"id":" w ","x":0.125,"y":0,"width":1,"height":1,"color":"red"},
                {"id":"b","x":10.25,"y":0,"width":1,"height":1}]);
            let doc = match panel {
                1 => cells,
                2 => json!({"version":2,"items":cells,"value":false}),
                _ => json!({"gridCells":cells,"extra":true}),
            };
            fs::write(&path, doc.to_string()).unwrap();
            let mut board = Board::read(&root, panel).unwrap().unwrap();
            assert_eq!(board.widgets(), vec![("w", "align"), ("b", "easing")]);
            let mut stale = Board::read(&root, panel).unwrap().unwrap();
            let open = std::cell::Cell::new(true);
            let visible = || open.get();
            assert!(!board.edit(&root, place(9), visible).unwrap());
            open.set(false);
            assert!(board.edit(&root, place(4), visible).is_err());
            assert_eq!(files::document(&root, &name(panel).unwrap()).unwrap(), doc);
            open.set(true);
            assert!(board.edit(&root, place(panel.into()), visible).unwrap());
            assert!(stale.edit(&root, place(6), visible).is_err());
            assert!(board.edit(&root, Change::Undo, visible).unwrap());
            assert_eq!(files::document(&root, &name(panel).unwrap()).unwrap(), doc);
            assert!(board.edit(&root, Change::Redo, visible).unwrap());
            assert!(board.same_source(&Board::read(&root, panel).unwrap().unwrap()));
            assert!(board.edit(&root, place(12), visible).unwrap());
            assert_eq!(board.widgets(), vec![("b", "easing"), ("w", "align")]);
            assert!(board.edit(&root, Change::Undo, visible).unwrap());
        }
        for panel in 1..=5 {
            let mut board = Board::read(&root, panel).unwrap().unwrap();
            assert_eq!(board.cells().next().unwrap().1.x, u32::from(panel));
            let open = std::cell::Cell::new(true);
            let visible = || open.get();
            assert!(board.edit(&root, Change::SaveSnapshot, visible).unwrap());
            assert!(board.edit(&root, place(14), visible).unwrap());
            let mut restarted = Board::read(&root, panel).unwrap().unwrap();
            open.set(false);
            assert!(restarted
                .edit(&root, Change::RestoreSnapshot, visible)
                .is_err());
            open.set(true);
            assert!(restarted
                .edit(&root, Change::RestoreSnapshot, visible)
                .unwrap());
            assert_eq!(restarted.cells().next().unwrap().1.x, u32::from(panel));
            assert!(restarted.edit(&root, Change::Undo, visible).unwrap());
            assert_eq!(restarted.cells().next().unwrap().1.x, 14);
            let saved = root.join(snapshot_name(panel));
            let mut doc: Value = serde_json::from_slice(&fs::read(&saved).unwrap()).unwrap();
            doc["positions"][0]["id"] = json!("removed");
            fs::write(&saved, doc.to_string()).unwrap();
            assert!(restarted
                .edit(&root, Change::RestoreSnapshot, visible)
                .is_err());
            doc["version"] = json!(99);
            fs::write(&saved, doc.to_string()).unwrap();
            assert!(restarted
                .edit(&root, Change::SaveSnapshot, visible)
                .is_err());
            assert_eq!(fs::read_to_string(&saved).unwrap(), doc.to_string());
            assert!(restarted.same_source(&Board::read(&root, panel).unwrap().unwrap()));
        }
    }
}
