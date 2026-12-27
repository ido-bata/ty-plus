//! Only the selected placement is removed from a panel. No registration or
//! asset is removed, even for the last placement of a preset.
use super::*;
use serde_json::Value;
use ty_plus_tiles::{Activation, Failed, Panel, Target};
use ty_plus_workspace::presets::resolve_ffx;

fn read(root: &Path, path: &str) -> Value {
    serde_json::from_slice(&fs::read(root.join(path)).unwrap()).unwrap()
}

fn button(ctx: &mut Context, surface: &mut Offscreen, dock: &mut Dock, name: &str) {
    let area = dock.buttons[name];
    assert!(
        area.w > 8. && area.h > 8. && area.bottom() <= 1200.,
        "{name} {area:?}"
    );
    click(ctx, surface, dock, area);
}

#[test]
fn the_source_panel_and_sibling_copies_survive_move_cancel_and_detach() {
    let (_run, root) = workspace();
    let presets = fs::read(root.join("presets/presets.json")).unwrap();
    let third = fs::read(root.join("workspaces/workspace-3.json")).unwrap();
    let settings = json!({
        "version":2, "ui":{"language":"ja"}, "workspace":{"workspacePanels":{
            "panel1":{"presetIds":["p","s"],"panelPresetIds":["pcl:p","ppi:copy","ppi:first","s"],
                "workspacePresetLayouts":{"p":{"x":0},"ppi:copy":{"x":1,"extra":"retained"}}},
            "panel2":{"presetIds":["p","s"],"panelPresetIds":["p","copy","first","s"],"keep":true}
        }}
    });
    fs::write(root.join("settings/app.json"), settings.to_string()).unwrap();
    let mut src = read(&root, "workspaces/workspace-1.json");
    src["items"][0]["custom"] = json!({"corner":4});
    src["presetLayoutRoster"][0]["note"] = json!("keep");
    fs::write(root.join("workspaces/workspace-1.json"), src.to_string()).unwrap();
    let mut dock = Dock::default();
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(360., 1200., 1.).unwrap();
    dock.open(&root, 1);
    let original = dock
        .animations
        .iter()
        .find(|v| v.placement_id == "copy")
        .unwrap()
        .clone();
    let sibling = dock
        .animations
        .iter()
        .find(|v| v.placement_id == "first")
        .unwrap()
        .clone();
    let destination = load_ffx(&root, 2).unwrap();
    settle(&mut ctx, &mut surface, &mut dock);
    assert!(!dock.buttons.contains_key("2"));
    dock.tabs[0].unlocked = true;
    settle(&mut ctx, &mut surface, &mut dock);
    let area = dock.rect("copy");
    click(&mut ctx, &mut surface, &mut dock, area);
    button(&mut ctx, &mut surface, &mut dock, "Save position snapshot");
    assert!(dock.commit(&root));
    settle(&mut ctx, &mut surface, &mut dock);
    // CPUI removes disabled buttons from the hit-test tree.
    assert_eq!(dock.buttons["1"].w, 0.);
    assert!(dock.edit.is_none());
    let previous = dock.buttons["2"];
    dock.busy = true;
    settle(&mut ctx, &mut surface, &mut dock);
    assert_eq!(dock.buttons["2"].w, 0.);
    click(&mut ctx, &mut surface, &mut dock, previous);
    assert!(dock.edit.is_none());
    dock.busy = false;
    settle(&mut ctx, &mut surface, &mut dock);
    button(&mut ctx, &mut surface, &mut dock, "2");
    assert!(dock.commit(&root));
    assert!(dock.tabs[0].selected.is_none());
    assert!(!original.current());
    assert!(resolve_ffx(&root, 1, &original).is_err());
    assert!(resolve_ffx(&root, 1, &sibling).is_ok());
    assert!(destination.iter().all(FfxTile::current));
    let source = read(&root, "workspaces/workspace-1.json");
    assert_eq!(source["keep"], 1);
    assert_eq!(source["items"].as_array().unwrap().len(), 3);
    let target = read(&root, "workspaces/workspace-2.json");
    let moved = target["items"][4]["id"].as_str().unwrap();
    assert_ne!(moved, "copy");
    assert_eq!(target["items"][4]["custom"], src["items"][0]["custom"]);
    assert_eq!(target["presetLayoutRoster"][3]["placementId"], moved);
    assert_eq!(target["presetLayoutRoster"][3]["presetRefId"], "p");
    assert_eq!(target["presetLayoutRoster"][3]["note"], "keep");
    let saved = read(&root, "settings/app.json");
    let panels = &saved["workspace"]["workspacePanels"];
    assert_eq!(
        panels["panel1"]["panelPresetIds"],
        json!(["pcl:p", "ppi:first", "s"])
    );
    assert_eq!(
        panels["panel1"]["workspacePresetLayouts"],
        json!({"p":{"x":0}})
    );
    assert_eq!(
        panels["panel2"]["workspacePresetLayouts"][moved]["extra"],
        "retained"
    );
    assert_eq!(panels["panel2"]["workspacePresetLayouts"][moved]["y"], 3);
    assert_eq!(panels["panel2"]["keep"], true);
    assert_eq!(saved["ui"], settings["ui"]);

    dock.open(&root, 2);
    dock.tabs[1].unlocked = true;
    settle(&mut ctx, &mut surface, &mut dock);
    let moved_area = dock.rect(moved);
    assert_eq!(moved_area.y - dock.rect("copy").y, 156.);
    assert_eq!((moved_area.w, moved_area.h), (100., 48.));
    click(&mut ctx, &mut surface, &mut dock, moved_area);
    button(&mut ctx, &mut surface, &mut dock, "Detach this tile");
    assert!(dock.edit.is_none());
    button(&mut ctx, &mut surface, &mut dock, "Keep this tile");
    assert!(dock.edit.is_none());
    assert_eq!(read(&root, "workspaces/workspace-2.json"), target);
    button(&mut ctx, &mut surface, &mut dock, "Detach this tile");
    button(&mut ctx, &mut surface, &mut dock, "Confirm detach");
    assert!(dock.commit(&root));
    assert!(dock.tabs[1].selected.is_none());
    settle(&mut ctx, &mut surface, &mut dock);
    assert!(dock.frame.hits.iter().all(|hit| hit.placement != moved));
    button(&mut ctx, &mut surface, &mut dock, "Undo layout");
    assert!(!dock.commit(&root));
    assert_eq!(load_ffx(&root, 2).unwrap(), destination);
    let mut fresh = Board::read(&root, 1).unwrap().unwrap();
    assert!(fresh
        .edit(&root, Change::RestoreSnapshot, || root.is_dir())
        .is_err());
    assert_eq!(load_ffx(&root, 1).unwrap(), [sibling]);
    assert!(dock.events.is_empty());
    assert_eq!(
        fs::read(root.join("presets/presets.json")).unwrap(),
        presets
    );
    assert_eq!(
        fs::read(root.join("workspaces/workspace-3.json")).unwrap(),
        third
    );
    assert_eq!(
        fs::read(root.join("assets/workspace/example.ffx")).unwrap(),
        b"fixture"
    );
}

