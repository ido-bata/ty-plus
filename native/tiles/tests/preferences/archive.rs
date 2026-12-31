//! Workspace transfer through the actual storage worker boundary. No operator files.
use std::{
    cell::Cell,
    fs,
    path::{Path, PathBuf},
};
use ty_plus_operations::{
    motion::{Motion, Order},
    Definition,
};
use ty_plus_tiles::{
    library::{self, New},
    reuse::{self, Origin, Slot},
    scripts::Review,
    settings::Settings,
    workspace::{Choice, Location},
    Panel, Target,
};

fn fixture() -> tempfile::TempDir {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    tempfile::tempdir_in(scratch).unwrap()
}

fn folder(base: &Path, name: &str) -> PathBuf {
    let result = base.join(name);
    fs::create_dir(&result).unwrap();
    result
}

fn create(base: &Path) -> (Location, PathBuf) {
    let location = Location::Preferences(base.join("preferences"));
    let root = location
        .open(Choice::New(folder(base, "original")), || base.is_dir())
        .unwrap();
    let motion = Motion {
        interval: 3,
        duration: 6,
        order: Order::BottomFirst,
    };
    Settings::read(&root)
        .replace("motion", &motion.save().unwrap(), || root.is_dir())
        .unwrap();
    library::capture_settings(&root, "Save", "motion").unwrap();
    let script = root.join("assets/workspace/Review & compare.jsx");
    fs::write(&script, b"// fixture").unwrap();
    library::create(&root, "Review", New::Local(script)).unwrap();
    (location, root)
}

#[test]
fn switching_copies_revokes_named_saved_and_approved_requests_even_after_return() {
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let settings = Settings::read(&root);
    let recipe = library::named_recipes(&root).unwrap().pop().unwrap();
    let script = library::entries(&root)
        .unwrap()
        .into_iter()
        .find(|record| record.kind == "script")
        .unwrap();
    let target = Target {
        project: "P".into(),
        comp: 4,
        layers: vec![8],
        position: "1/24".into(),
    };
    let review = Review::inspect(&root, script, target).unwrap();
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = review.ask(&mut panel).unwrap();
    let approval = panel.answer(&ticket, true).unwrap();
    let mut other = Panel::default();
    other.set_visible(true);
    let request = other.begin(4).unwrap();
    let active = || base.is_dir();
    location
        .open(Choice::New(folder(base, "other")), active)
        .unwrap();
    location.open(Choice::Open(root.clone()), active).unwrap();
    let calls = Cell::new(0);
    let old = recipe.run(|| {
        calls.set(calls.get() + 1);
        Ok(())
    });
    let saved = reuse::submit(Some(Origin::Saved(Slot::Fade, settings)), request, |_| {
        calls.set(calls.get() + 1);
        Ok(())
    });
    let approved = review.run(&root, approval, |_| {
        calls.set(calls.get() + 1);
        Ok(String::new())
    });
    assert_eq!(calls.get(), 0);
    assert!(old.is_err() && saved.is_err() && approved.is_err());
    let fresh = library::named_recipes(&root).unwrap().pop().unwrap();
    assert_eq!(fresh.run(|| Ok(4)), Ok(4));
}

fn write(root: &Path, path: &str, data: impl AsRef<[u8]>) {
    let file = root.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, data).unwrap();
}

