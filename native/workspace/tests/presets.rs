use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};
use ty_plus_workspace::{
    layout::{Layout, Rect},
    migration::migrate,
    presets::{load_ffx, resolve_ffx},
};

const ASSET: &str = "downloads/motion-r1/sample.ffx";
const IMAGE: &str = "assets/workspace/meta/preview.png";
const SCRIPT: &str = "assets/workspace/scripts/sample.jsx";
const PRESETS: &str = "presets/presets.json";
const LAYOUT: &str = "workspaces/workspace-1.json";

fn put(root: &Path, relative: &str, bytes: impl AsRef<[u8]>) {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, bytes).unwrap();
}

fn json_file(root: &Path, relative: &str) -> Value {
    serde_json::from_slice(&fs::read(root.join(relative)).unwrap()).unwrap()
}

fn source() -> (tempfile::TempDir, PathBuf, PathBuf, Value) {
    let fixture: Value = serde_json::from_str(include_str!("compatibility.json")).unwrap();
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1088");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let old = run.path().join("old");
    let session = run.path().join("session");
    fs::create_dir(&session).unwrap();
    for key in ["presets", "groups", "widgets"] {
        put(&old, &format!("{key}/{key}.json"), fixture[key].to_string());
    }
    put(&old, "settings/app.json", fixture["settings"].to_string());
    for panel in 1..=5 {
        put(
            &old,
            &format!("workspaces/workspace-{panel}.json"),
            fixture["layouts"][panel - 1].to_string(),
        );
    }
    for file in [ASSET, IMAGE, SCRIPT] {
        put(&old, file, format!("synthetic {file}"));
    }
    (run, old, session, fixture)
}

#[test]
fn match_the_cep_round_trip_and_resolve_both_placements_offline() {
    let (_run, old, session, fixture) = source();
    let mut original = fixture["presets"].clone();
    original["presets"][0]["filePath"] = json!(old.join(ASSET));
    original["presets"][0]["descriptionImage"] = json!(old.join(IMAGE));
    original["presets"][0]["icon"]["param"]["src"] = json!(old.join(IMAGE));
    put(&old, PRESETS, original.to_string());
    let background = "workspaces/background/background-1.json";
    put(&old, background, json!({"layers":[{"id":"b","type":"image","imageSource":"file","imagePath":old.join(IMAGE),"enabled":true,"opacity":1}]}).to_string());
    let new = migrate(&old, &session).unwrap();
    assert_eq!(json_file(&old, PRESETS), original);
    fs::rename(&old, old.with_file_name("offline")).unwrap();
    assert_eq!(json_file(&new, background)["layers"][0]["imagePath"], IMAGE);
    for (path, key) in [
        (PRESETS, "presets"),
        ("groups/groups.json", "groups"),
        ("widgets/widgets.json", "widgets"),
        ("settings/app.json", "settings"),
    ] {
        assert_eq!(json_file(&new, path), fixture[key]);
    }
    for file in [ASSET, IMAGE, SCRIPT] {
        assert_eq!(
            fs::read_to_string(new.join(file)).unwrap(),
            format!("synthetic {file}")
        );
    }
    let layouts = &fixture["layouts"];
    let expected = [
        layouts[0].clone(),
        json!({"gridCells":layouts[1]}),
        json!({"gridCells":layouts[2]["items"]}),
        json!({"gridCells":layouts[3]["gridCells"]}),
        layouts[4].clone(),
    ];
    for (panel, doc) in (1..=5).zip(expected) {
        let layout = Layout::read(&new, panel).unwrap().unwrap();
        assert_eq!(layout.document(), &doc);
    }
    let tiles = load_ffx(&new, 1).unwrap();
    assert_eq!(tiles.len(), 2);
    assert_eq!(tiles[0].placement_id, "first");
    assert_eq!(tiles[1].placement_id, "second");
    assert_eq!(
        tiles[0].rect,
        Rect {
            x: 0,
            y: 0,
            width: 2,
            height: 2
        }
    );
    assert_eq!(tiles[0].revision, tiles[1].revision);
    for tile in &tiles {
        assert_eq!(tile.title, "字幕の移動");
        assert_eq!(tile.preset_id, "p");
        assert_eq!(tile.unavailable, None);
        assert_eq!(resolve_ffx(&new, 1, tile).unwrap(), new.join(ASSET));
    }
    assert_eq!(load_ffx(&new, 2).unwrap()[0].placement_id, "p");
    assert!(load_ffx(&new, 3).unwrap().is_empty());
    let mut layout = Layout::read(&new, 1).unwrap().unwrap();
    assert!(layout
        .place(
            "second",
            Rect {
                x: 8,
                y: 0,
                width: 3,
                height: 1
            },
            |doc| fs::write(new.join(LAYOUT), doc.to_string())
        )
        .unwrap());
    let moved = load_ffx(&new, 1).unwrap();
    assert_eq!(moved[1].rect.x, 8);
    assert_eq!(moved[0], tiles[0]);
    assert!(resolve_ffx(&new, 1, &tiles[1]).is_err());
}