#[test]
fn a_second_editor_cannot_restore_delete_or_save_over_a_replaced_snapshot() {
    let (_run, root) = workspace();
    let read = || Board::read(&root, 1).unwrap().unwrap();
    let mut first = read();
    first
        .edit(&root, Change::SaveSnapshot, || root.is_dir())
        .unwrap();
    let mut stale = read();
    first
        .edit(&root, Change::ClearSnapshot, || root.is_dir())
        .unwrap();
    for change in [
        Change::SaveSnapshot,
        Change::ClearSnapshot,
        Change::RestoreSnapshot,
    ] {
        assert!(stale.edit(&root, change, || root.is_dir()).is_err());
    }
    let mut reloaded = read();
    assert!(!reloaded
        .edit(&root, Change::RestoreSnapshot, || root.is_dir())
        .unwrap());
    assert!(!reloaded
        .edit(&root, Change::ClearSnapshot, || root.is_dir())
        .unwrap());
    assert!(reloaded
        .edit(&root, Change::SaveSnapshot, || root.is_dir())
        .unwrap());
}

#[test]
fn detach_expires_queued_and_resolved_requests_only_for_the_selected_copy() {
    let (_run, root) = workspace();
    let tiles = load_ffx(&root, 1).unwrap();
    let request = |panel: &mut Panel, index: usize| {
        panel.set_visible(true);
        Activation::input(panel, &tiles[index], true, || {
            Ok(Target {
                project: "test".into(),
                position: "1/0.04/25".into(),
                comp: 3,
                layers: vec![1],
            })
        })
        .unwrap()
        .unwrap()
    };
    let mut first = Panel::default();
    let mut second = Panel::default();
    let mut sibling = Panel::default();
    let queued = request(&mut first, 0);
    let ready = request(&mut second, 0).resolve(&root).unwrap();
    let other = request(&mut sibling, 1);
    let mut board = Board::read(&root, 1).unwrap().unwrap();
    let detach = Change::Detach {
        id: tiles[0].placement_id.clone(),
    };
    assert!(board.edit(&root, detach, || root.is_dir()).unwrap());
    assert!(queued.resolve(&root).is_err());
    assert_eq!(
        ready.apply(
            || panic!("stale selection read"),
            |_, _| panic!("stale edit")
        ),
        Err(Failed::Changed)
    );
    assert!(matches!(
        Activation::input(&mut first, &tiles[0], true, || panic!("stale click")),
        Err(Failed::Changed)
    ));
    assert!(other.resolve(&root).is_ok());
    assert!(tiles[1].current());
}