fn populate(root: &Path) {
    use serde_json::{json, Value};
    let fixture: Value =
        serde_json::from_str(include_str!("../../../workspace/tests/compatibility.json")).unwrap();
    let path = "presets/presets.json";
    let mut presets: Value = serde_json::from_slice(&fs::read(root.join(path)).unwrap()).unwrap();
    let rows = presets["presets"].as_array_mut().unwrap();
    rows.extend(
        fixture["presets"]["presets"]
            .as_array()
            .unwrap()
            .iter()
            .cloned(),
    );
    rows.push(
        json!({"id":"ext","type":"footage","title":"External","filePath":"/not-opened/asset.mov"}),
    );
    rows.push(
        json!({"id":"effect","type":"plugin","title":"Effect","filePath":"D:/Other/Effect.aex"}),
    );
    write(root, path, presets.to_string());
    let mut settings = fixture["settings"].clone();
    settings["version"] = json!(2);
    settings["ui"] = json!({"language":"ja","theme":"dark","accentColor":"#1234ff"});
    settings["gestures"] = json!({"anchorPoint":false,"alignment":true});
    write(root, "settings/app.json", settings.to_string());
    write(
        root,
        "settings/app.previous.json",
        br#"{"version":2,"ui":{"language":"en"}}"#,
    );
    write(root, "styles/theme.css", "/* legacy */");
    let mut groups = fixture["groups"].clone();
    let image = root.join("assets/workspace/meta/preview.png");
    groups["groups"][0]["iconRules"] = json!([{"icon":{"type":"image","param":{"src":image}}}]);
    write(root, "groups/groups.json", groups.to_string());
    write(root, "widgets/widgets.json", fixture["widgets"].to_string());
    for n in 1..=5 {
        write(
            root,
            &format!("workspaces/workspace-{n}.json"),
            fixture["layouts"][n - 1].to_string(),
        );
        write(
            root,
            &format!("workspaces/background/background-{n}.json"),
            json!({"type":"image","path":image, "layers":[{"imagePath":image}]}).to_string(),
        );
    }
    for path in [
        "downloads/motion-r1/sample.ffx",
        "assets/workspace/scripts/sample.jsx",
        "assets/workspace/meta/preview.png",
        "presets/assets/名前 & 100%.js",
    ] {
        write(root, path, b"fixture");
    }
    for path in [
        "control/token",
        "downloads/motion-r1/.ty-plus-receipt.json",
        "cache/approval.json",
        "assets/workspace/footage/clip.mov",
    ] {
        write(root, path, b"omit");
    }
    let mut board = ty_plus_workspace::board::Board::read(root, 1)
        .unwrap()
        .unwrap();
    board
        .edit(root, ty_plus_workspace::board::Change::SaveSnapshot, || {
            root.is_dir()
        })
        .unwrap();
    for n in [1, 5] {
        let id = library::named_recipes(root).unwrap()[0]
            .identity()
            .0
            .to_owned();
        let entry = library::entries(root)
            .unwrap()
            .into_iter()
            .find(|e| e.id == id)
            .unwrap();
        library::edit(root, &entry, library::Edit::Place(n)).unwrap();
    }
}

