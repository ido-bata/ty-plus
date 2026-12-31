//! Layout edits are stored independently of the After Effects undo stack.
mod grid;
pub mod toolbar;
mod transfer;
use crate::{
    catalog::{key, Catalog},
    files,
    layout::{geometry, Layout, Rect},
    lock,
};
pub use grid::Grid;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    io,
    path::{Path, PathBuf},
};

pub enum Change {
    Place { id: String, rect: Rect },
    AddWidget { id: String },
    CreateWidget(Widget),
    MoveTo { id: String, panel: u8 },
    Detach { id: String },
    Undo,
    Redo,
    SaveSnapshot,
    RestoreSnapshot,
    ClearSnapshot,
}

#[derive(Clone, Copy)]
pub enum Widget {
    Info,
    Easing,
    Align,
    Anchor,
    Quick,
    Search,
    Lock,
    Folders,
}

impl Widget {
    pub const ALL: [Self; 8] = [
        Self::Info,
        Self::Easing,
        Self::Align,
        Self::Anchor,
        Self::Quick,
        Self::Search,
        Self::Lock,
        Self::Folders,
    ];

    pub fn kind(self) -> &'static str {
        match self {
            Self::Info => "info",
            Self::Easing => "easing",
            Self::Align => "align",
            Self::Anchor => "anchor-point",
            Self::Quick => "quick-actions",
            Self::Search => "search",
            Self::Lock => "layout-lock",
            Self::Folders => "directory-browser",
        }
    }
}

#[derive(Clone)]
pub struct Board {
    grid: Grid,
    root: PathBuf,
    panel: u8,
    layout: Layout,
    original: Value,
    source: Value,
    snapshot: Option<Value>,
    widgets: BTreeMap<String, String>,
    available_widgets: BTreeMap<String, Value>,
    references: BTreeMap<String, String>,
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

pub(crate) fn load_snapshot(root: &Path, panel: u8) -> io::Result<Value> {
    let snapshot = files::document(root, &snapshot_name(panel))?;
    let rows = snapshot["positions"]
        .as_array()
        .ok_or_else(|| files::invalid("snapshot data"))?;
    if snapshot["version"] != 1
        || snapshot["panel"] != panel
        || snapshot.as_object().is_none_or(|fields| {
            fields.keys().any(|name| {
                !matches!(
                    name.as_str(),
                    "version" | "panel" | "positions" | "generation" | "roster" | "cleared"
                )
            })
        })
        || snapshot.get("generation").is_some_and(|v| !v.is_u64())
        || snapshot
            .get("cleared")
            .is_some_and(|v| v != true || !rows.is_empty())
        || rows.iter().any(|row| {
            !row["id"].is_string()
                || geometry(row).is_none()
                || row.as_object().is_none_or(|fields| fields.len() != 5)
        })
    {
        return Err(files::invalid("snapshot format"));
    }
    let mut layout = json!({"gridCells":rows});
    if !snapshot["roster"].is_null() {
        layout["presetLayoutRoster"] = snapshot["roster"].clone();
    }
    Layout::load(layout).ok_or_else(|| files::invalid("snapshot roster"))?;
    Ok(snapshot)
}

fn check_snapshot(root: &Path, panel: u8, expected: Option<&Value>) -> io::Result<()> {
    match load_snapshot(root, panel) {
        Ok(value) if expected == Some(&value) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound && expected.is_none() => Ok(()),
        _ => Err(files::invalid(
            "snapshot changed or unsupported; check it before continuing",
        )),
    }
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
        Self::from_source(root, panel, source).map(Some)
    }

    pub fn read_or_empty(root: &Path, panel: u8) -> io::Result<Self> {
        match Self::read(root, panel)? {
            Some(board) => Ok(board),
            None => Self::from_source(root, panel, json!({"gridCells": []})),
        }
    }

    fn from_source(root: &Path, panel: u8, source: Value) -> io::Result<Self> {
        let catalog = Catalog::read(root, false)?;
        Self::from_catalog(root, panel, source, &catalog)
    }

    fn from_catalog(root: &Path, panel: u8, source: Value, catalog: &Catalog) -> io::Result<Self> {
        let path = name(panel)?;
        transfer::generation(&source)?;
        if source.get("version").is_some_and(|v| v != 1 && v != 2) {
            return Err(files::invalid("layout version"));
        }
        let layout = Layout::load(source.clone()).ok_or_else(|| files::invalid(&path))?;
        let references = catalog
            .placements(&layout)?
            .into_iter()
            .map(|(cell, id)| (cell["id"].as_str().unwrap().to_owned(), id.to_owned()))
            .collect();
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
        Ok(Self {
            grid: Grid::read(root)?,
            root: files::root(root)?,
            panel,
            snapshot: load_snapshot(root, panel).ok(),
            widgets,
            available_widgets: catalog
                .widgets()
                .map(|(id, record)| (id.into(), record.clone()))
                .collect(),
            references,
            layout,
            original: source.clone(),
            source,
        })
    }

