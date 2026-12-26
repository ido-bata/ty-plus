use serde::Deserialize;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

#[derive(Deserialize, Clone)]
pub struct Tile {
    pub id: String,
    pub title: String,
    #[serde(rename = "filePath", default)]
    pub path: Option<PathBuf>,
}
#[derive(Deserialize)]
struct Catalog {
    presets: Vec<Tile>,
}
#[derive(Deserialize)]
struct Cell {
    id: String,
    x: u32,
    y: u32,
}
#[derive(Deserialize)]
struct Layout {
    #[serde(rename = "gridCells")]
    cells: Vec<Cell>,
}

fn decode(catalog: &str, layout: &str) -> Result<Vec<Tile>, String> {
    let data: Catalog = serde_json::from_str(catalog).map_err(|_| "Check presets.json.")?;
    let mut grid: Layout = serde_json::from_str(layout).map_err(|_| "Check workspace-1.json.")?;
    let mut records = HashMap::new();
    for tile in data.presets {
        if records.insert(tile.id.clone(), tile).is_some() {
            return Err("Duplicate preset ID.".into());
        }
    }
    grid.cells.sort_by_key(|cell| (cell.y, cell.x));
    Ok(grid
        .cells
        .into_iter()
        .filter_map(|cell| records.get(&cell.id).cloned())
        .collect())
}

pub fn load(root: &Path) -> Result<Vec<Tile>, String> {
    let read = |file: &str| {
        fs::read_to_string(root.join(file)).map_err(|_| format!("Check {file} and reload."))
    };
    decode(
        &read("presets/presets.json")?,
        &read("workspaces/workspace-1.json")?,
    )
}

pub fn resolve(root: &Path, tile: &Tile) -> Result<String, String> {
    let path = tile.path.as_ref().ok_or("Choose an animation preset.")?;
    let root = root
        .canonicalize()
        .map_err(|_| "Check the workspace folder.")?;
    let file = root
        .join(path)
        .canonicalize()
        .map_err(|_| "Restore the missing preset and retry.")?;
    if !file.starts_with(root)
        || !file.is_file()
        || !file
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("ffx"))
    {
        return Err("Choose an .ffx inside the test workspace.".into());
    }
    file.into_os_string()
        .into_string()
        .map_err(|_| "Check the preset path.".into())
}

#[derive(Default)]
pub struct Activation(Option<usize>);
impl Activation {
    pub fn input(&mut self, index: usize, double_click: bool) {
        if double_click && self.0.is_none() {
            self.0 = Some(index)
        }
    }
    pub fn take(&mut self) -> Option<usize> {
        self.0.take()
    }
}

#[test]
fn layout_uses_position_and_preserves_names() {
    let catalog =
        r#"{"presets":[{"id":"a","title":"A"},{"id":"b","title":"日本語","filePath":"b.ffx"}]}"#;
    let tiles = decode(
        catalog,
        r#"{"gridCells":[{"id":"a","x":1,"y":0},{"id":"b","x":0,"y":0}]}"#,
    )
    .unwrap();
    assert_eq!(tiles[0].title, "日本語");
    assert!(resolve(Path::new("."), &tiles[0]).is_err());
    assert!(decode(catalog, "{}").is_err());
    assert!(decode("{}", "{}").is_err());
}
#[test]
fn consume_once() {
    let mut activation = Activation::default();
    activation.input(1, false);
    assert_eq!(activation.take(), None);
    activation.input(2, true);
    activation.input(2, true);
    assert_eq!(activation.take(), Some(2));
    assert_eq!(activation.take(), None);
}

#[test]
fn resolve_only_existing_workspace_animations() {
    let dir = Path::new("target").join(format!("fixture-{}", std::process::id()));
    fs::create_dir_all(dir.join("presets")).unwrap();
    fs::create_dir_all(dir.join("workspaces")).unwrap();
    fs::write(
        dir.join("presets/presets.json"),
        r#"{"presets":[{"id":"p","title":"Title","filePath":"local.ffx"}]}"#,
    )
    .unwrap();
    fs::write(
        dir.join("workspaces/workspace-1.json"),
        r#"{"gridCells":[{"id":"p","x":0,"y":0}]}"#,
    )
    .unwrap();
    let mut tile = load(&dir).unwrap().remove(0);
    assert!(resolve(&dir, &tile).is_err());
    fs::write(dir.join("local.ffx"), b"fixture").unwrap();
    assert!(resolve(&dir, &tile).unwrap().ends_with("local.ffx"));
    tile.path = Some("presets/presets.json".into());
    assert!(resolve(&dir, &tile).is_err());
    fs::remove_dir_all(dir).unwrap();
}