#[test]
fn backup_reopens_all_panels_and_reuses_the_named_operation_on_a_new_composition() {
    use ty_plus_operations::{
        motion::{Snapshot, Source},
        selection::Selection,
    };
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    populate(&root);
    let browser = "widgets/state/directory-browser.json";
    fs::create_dir_all(root.join("widgets/state")).unwrap();
    let catalog = br#"{ "version":1, "rows":[{"id":"panel-2","future":true}] }"#;
    fs::write(root.join(browser), catalog).unwrap();
    fs::create_dir_all(root.join("panels")).unwrap();
    for n in 1..=5 {
        let doc = serde_json::json!({
            "version": 1,
            "controlPanel": {
                "position": "bottom-right",
                "orientation": "vertical",
                "collapsed": n % 2 == 0,
            },
            "extra": n,
        });
        fs::write(root.join(format!("panels/panel-{n}.json")), doc.to_string()).unwrap();
    }
    fs::write(root.join("panels/panel-6.json"), b"{}").unwrap();
    let visible = || base.is_dir();
    let old_tile = ty_plus_tiles::load_ffx(&root, 1).unwrap().remove(0);
    let before = fs::read(root.join("workspaces/background/background-1.json")).unwrap();
    let destination = folder(base, "文字 & % ".repeat(12).trim_end());
    let backup = location.backup(&root, &destination, visible).unwrap();
    assert_eq!(location.open(Choice::Resume, visible).unwrap(), root);
    assert!(old_tile.current());
    for name in [
        ".ty-plus-test-copy",
        "control/token",
        "downloads/motion-r1/.ty-plus-receipt.json",
        "cache/approval.json",
        "assets/workspace/footage/clip.mov",
        "panels/panel-6.json",
    ] {
        assert!(!backup.join("data").join(name).exists());
    }
    let old = library::named_recipes(&root).unwrap().pop().unwrap();
    let other = location
        .open(Choice::New(folder(base, "other")), visible)
        .unwrap();
    assert!(!old_tile.current());
    let restored = location
        .open(
            Choice::Restore {
                source: backup.clone(),
                destination: folder(base, "復元 #2"),
            },
            visible,
        )
        .unwrap();
    assert_eq!(restored, location.open(Choice::Resume, visible).unwrap());
    assert_ne!(restored, root);
    assert_ne!(restored, other);
    assert_eq!(fs::read(restored.join(browser)).unwrap(), catalog);
    assert_eq!(fs::read(root.join(browser)).unwrap(), catalog);
    assert!(!old.visible());
    assert!(library::named_recipes(&other).unwrap().is_empty());
    for n in 1..=5 {
        let layout = format!("workspaces/workspace-{n}.json");
        assert_eq!(
            fs::read(restored.join(&layout)).unwrap(),
            fs::read(root.join(&layout)).unwrap()
        );
        let chrome = format!("panels/panel-{n}.json");
        assert_eq!(
            fs::read(restored.join(&chrome)).unwrap(),
            fs::read(root.join(&chrome)).unwrap()
        );
        let background: serde_json::Value = serde_json::from_slice(
            &fs::read(restored.join(format!("workspaces/background/background-{n}.json"))).unwrap(),
        )
        .unwrap();
        assert_eq!(background["path"], "assets/workspace/meta/preview.png");
        assert_eq!(background["layers"][0]["imagePath"], background["path"]);
    }
    let settings = ty_plus_tiles::preferences::Snapshot::read(&restored).unwrap();
    assert!(settings.current().unwrap().japanese && !settings.previous().unwrap().japanese);
    assert!(!settings.current().unwrap().anchor_point);
    for name in [
        "styles/theme.css",
        ".ty-plus-layout-1.json",
        ".ty-plus-motion.json",
        "assets/workspace/meta/preview.png",
        "presets/assets/名前 & 100%.js",
    ] {
        assert_eq!(
            fs::read(restored.join(name)).unwrap(),
            fs::read(root.join(name)).unwrap()
        );
    }
    let tiles = ty_plus_tiles::load_ffx(&restored, 1).unwrap();
    assert_eq!(
        tiles
            .iter()
            .map(|tile| tile.placement_id.as_str())
            .collect::<Vec<_>>(),
        ["first", "second"]
    );
    assert!(tiles.iter().all(|tile| tile.unavailable.is_none()));
    let items = library::entries(&restored).unwrap();
    assert!(items
        .iter()
        .any(|item| item.id == "g" && item.members == ["s", "p"]));
    assert!(items
        .iter()
        .any(|item| item.path.as_deref() == Some("/not-opened/asset.mov")));
    assert!(items
        .iter()
        .any(|item| item.path.as_deref() == Some("D:/Other/Effect.aex")));
    let recipe = library::recipes(&restored, 5).unwrap().remove(0);
    assert_eq!(
        recipe.identity(),
        library::recipes(&restored, 1).unwrap()[0].identity()
    );
    assert_eq!(recipe.title(), "Save");
    let library::Parameters::Fade(motion) = recipe.parameters().unwrap() else {
        panic!("expected fade")
    };
    let scene = Snapshot {
        target: Selection::new("Other".into(), 9, &[24]).unwrap(),
        fps: 24.,
        duration: 6.,
        layers: vec![Source {
            id: 24,
            index: 1,
            in_point: 1.,
            out_point: 4.,
            opacity: Ok(80.),
        }],
    };
    let mut panel = Panel::default();
    panel.set_visible(true);
    let request = panel.begin(motion.plan(&scene).unwrap()).unwrap();
    let mut count = 0;
    let changes = reuse::submit(Some(Origin::Named(Box::new(recipe))), request, |request| {
        request.dispatch(
            |p| p.definition.plan(&scene).ok(),
            |reviewed| {
                count += 1;
                Ok(reviewed.changes)
            },
        )
    })
    .unwrap();
    assert_eq!(count, 1);
    assert_eq!(changes.fades[0].id, 24);
    assert_eq!(changes.fades[0].end, 1.25);
    assert_eq!(
        fs::read(root.join("workspaces/background/background-1.json")).unwrap(),
        before
    );
}

