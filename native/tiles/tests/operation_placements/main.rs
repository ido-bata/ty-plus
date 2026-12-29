//! Named operations share the file-backed grid with legacy presets and widgets.
mod migration;
use serde_json::{json, Value};
use std::{
    cell::Cell,
    fs,
    path::{Path, PathBuf},
};
use ty_plus_operations::{
    easing::{Curve, Handle},
    motion::Motion,
    Definition,
};
use ty_plus_tiles::{
    library::{self, Edit, Entry, New, Parameters, Recipe},
    load_ffx,
    reuse::{self, Origin},
    workspace::{Board, Change, Rect},
    Panel,
};

const LIBRARY: &str = ".ty-plus-library.json";
const PANEL: &str = "workspaces/workspace-1.json";
const SETTINGS: &str = "settings/app.json";

fn fixture() -> (tempfile::TempDir, PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1141");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = ty_plus_workspace::migration::create(run.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    fs::write(root.join("assets/workspace/saved.ffx"), b"fixture").unwrap();
    write(
        &root,
        "presets/presets.json",
        json!({"version":1,"presets":[
            {"id":"existing","title":"Caption","type":"preset","filePath":"assets/workspace/saved.ffx"}
        ]}),
    );
    write(
        &root,
        "widgets/widgets.json",
        json!({"version":1,"widgets":[{"id":"align","type":"align"}]}),
    );
    write(
        &root,
        PANEL,
        json!({"version":2,"items":[
        {"id":"existing","x":0,"y":0,"width":1,"height":1,"legacy":true},
        {"id":"wsi:align","x":1,"y":0,"width":1,"height":1}
    ],"keep":"opaque"}),
    );
    write(
        &root,
        SETTINGS,
        json!({"version":2,"workspace":{"workspacePanels":{
            "panel1":{"presetIds":["existing"],"panelPresetIds":["ppi:existing"],"opaque":1},
            "panel3":{"presetIds":[],"panelPresetIds":[]}
        }}}),
    );
    (run, root)
}

fn write(root: &Path, name: &str, data: Value) {
    fs::write(root.join(name), data.to_string()).unwrap();
}

fn read(root: &Path, name: &str) -> Value {
    serde_json::from_slice(&fs::read(root.join(name)).unwrap()).unwrap()
}

fn entry(root: &Path, id: &str) -> Entry {
    library::entries(root)
        .unwrap()
        .into_iter()
        .find(|e| e.id == id)
        .unwrap()
}

fn operation<T: Definition>(root: &Path, definition: T) -> String {
    library::create(
        root,
        "Caption",
        New::Recipe {
            operation: T::OPERATION.to_owned(),
            definition: String::from_utf8(definition.save().unwrap()).unwrap(),
        },
    )
    .unwrap()
}

fn place(root: &Path, id: &str, number: u8) {
    library::edit(root, &entry(root, id), Edit::Place(number)).unwrap();
}

fn board(root: &Path, number: u8) -> Board {
    Board::read(root, number).unwrap().unwrap()
}

fn placements(board: &Board, registration: &str) -> Vec<String> {
    board
        .cells()
        .filter(|(id, _)| board.registration(id) == Some(registration))
        .map(|(id, _)| id.to_owned())
        .collect()
}

fn mixed(root: &Path) -> (String, String) {
    let fade = operation(root, Motion::default());
    let curve = operation(
        root,
        Curve {
            outgoing: Handle::LINEAR,
            incoming: Handle::LINEAR,
            label: None,
        },
    );
    for panel in [1, 1, 3] {
        place(root, &fade, panel);
    }
    place(root, &curve, 1);
    (fade, curve)
}

#[test]
fn each_named_tile_has_a_real_rectangle_with_independent_history_and_one_quick_entry() {
    let (_run, root) = fixture();
    let (fade, curve) = mixed(&root);
    let mut panel = board(&root, 1);
    let ids = placements(&panel, &fade);
    assert_eq!(ids.len(), 2, "two placements must exist in the real grid");
    assert_ne!(ids[0], ids[1]);
    assert!(!ids.contains(&fade));
    assert_eq!(placements(&panel, &curve).len(), 1);
    assert_eq!(panel.cells().count(), 5);
    assert_eq!(panel.widgets().len(), 1);
    assert_eq!(load_ffx(&root, 1).unwrap().len(), 1);
    let third = placements(&board(&root, 3), &fade);
    assert_eq!(third.len(), 1);
    assert!(!ids.contains(&third[0]));
    assert_eq!(library::named_recipes(&root).unwrap().len(), 2);
    let layouts = read(&root, PANEL);
    assert_eq!(layouts["keep"], "opaque");
    assert_eq!(layouts["items"][0]["legacy"], true);
    assert_eq!(layouts["presetLayoutRoster"].as_array().unwrap().len(), 3);
    let app = read(&root, SETTINGS);
    let first = &app["workspace"]["workspacePanels"]["panel1"];
    assert_eq!(first["opaque"], 1);
    assert_eq!(first["presetIds"], json!(["existing", fade, curve]));
    assert_eq!(
        first["panelPresetIds"],
        json!(["ppi:existing", fade, curve])
    );
    let moved = Rect {
        x: 2,
        y: 3,
        width: 2,
        height: 2,
    };
    let move_one = || Change::Place {
        id: ids[0].clone(),
        rect: moved,
    };
    assert!(panel
        .edit(&root, Change::SaveSnapshot, || root.is_dir())
        .unwrap());
    assert!(panel.edit(&root, move_one(), || false).is_err());
    assert_eq!(read(&root, PANEL), layouts);
    assert!(panel.edit(&root, move_one(), || root.is_dir()).unwrap());
    let changed = read(&root, PANEL);
    assert_ne!(changed, layouts);
    assert_eq!(changed["items"][3], layouts["items"][3]);
    assert_eq!(changed["presetLayoutRoster"], layouts["presetLayoutRoster"]);
    assert!(panel.edit(&root, Change::Undo, || root.is_dir()).unwrap());
    assert_eq!(read(&root, PANEL), layouts);
    assert!(panel.edit(&root, Change::Redo, || root.is_dir()).unwrap());
    assert_eq!(read(&root, PANEL), changed);
    let mut fresh = board(&root, 1);
    assert!(fresh
        .edit(&root, Change::RestoreSnapshot, || root.is_dir())
        .unwrap());
    assert_eq!(read(&root, PANEL), layouts);
    assert_eq!(placements(&fresh, &fade), ids);
    assert_eq!(entry(&root, &fade).panels, [1, 1, 3]);
}