    pub fn panel(&self) -> u8 {
        self.panel
    }

    pub fn available_widgets(&self) -> impl Iterator<Item = (&str, &str)> {
        self.available_widgets
            .iter()
            .filter_map(|(id, record)| Some((id.as_str(), record["type"].as_str()?)))
    }

    pub fn has_widget(&self, id: &str) -> bool {
        self.widgets
            .keys()
            .any(|placement| key(placement).ok() == Some(id))
    }

    pub fn grid(&self) -> Grid {
        self.grid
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

    /// A roster cell identifies an instance, not the preset it opens.
    /// Groups are addressed directly. Widgets have no library entry.
    pub fn registration<'a>(&'a self, placement: &'a str) -> Option<&'a str> {
        if self.widgets.contains_key(placement) {
            return None;
        }
        self.references
            .get(placement)
            .map(String::as_str)
            .or_else(|| key(placement).ok())
    }

    pub fn same_source(&self, other: &Self) -> bool {
        self.root == other.root
            && self.panel == other.panel
            && self.grid == other.grid
            && self.source == other.source
            && self.widgets == other.widgets
            && self.available_widgets == other.available_widgets
            && self.references == other.references
    }

    pub fn same_snapshot(&self, other: &Self) -> bool {
        self.snapshot == other.snapshot
    }

    pub fn edit(
        &mut self,
        root: &Path,
        change: Change,
        active: impl FnOnce() -> bool,
    ) -> io::Result<bool> {
        if files::root(root)? != self.root {
            return Err(files::invalid("workspace changed; reload before editing"));
        }
        match &change {
            Change::MoveTo { id, panel } => return self.transfer(root, id, Some(*panel), active),
            Change::Detach { id } => return self.transfer(root, id, None, active),
            Change::AddWidget { id } => {
                return self.add_widget(root, transfer::WidgetRequest::Existing(id), active)
            }
            Change::CreateWidget(kind) => {
                return self.add_widget(root, transfer::WidgetRequest::New(*kind), active)
            }
            _ => (),
        }
        let path = name(self.panel)?;
        let panel = self.panel;
        let generation = transfer::generation(&self.source)?;
        if matches!(change, Change::SaveSnapshot | Change::ClearSnapshot) {
            let clear = matches!(change, Change::ClearSnapshot);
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
                // The empty marker uses the same atomic publication as Save. Never
                // unlink an unrecognized snapshot or touch another panel's file.
                let record = if clear {
                    json!({"version":1,"panel":panel,"positions":[],"cleared":true})
                } else {
                    json!({"version":1,"panel":panel,"positions":positions,
                        "generation":generation,
                        "roster":self.layout.document()["presetLayoutRoster"]})
                };
                check_snapshot(root, panel, self.snapshot.as_ref())?;
                if self.snapshot.as_ref() == Some(&record) || (clear && self.snapshot.is_none()) {
                    return Ok(false);
                }
                if self.snapshot.is_some()
                    && files::metadata(&root.join(snapshot_name(panel)))?
                        .permissions()
                        .readonly()
                {
                    return Err(files::invalid("read-only snapshot"));
                }
                let mut stage = tempfile::NamedTempFile::new_in(root)?;
                serde_json::to_writer(&mut stage, &record)?;
                stage.as_file().sync_all()?;
                if !active() {
                    return Err(files::invalid("panel closed"));
                }
                check_snapshot(root, panel, self.snapshot.as_ref())?;
                if files::document(root, &path)? != self.source {
                    return Err(files::invalid("layout changed; reload before saving"));
                }
                stage
                    .persist(root.join(snapshot_name(panel)))
                    .map_err(|e| e.error)?;
                self.snapshot = Some(record);
                Ok(true)
            });
        }
        let snapshot = if matches!(change, Change::RestoreSnapshot) {
            check_snapshot(root, panel, self.snapshot.as_ref())?;
            self.snapshot.clone()
        } else {
            None
        };
        let save = |next: &Value| {
            let committed = lock::snapshot(root, || {
                if files::document(root, &path)? != self.source {
                    return Err(files::invalid("layout changed; reload before editing"));
                }
                if let Some(expected) = &snapshot {
                    if load_snapshot(root, panel)? != *expected {
                        return Err(files::invalid("snapshot changed; reload before restoring"));
                    }
                }
                let layout = Layout::load(next.clone()).ok_or_else(|| files::invalid(&path))?;
                Catalog::read(root, false)?.placements(&layout)?;
                let output = project(&self.original, next)?;
                let target = files::file(root, Path::new(&path))?;
                if files::metadata(&target)?.permissions().readonly() {
                    return Err(files::invalid("read-only panel"));
                }
                let mut stage = tempfile::NamedTempFile::new_in(target.parent().unwrap())?;
                serde_json::to_writer(&mut stage, &output)?;
                stage.as_file().sync_all()?;
                if !active() {
                    return Err(files::invalid("panel closed"));
                }
                if files::document(root, &path)? != self.source {
                    return Err(files::invalid("layout changed; reload before editing"));
                }
                if snapshot.is_some() {
                    check_snapshot(root, panel, snapshot.as_ref())?;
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
            Change::SaveSnapshot
            | Change::ClearSnapshot
            | Change::MoveTo { .. }
            | Change::AddWidget { .. }
            | Change::CreateWidget(_)
            | Change::Detach { .. } => unreachable!(),
            Change::RestoreSnapshot => {
                let snapshot = snapshot
                    .as_ref()
                    .ok_or_else(|| files::invalid("snapshot"))?;
                if snapshot["cleared"] == true {
                    return Ok(false);
                }
                if snapshot["generation"].as_u64().unwrap_or_default() != generation
                    || snapshot["roster"] != self.layout.document()["presetLayoutRoster"]
                {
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
    fn creating_a_missing_kind_preserves_the_legacy_widget_record() {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
        fs::create_dir_all(&scratch).unwrap();
        let dir = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
        let root = crate::migration::create(dir.path()).unwrap();
        let legacy = json!({"id":"legacy","type":"info","param":{"color":"blue"}});
        fs::write(root.join(crate::catalog::WIDGETS), legacy.to_string()).unwrap();
        let mut board = Board::read_or_empty(&root, 1).unwrap();
        assert!(board
            .edit(&root, Change::CreateWidget(Widget::Easing), || root
                .is_dir())
            .unwrap());
        assert!(board
            .edit(&root, Change::CreateWidget(Widget::Easing), || root
                .is_dir())
            .is_err());
        let catalog = files::document(&root, crate::catalog::WIDGETS).unwrap();
        assert_eq!(catalog["widgets"][0], legacy);
        assert_eq!(catalog["widgets"][1]["type"], "easing");
        assert_eq!(
            Board::read(&root, 1).unwrap().unwrap().widgets()[0].1,
            "easing"
        );
    }

    #[test]
    fn widget_membership_persists_at_the_bottom_and_rejects_stale_or_duplicate_additions() {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
        fs::create_dir_all(&scratch).unwrap();
        let dir = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
        let root = crate::migration::create(dir.path()).unwrap();
        let mut board = Board::read_or_empty(&root, 1).unwrap();
        assert!(board
            .edit(&root, Change::CreateWidget(Widget::Info), || false)
            .is_err());
        assert!(Board::read(&root, 1).unwrap().is_none());
        assert!(Board::read_or_empty(&root, 1)
            .unwrap()
            .available_widgets()
            .next()
            .is_none());
        assert!(board
            .edit(&root, Change::CreateWidget(Widget::Info), || root.is_dir())
            .unwrap());
        let info = board.available_widgets().next().unwrap().0.to_owned();
        let info_tile = format!("wsi:{info}");
        let add = || Change::AddWidget { id: info.clone() };
        let mut board = Board::read(&root, 1).unwrap().unwrap();
        assert_eq!(board.widgets(), [(info_tile.as_str(), "info")]);
        assert!(board.edit(&root, add(), || root.is_dir()).is_err());

        let path = root.join(crate::catalog::WIDGETS);
        let mut catalog = files::document(&root, crate::catalog::WIDGETS).unwrap();
        catalog["widgets"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"curve","type":"easing"}));
        fs::write(&path, catalog.to_string()).unwrap();
        let mut board = Board::read(&root, 1).unwrap().unwrap();
        let add_easing = || Change::AddWidget { id: "curve".into() };
        let mut stale = board.clone();
        assert!(board.edit(&root, add_easing(), || root.is_dir()).unwrap());
        assert!(stale.edit(&root, add_easing(), || root.is_dir()).is_err());
        let mut other = Board::read_or_empty(&root, 2).unwrap();
        catalog["widgets"][0]["type"] = json!("align");
        fs::write(&path, catalog.to_string()).unwrap();
        assert!(other.edit(&root, add(), || root.is_dir()).is_err());
        assert!(Board::read(&root, 2).unwrap().is_none());
        let reread = Board::read(&root, 1).unwrap().unwrap();
        assert_eq!(
            reread.widgets(),
            [(info_tile.as_str(), "align"), ("wsi:curve", "easing")]
        );
        assert!(reread.cells().any(|(id, rect)| id == "wsi:curve"
            && rect
                == Rect {
                    x: 0,
                    y: 1,
                    width: 1,
                    height: 1
                }));
        assert_eq!(transfer::generation(&reread.source).unwrap(), 2);
    }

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
                .edit(&root, Change::ClearSnapshot, visible)
                .is_err());
            assert!(restarted
                .edit(&root, Change::SaveSnapshot, visible)
                .is_err());
            assert_eq!(fs::read_to_string(&saved).unwrap(), doc.to_string());
            assert!(restarted.same_source(&Board::read(&root, panel).unwrap().unwrap()));
        }
    }
}