#[test]
fn corrupt_content_or_cancelled_transfer_never_replaces_the_live_copy() {
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let visible = || base.is_dir();
    let partial = folder(base, "cancel");
    let remaining = Cell::new(10i32);
    assert!(location
        .backup(&root, &partial, || {
            remaining.set(remaining.get() - 1);
            remaining.get() > 0
        })
        .is_err());
    assert_eq!(fs::read_dir(partial).unwrap().count(), 0);
    let backup = location
        .backup(&root, &folder(base, "copy"), visible)
        .unwrap();
    let dest = folder(base, "out");
    let restore = || {
        location.open(
            Choice::Restore {
                source: backup.clone(),
                destination: dest.clone(),
            },
            visible,
        )
    };
    for key in [
        ".ty-plus-motion.json",
        "assets/workspace/Review & compare.jsx",
        "groups/groups.json",
    ] {
        let file = backup.join("data").join(key);
        let original = fs::read(&file).unwrap();
        fs::write(&file, b"{}").unwrap();
        assert!(restore().is_err());
        assert_eq!(fs::read_dir(&dest).unwrap().count(), 0);
        assert_eq!(location.settings_root().unwrap(), root);
        fs::write(file, original).unwrap();
    }
    assert!(restore().is_ok());
    assert!(restore().is_err());
}