#[test]
fn panel_with_saved_references_is_not_unused() {
    let (_run, old, session, _) = source();
    fs::remove_file(old.join(LAYOUT)).unwrap();
    assert!(migrate(&old, &session).is_err());
    assert!(!session.join("ty-plus").exists());
}

#[test]
fn stale_click_never_selects_a_replacement_or_removed_file() {
    let (_run, old, session, fixture) = source();
    let root = migrate(&old, &session).unwrap();
    let tile = &load_ffx(&root, 1).unwrap()[0];
    let bytes = fs::read(root.join(ASSET)).unwrap();
    put(&root, ASSET, vec![0; bytes.len()]);
    assert!(resolve_ffx(&root, 1, tile).is_err());
    fs::remove_file(root.join(ASSET)).unwrap();
    assert!(load_ffx(&root, 1).unwrap()[0]
        .unavailable
        .as_ref()
        .unwrap()
        .contains("missing"));
    assert!(resolve_ffx(&root, 1, tile).is_err());
    put(&root, ASSET, bytes);
    assert_eq!(resolve_ffx(&root, 1, tile).unwrap(), root.join(ASSET));
    let mut changed = fixture["presets"].clone();
    changed["presets"][0]["type"] = json!("script");
    put(&root, PRESETS, changed.to_string());
    assert!(load_ffx(&root, 1).unwrap().is_empty());
    assert!(resolve_ffx(&root, 1, tile).is_err());
    changed["presets"].as_array_mut().unwrap().remove(0);
    put(&root, PRESETS, changed.to_string());
    assert!(resolve_ffx(&root, 1, tile).is_err());
}

#[test]
fn external_authoring_paths_are_relink_only_and_escapes_fail() {
    let (run, old, session, fixture) = source();
    let outside = run.path().join("Support Files/Presets/external.ffx");
    put(run.path(), "Support Files/Presets/external.ffx", "external");
    let mut doc = fixture["presets"].clone();
    doc["presets"][0]["filePath"] = json!(outside);
    put(&old, PRESETS, doc.to_string());
    let root = migrate(&old, &session).unwrap();
    let tiles = load_ffx(&root, 1).unwrap();
    assert!(tiles[0].unavailable.as_ref().unwrap().contains("managed"));
    assert!(resolve_ffx(&root, 1, &tiles[0]).is_err());
    assert!(!root.join("Support Files").exists());
    assert_eq!(json_file(&root, PRESETS), doc);
    for path in [
        "downloads/../../Support Files/Presets/external.ffx",
        "settings/bad.ffx",
    ] {
        doc["presets"][0]["filePath"] = json!(path);
        put(&root, PRESETS, doc.to_string());
        let tile = &load_ffx(&root, 1).unwrap()[0];
        assert!(resolve_ffx(&root, 1, tile).is_err());
    }
    #[cfg(unix)]
    {
        put(&root, PRESETS, fixture["presets"].to_string());
        fs::remove_file(root.join(ASSET)).unwrap();
        std::os::unix::fs::symlink(&outside, root.join(ASSET)).unwrap();
        let tile = &load_ffx(&root, 1).unwrap()[0];
        assert!(resolve_ffx(&root, 1, tile).is_err());
    }
}

#[test]
fn preserve_legacy_images_in_records_and_group_rules() {
    let (_run, old, session, _) = source();
    let mut presets = json_file(&old, PRESETS);
    presets["presets"][0]["icon"] = json!({"type":"image","imagePath":old.join(IMAGE)});
    put(&old, PRESETS, presets.to_string());
    let mut groups = json_file(&old, "groups/groups.json");
    groups["groups"][0]["iconRules"] = json!([
        {"icon":{"type":"image","param":{"url":old.join(IMAGE)}}},
        {"icon":{"type":"image","href":old.join(IMAGE)}},
        {"icon":{"type":"text","value":old.join(IMAGE)}}
    ]);
    put(&old, "groups/groups.json", groups.to_string());
    let root = migrate(&old, &session).unwrap();
    assert_eq!(
        json_file(&root, PRESETS)["presets"][0]["icon"]["imagePath"],
        IMAGE
    );
    let rules = &json_file(&root, "groups/groups.json")["groups"][0]["iconRules"];
    assert_eq!(rules[0]["icon"]["param"]["url"], IMAGE);
    assert_eq!(rules[1]["icon"]["href"], IMAGE);
    assert_eq!(rules[2]["icon"]["value"], json!(old.join(IMAGE)));
}

#[test]
fn reject_corrupt_catalog_roots_and_unsupported_widgets_without_publishing() {
    let (_run, old, session, fixture) = source();
    for (key, bad) in [
        ("presets", json!([])),
        ("groups", json!("unexpected")),
        (
            "widgets",
            json!({"version":1,"widgets":[{"id":"w","type":"unknown"}]}),
        ),
    ] {
        let file = format!("{key}/{key}.json");
        put(&old, &file, bad.to_string());
        assert!(migrate(&old, &session).is_err());
        assert_eq!(json_file(&old, &file), bad);
        assert!(!session.join("ty-plus").exists());
        put(&old, &file, fixture[key].to_string());
    }
    assert!(migrate(&old, &session).is_ok());
}
