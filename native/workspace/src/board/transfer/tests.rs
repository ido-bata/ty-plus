use super::*;
use crate::{board::Change, migration, presets::load_ffx};
use std::{fs, path::PathBuf};

const APP: &str = "settings/app.json";
const ONE: &str = "workspaces/workspace-1.json";
const TWO: &str = "workspaces/workspace-2.json";

fn fixture() -> (tempfile::TempDir, PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = migration::create(run.path()).unwrap();
    fs::write(
        root.join("presets/presets.json"),
        json!({"version":1,"presets":[
            {"id":"p","type":"preset","filePath":"assets/workspace/a.ffx"}
        ]})
        .to_string(),
    )
    .unwrap();
    fs::write(root.join("assets/workspace/a.ffx"), b"fixture").unwrap();
    fs::write(
        root.join("widgets/widgets.json"),
        json!({"version":1,"widgets":[
            {"id":"w","type":"align"}
        ]})
        .to_string(),
    )
    .unwrap();
    fs::write(
        root.join(APP),
        json!({"version":2,"workspace":{"workspacePanels":{
            "panel1":{"presetIds":["p"],"panelPresetIds":["ppi:a","p"],"extra":true,
                "workspacePresetLayouts":{"ppi:a":{"x":0,"keep":true}}},
            "panel3":{"untouched":42}
        }}})
        .to_string(),
    )
    .unwrap();
    fs::write(
        root.join(ONE),
        json!({"version":2, "items":[
        {"id":"a","x":0.1,"y":0,"width":2,"height":1,"extra":[1,2]}],
        "presetLayoutRoster":[{"placementId":"a","presetRefId":"p","keep":42}],
        "extra":"source"})
        .to_string(),
    )
    .unwrap();
    (run, root)
}

fn board(root: &Path, panel: u8) -> Board {
    Board::read(root, panel).unwrap().unwrap()
}

fn move_to(panel: u8) -> Change {
    Change::MoveTo {
        id: "a".into(),
        panel,
    }
}

fn place(x: u32) -> Change {
    Change::Place {
        id: "a".into(),
        rect: Rect {
            x,
            y: 0,
            width: 2,
            height: 1,
        },
    }
}

#[test]
fn returning_the_same_id_and_geometry_never_reactivates_old_history_or_clicks() {
    let (_run, root) = fixture();
    let mut source = board(&root, 1);
    source
        .edit(&root, Change::SaveSnapshot, || root.is_dir())
        .unwrap();
    source.edit(&root, place(2), || root.is_dir()).unwrap();
    source.edit(&root, place(4), || root.is_dir()).unwrap();
    source.edit(&root, Change::Undo, || root.is_dir()).unwrap();
    let mut stale = source.clone();
    let selected = load_ffx(&root, 1).unwrap().pop().unwrap();
    let original = crate::files::document(&root, ONE).unwrap();
    assert!(source.edit(&root, move_to(2), || root.is_dir()).unwrap());
    assert!(!selected.current());
    assert!(source.cells().next().is_none());
    for command in [Change::Undo, Change::Redo] {
        assert!(!source.edit(&root, command, || root.is_dir()).unwrap());
    }
    let settings = crate::files::document(&root, APP).unwrap();
    let panels = &settings["workspace"]["workspacePanels"];
    assert_eq!(panels["panel1"]["panelPresetIds"], json!([]));
    assert_eq!(panels["panel1"]["presetIds"], json!([]));
    assert_eq!(panels["panel1"]["extra"], true);
    assert_eq!(panels["panel2"]["presetIds"], json!(["p"]));
    assert_eq!(
        panels["panel2"]["workspacePresetLayouts"]["ppi:a"]["keep"],
        true
    );
    assert_eq!(panels["panel3"]["untouched"], 42);
    let mut target = board(&root, 2);
    target.edit(&root, move_to(1), || root.is_dir()).unwrap();
    let current = crate::files::document(&root, ONE).unwrap();
    assert_eq!(current["items"], original["items"]);
    assert_eq!(
        current["presetLayoutRoster"],
        original["presetLayoutRoster"]
    );
    assert_eq!(current["extra"], original["extra"]);
    assert!(!selected.current());
    let mut fresh = board(&root, 1);
    for change in [Change::Undo, Change::Redo, Change::RestoreSnapshot] {
        assert!(stale.edit(&root, change, || root.is_dir()).is_err());
    }
    assert!(fresh
        .edit(&root, Change::RestoreSnapshot, || root.is_dir())
        .is_err());
    assert_eq!(crate::files::document(&root, ONE).unwrap(), current);
    assert!(fresh
        .edit(&root, Change::Detach { id: "a".into() }, || root.is_dir())
        .unwrap());
    assert!(board(&root, 1).cells().next().is_none());
    assert_eq!(crate::library::entries(&root).unwrap().len(), 1);
    assert_eq!(
        fs::read(root.join("assets/workspace/a.ffx")).unwrap(),
        b"fixture"
    );
}