#[test]
fn refuses_damaged_history_newer_definitions_stale_registered_bytes_and_partial_edits() {
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let dest = folder(base, "backup");
    let save = || location.backup(&root, &dest, || base.is_dir());
    write(&root, "settings/app.previous.json", "{");
    assert!(save().is_err());
    write(&root, "settings/app.previous.json", r#"{"version":2}"#);
    let current = fs::read(root.join(".ty-plus-motion.json")).unwrap();
    write(&root, ".ty-plus-motion.json", r#"{"version":99}"#);
    assert!(save().is_err());
    write(&root, ".ty-plus-motion.json", current);
    write(&root, "assets/workspace/Review & compare.jsx", "changed");
    assert!(save().is_err());
    write(&root, "assets/workspace/Review & compare.jsx", "// fixture");
    let changed = Cell::new(false);
    let save_concurrently = location.backup(&root, &dest, || {
        if !changed.get()
            && fs::read_dir(&dest)
                .unwrap()
                .flatten()
                .any(|entry| entry.path().join("data/groups/groups.json").exists())
        {
            changed.set(true);
            write(
                &root,
                "groups/groups.json",
                r#"{"version":1,"groups":[],"new":1}"#,
            );
        }
        base.is_dir()
    });
    assert!(changed.get() && save_concurrently.is_err());
    assert_eq!(fs::read_dir(&dest).unwrap().count(), 0);
    assert!(save().is_ok());
}

#[test]
fn restored_paths_bind_to_the_new_copy_and_leave_external_authoring_paths_untouched() {
    use serde_json::{json, Value};
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let paths = json!({
        "supportRoot":root.parent().unwrap(),
        "presetRoot":root.join("presets/assets"),
        "scriptRoot":root.join("assets/workspace/scripts"),
        "pluginRoot":"D:/Plug-ins",
        "extra":"keep"
    });
    let settings = json!({"version":2,"core":{"paths":paths},"name":"Keep"});
    write(&root, "settings/app.json", settings.to_string());
    write(&root, "settings/paths.json", paths.to_string());
    write(&root, "assets/workspace/scripts/一 字 & #.jsx", "// text");
    let visible = || base.is_dir();
    let source = location
        .backup(&root, &folder(base, "backup"), visible)
        .unwrap();
    let restored = location
        .open(
            Choice::Restore {
                source,
                destination: folder(base, "移行 #2"),
            },
            visible,
        )
        .unwrap();
    let read = |root: &Path, file: &str| {
        serde_json::from_slice::<Value>(&fs::read(root.join(file)).unwrap()).unwrap()
    };
    let copied = ty_plus_workspace::migration::migrate(&root, &folder(base, "migrate")).unwrap();
    for target in [&restored, &copied] {
        let current = read(target, "settings/app.json");
        let migrated = &current["core"]["paths"];
        assert_eq!(migrated["supportRoot"], json!(target.parent().unwrap()));
        assert_eq!(migrated["presetRoot"], json!(target.join("presets/assets")));
        assert_eq!(
            migrated["scriptRoot"],
            json!(target.join("assets/workspace/scripts"))
        );
        assert_eq!(migrated["pluginRoot"], paths["pluginRoot"]);
        assert_eq!(migrated["extra"], "keep");
        assert_eq!(migrated, &read(target, "settings/paths.json"));
        assert_eq!(
            fs::read(target.join("assets/workspace/scripts/一 字 & #.jsx")).unwrap(),
            b"// text"
        );
    }
    assert_eq!(read(&root, "settings/app.json"), settings);
    assert_eq!(read(&root, "settings/paths.json"), paths);
}

#[test]
fn losing_the_choice_after_restore_distinguishes_the_already_written_copy() {
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let destination = folder(base, "restore");
    let restored = destination.join("ty-plus");
    let source = location
        .backup(&root, &folder(base, "backup"), || base.is_dir())
        .unwrap();
    let result = location.open(
        Choice::Restore {
            source,
            destination,
        },
        || !restored.is_dir(),
    );
    assert!(
        matches!(result, Err(ty_plus_tiles::Failed::Partial(_))),
        "{result:?}"
    );
    assert!(restored.is_dir());
    assert_eq!(location.settings_root().unwrap(), root);
    assert_eq!(
        location
            .open(Choice::Open(restored.clone()), || base.is_dir())
            .unwrap(),
        restored.canonicalize().unwrap()
    );
}

#[test]
fn a_late_concurrent_choice_cannot_be_silently_replaced() {
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let candidate = location
        .open(Choice::New(folder(base, "candidate")), || base.is_dir())
        .unwrap();
    location
        .open(Choice::Open(root.clone()), || base.is_dir())
        .unwrap();
    let other = folder(base, "concurrent");
    let calls = Cell::new(0);
    let result = location.open(Choice::Open(candidate), || {
        calls.set(calls.get() + 1);
        if calls.get() == 3 {
            location
                .open(Choice::New(other.clone()), || base.is_dir())
                .unwrap();
        }
        base.is_dir()
    });
    assert!(result.is_err(), "{result:?}");
    assert_eq!(
        location.settings_root().unwrap(),
        other.join("ty-plus").canonicalize().unwrap()
    );
}

#[test]
fn many_small_assets_transfer_and_a_nested_link_aborts_publication() {
    let run = fixture();
    let base = run.path();
    let (location, root) = create(base);
    let open = || base.is_dir();
    for n in 0..256 {
        write(
            &root,
            &format!("assets/workspace/scripts/日本語 & {n}.js"),
            format!("// {n}"),
        );
    }
    let source = location.backup(&root, &folder(base, "many"), open).unwrap();
    let copy = location
        .open(
            Choice::Restore {
                source,
                destination: folder(base, "round trip"),
            },
            open,
        )
        .unwrap();
    let scripts = copy.join("assets/workspace/scripts");
    assert_eq!(fs::read_dir(&scripts).unwrap().count(), 256);
    assert_eq!(
        fs::read_to_string(scripts.join("日本語 & 255.js")).unwrap(),
        "// 255"
    );
    #[cfg(unix)]
    {
        let target = folder(base, "links");
        std::os::unix::fs::symlink(&root, scripts.join("folder")).unwrap();
        assert!(location.backup(&copy, &target, open).is_err());
        assert_eq!(fs::read_dir(target).unwrap().count(), 0);
    }
}