fn fade_from(root: &Path, panel: Option<u8>, id: &str) -> Vec<Recipe> {
    let recipes = match panel {
        Some(panel) => library::recipes(root, panel),
        None => library::named_recipes(root),
    };
    recipes
        .unwrap()
        .into_iter()
        .filter(|item| item.identity().0 == id)
        .collect()
}

#[test]
fn detaching_one_pending_preview_invalidates_only_that_placement_then_unregister_revokes_all() {
    let (_run, root) = fixture();
    let (fade, curve) = mixed(&root);
    let mut panel = board(&root, 1);
    let ids = placements(&panel, &fade);
    assert_eq!(ids.len(), 2);
    let same = fade_from(&root, Some(1), &fade);
    let elsewhere = fade_from(&root, Some(3), &fade);
    let quick = fade_from(&root, None, &fade);
    assert_eq!((same.len(), elsewhere.len(), quick.len()), (2, 1, 1));
    let mut approval = Panel::default();
    approval.set_visible(true);
    let pending = approval.begin(7u32).unwrap();
    let origin = Origin::Named(Box::new(same[0].clone()));
    assert!(panel
        .edit(&root, Change::Detach { id: ids[0].clone() }, || root
            .is_dir())
        .unwrap());
    assert!(!origin.visible());
    let calls = Cell::new(0);
    assert!(reuse::submit(Some(origin), pending, |request| {
        calls.set(calls.get() + 1);
        request.dispatch(|_| Some(7), |_| Ok(()))
    })
    .is_err());
    assert_eq!(calls.get(), 0);
    assert_eq!(placements(&panel, &fade), [ids[1].clone()]);
    assert_eq!(entry(&root, &fade).panels, [1, 3]);
    for surviving in [&same[1], &elsewhere[0], &quick[0]] {
        assert!(surviving.visible());
        assert!(matches!(surviving.parameters(), Ok(Parameters::Fade(_))));
        surviving
            .run(|| {
                calls.set(calls.get() + 1);
                Ok(())
            })
            .unwrap();
    }
    assert_eq!(calls.get(), 3);
    let current = entry(&root, &fade);
    let ticket = library::request_removal(&mut approval, &current).unwrap();
    library::confirm_removal(&root, approval.answer(&ticket, true).unwrap()).unwrap();
    for old in same.iter().chain(&elsewhere).chain(&quick) {
        assert!(!old.visible());
        assert!(old
            .run::<()>(|| panic!("revoked operation reached host"))
            .is_err());
    }
    assert!(placements(&board(&root, 1), &fade).is_empty());
    assert!(placements(&board(&root, 3), &fade).is_empty());
    assert_eq!(placements(&board(&root, 1), &curve).len(), 1);
    assert_eq!(library::named_recipes(&root).unwrap().len(), 1);
}

#[test]
fn placing_an_old_named_operation_preserves_duplicate_counts_and_exact_arguments() {
    let (_run, root) = fixture();
    let fade = operation(
        &root,
        Motion {
            interval: 17,
            ..Motion::default()
        },
    );
    let mut raw = read(&root, LIBRARY);
    raw["presets"][0]["panels"] = json!([1, 3, 1]);
    raw["presets"][0]["extension"] = json!({"keep":true});
    write(&root, LIBRARY, raw.clone());
    place(&root, &fade, 2);
    assert_eq!(placements(&board(&root, 1), &fade).len(), 2);
    assert_eq!(placements(&board(&root, 2), &fade).len(), 1);
    assert_eq!(placements(&board(&root, 3), &fade).len(), 1);
    raw["presets"][0]["panels"] = json!([]);
    assert_eq!(read(&root, LIBRARY), raw);
    assert_eq!(entry(&root, &fade).panels, [1, 1, 2, 3]);
    let before = fs::read(root.join(PANEL)).unwrap();
    for _ in 0..2 {
        let items = library::recipes(&root, 1).unwrap();
        assert_eq!(items.len(), 2);
        for item in items {
            assert!(
                matches!(item.parameters(), Ok(Parameters::Fade(value)) if value.interval == 17)
            );
        }
    }
    assert_eq!(fs::read(root.join(PANEL)).unwrap(), before);
}