#[test]
fn all_inputs_are_checked_before_the_first_panel_is_published() {
    let (_run, root) = fixture();
    let (_other, other) = fixture();
    let mut source = board(&root, 1);
    let before = fs::read(root.join(ONE)).unwrap();
    let original = fs::read(root.join(APP)).unwrap();
    assert!(source.edit(&other, move_to(2), || root.is_dir()).is_err());
    assert!(!source.edit(&root, move_to(1), || root.is_dir()).unwrap());
    assert!(source.edit(&root, move_to(6), || root.is_dir()).is_err());
    assert!(source.edit(&root, move_to(2), || false).is_err());
    assert!(!root.join(TWO).exists());
    for invalid in [
        r#"{"version":88,"gridCells":[]}"#,
        "{",
        r#"{"items":{},"gridCells":[]}"#,
        r#"{"gridCells":[],"nativePlacementGeneration":"future"}"#,
        r#"{"gridCells":[],"nativePlacementGeneration":18446744073709551615}"#,
    ] {
        fs::write(root.join(TWO), invalid).unwrap();
        assert!(source.edit(&root, move_to(2), || root.is_dir()).is_err());
        assert_eq!(fs::read_to_string(root.join(TWO)).unwrap(), invalid);
    }
    fs::write(root.join(TWO), b"[]").unwrap();
    let invalid = br#"{"workspace":{"workspacePanels":{"panel2":{"presetIds":[null]}}}}"#;
    fs::write(root.join(APP), invalid).unwrap();
    assert!(source.edit(&root, move_to(2), || root.is_dir()).is_err());
    assert_eq!(fs::read(root.join(APP)).unwrap(), invalid);
    assert_eq!(fs::read(root.join(TWO)).unwrap(), b"[]");
    fs::write(root.join(APP), &original).unwrap();
    let replacement = br#"{"gridCells":[],"concurrent":true}"#;
    assert!(source
        .edit(&root, move_to(2), || {
            fs::write(root.join(TWO), replacement).unwrap();
            true
        })
        .is_err());
    assert_eq!(fs::read(root.join(ONE)).unwrap(), before);
    assert_eq!(fs::read(root.join(TWO)).unwrap(), replacement);
    assert_eq!(fs::read(root.join(APP)).unwrap(), original);
}

#[test]
fn clearing_or_saving_over_unknown_snapshot_data_is_rejected_without_a_write() {
    let (_run, root) = fixture();
    let path = root.join(".ty-plus-layout-1.json");
    let unknown = br#"{"version":1,"panel":1,"positions":[],"future":{"keep":true}}"#;
    fs::write(&path, unknown).unwrap();
    let mut current = board(&root, 1);
    for command in [
        Change::SaveSnapshot,
        Change::ClearSnapshot,
        Change::RestoreSnapshot,
    ] {
        assert!(current.edit(&root, command, || root.is_dir()).is_err());
        assert_eq!(fs::read(&path).unwrap(), unknown);
    }
}

#[test]
fn moving_widgets_preserves_the_registration_and_does_not_combine_instances() {
    let (_run, root) = fixture();
    let widget = json!({"id":"wsi:w","x":1.25,"y":2,"width":2,"height":1,"data":{"legacy":true}});
    fs::write(root.join(ONE), json!([widget]).to_string()).unwrap();
    fs::write(root.join(TWO), json!([widget]).to_string()).unwrap();
    fs::write(
        root.join(APP),
        json!({"workspace":{"workspacePanels":{"panel1":{
            "widgets":[{"widgetId":"w","data":{"keep":true}}]
        }}}})
        .to_string(),
    )
    .unwrap();
    let original = fs::read(root.join("widgets/widgets.json")).unwrap();
    let mut source = board(&root, 1);
    let change = |panel| Change::MoveTo {
        id: "wsi:w".into(),
        panel,
    };
    assert!(source.edit(&root, change(2), || root.is_dir()).is_err());
    assert!(source.edit(&root, change(5), || root.is_dir()).unwrap());
    assert_eq!(board(&root, 5).widgets(), [("wsi:w", "align")]);
    assert_eq!(
        crate::files::document(&root, &name(5).unwrap()).unwrap()["gridCells"][0],
        widget
    );
    assert_eq!(crate::files::document(&root, TWO).unwrap(), json!([widget]));
    let settings = crate::files::document(&root, APP).unwrap();
    let panels = &settings["workspace"]["workspacePanels"];
    assert_eq!(panels["panel1"]["widgets"], json!([]));
    assert_eq!(panels["panel5"]["widgets"][0]["data"]["keep"], true);
    assert_eq!(
        fs::read(root.join("widgets/widgets.json")).unwrap(),
        original
    );
}
