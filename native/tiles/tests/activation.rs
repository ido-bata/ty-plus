use std::{fs, path::Path};
use ty_plus_tiles::{load_ffx, search, Activation, Failed, Panel, Target};
use ty_plus_workspace::migration::migrate;

fn migrate_fixture(root: &Path) -> std::path::PathBuf {
    let legacy = root.join("legacy");
    let session = root.join("session");
    fs::create_dir(&session).unwrap();
    let data: serde_json::Value =
        serde_json::from_str(include_str!("../../workspace/tests/compatibility.json")).unwrap();
    for (file, content) in [
        ("presets/presets.json", &data["presets"]),
        ("groups/groups.json", &data["groups"]),
        ("widgets/widgets.json", &data["widgets"]),
        ("settings/app.json", &data["settings"]),
        ("workspaces/workspace-1.json", &data["layouts"][0]),
        ("workspaces/workspace-2.json", &data["layouts"][1]),
        ("workspaces/workspace-3.json", &data["layouts"][2]),
        ("workspaces/workspace-4.json", &data["layouts"][3]),
        ("workspaces/workspace-5.json", &data["layouts"][4]),
    ] {
        let path = legacy.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content.to_string()).unwrap();
    }
    for file in [
        "downloads/motion-r1/sample.ffx",
        "assets/workspace/scripts/sample.jsx",
        "assets/workspace/meta/preview.png",
    ] {
        let path = legacy.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"fixture").unwrap();
    }
    let copy = migrate(&legacy, &session).unwrap();
    fs::rename(legacy, root.join("unavailable")).unwrap();
    copy
}

#[test]
fn copied_tiles_cannot_retarget_repeat_or_survive_dismissal() {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let copy = migrate_fixture(run.path());
    assert!(ty_plus_tiles::test_copy(&copy).is_err());
    fs::write(copy.join(".ty-plus-test-copy"), b"").unwrap();
    assert_eq!(
        ty_plus_tiles::test_copy(&copy).unwrap(),
        copy.canonicalize().unwrap()
    );
    let tiles = load_ffx(&copy, 1).unwrap();
    let matches: Vec<_> = search(&tiles, " 字幕 ").collect();
    assert_eq!(
        matches.iter().map(|t| &*t.placement_id).collect::<Vec<_>>(),
        ["first", "second"]
    );
    assert_eq!(matches[0].preset_id, matches[1].preset_id);
    assert_eq!(search(&tiles, "missing").count(), 0);
    let target = || Target {
        project: "A".into(),
        position: "1/0.04/25".into(),
        comp: 1,
        layers: vec![8, 19],
    };
    let mut panel = Panel::default();
    panel.set_visible(true);
    let second = load_ffx(&copy, 2).unwrap();
    assert_eq!(second.len(), 1);
    assert_eq!(second[0].panel, 2);
    assert_eq!(second[0].preset_id, matches[0].preset_id);
    let from_second = Activation::input(&mut panel, &second[0], true, || Ok(target()))
        .unwrap()
        .unwrap();
    assert_eq!(
        from_second.run(&copy, |ready| ready
            .apply(|| Some(target()), |_, _| Ok("Applied".into()))),
        Ok("Applied".into())
    );
    let click = |panel: &mut Panel| {
        Activation::input(panel, matches[1], true, || Ok(target()))
            .unwrap()
            .unwrap()
    };
    assert!(
        Activation::input(&mut panel, matches[0], false, || panic!())
            .unwrap()
            .is_none()
    );
    let pending = click(&mut panel);
    assert!(matches!(
        Activation::input(&mut panel, matches[0], true, || Ok(target())),
        Err(Failed::Busy)
    ));
    panel.set_visible(false);
    panel.set_visible(true);
    let ready = pending.resolve(&copy).unwrap();
    assert_eq!(
        ready.apply(|| panic!(), |_, _| panic!()),
        Err(Failed::Expired)
    );
    for changed in [
        None,
        Some(Target {
            position: "1.005/0.04/25".into(),
            ..target()
        }),
        Some(Target {
            position: "1/0.03336666666666667/29.97002997002997".into(),
            ..target()
        }),
        Some(Target {
            comp: 3,
            ..target()
        }),
        Some(Target {
            layers: vec![7, 19],
            ..target()
        }),
    ] {
        let ready = click(&mut panel).resolve(&copy).unwrap();
        assert!(ready.apply(|| changed, |_, _| panic!()).is_err());
    }
    let file = copy.join("downloads/motion-r1/sample.ffx");
    fs::remove_file(&file).unwrap();
    assert!(click(&mut panel).resolve(&copy).is_err());
    fs::write(&file, b"changed").unwrap();
    assert!(click(&mut panel).resolve(&copy).is_err());
    fs::write(&file, b"fixture").unwrap();
    let pending = click(&mut panel);
    let root = copy.clone();
    let ready = std::thread::spawn(move || pending.resolve(&root))
        .join()
        .unwrap()
        .unwrap();
    let mut calls = Vec::new();
    ready
        .apply(
            || Some(target()),
            |path, selection| {
                calls.push((path, selection));
                Ok("Done".into())
            },
        )
        .unwrap();
    assert_eq!(
        calls,
        vec![(
            file.canonicalize().unwrap().to_str().unwrap().to_owned(),
            target()
        )]
    );
    assert_eq!(load_ffx(&copy, 1).unwrap(), tiles);
    let blocked = click(&mut panel);
    blocked
        .run(&copy, |ready| {
            assert!(copy.join("locks/persistence.lock").is_dir());
            ready.apply(|| Some(target()), |_, _| Ok("OK".into()))
        })
        .unwrap();
    assert!(!copy.join("locks/persistence.lock").exists());
    let deleted = click(&mut panel);
    fs::write(
        copy.join("workspaces/workspace-1.json"),
        r#"{"gridCells":[]}"#,
    )
    .unwrap();
    assert!(deleted.resolve(&copy).is_err());
    assert!(load_ffx(&copy, 1).unwrap().is_empty());
}

#[test]
fn unregister_revokes_every_copy_even_after_resolving_before_dispatch() {
    use ty_plus_tiles::library::{confirm_removal, entries, request_removal};
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1099");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let root = migrate_fixture(run.path());
    fs::write(root.join(".ty-plus-test-copy"), b"").unwrap();
    let file = root.join("settings/app.json");
    let mut settings: serde_json::Value =
        serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    let state = &mut settings["workspace"]["workspacePanels"]["panel1"];
    state["panelPresetIds"] = serde_json::json!(["pcl:p", "ppi:first", "second", "g"]);
    state["workspacePresetLayouts"] = serde_json::json!({
        "p": {"x":1}, "ppi:first":{"x":2}, "second":{"x":3}, "g":{"x":4,"extra":true}
    });
    fs::write(&file, settings.to_string()).unwrap();
    let first = load_ffx(&root, 1).unwrap();
    let second = load_ffx(&root, 2).unwrap();
    assert_eq!((first.len(), second.len()), (2, 1));
    assert_eq!(second[0].panel, 2);
    assert_eq!(first[1].preset_id, second[0].preset_id);
    let items = entries(&root).unwrap();
    let item = items.iter().find(|entry| entry.id == "p").unwrap();
    let mut editor = Panel::default();
    editor.set_visible(true);
    let before = stored_files(&root);
    let ticket = request_removal(&mut editor, item).unwrap();
    assert!(editor.answer(&ticket, false).is_none());
    assert_eq!(stored_files(&root), before);
    assert_eq!(entries(&root).unwrap(), items);
    assert_eq!(load_ffx(&root, 1).unwrap(), first);
    let target = Target {
        project: "A".into(),
        position: "1/0.04/25".into(),
        comp: 1,
        layers: vec![8],
    };
    let mut calls = Vec::new();
    let from_second = Activation::input(&mut editor, &second[0], true, || Ok(target.clone()))
        .unwrap()
        .unwrap();
    let partial = from_second.run(&root, |ready| {
        ready.apply(
            || Some(target.clone()),
            |file, selected| {
                calls.push((file, selected));
                Err(Failed::Partial("Host stopped after one layer.".into()))
            },
        )
    });
    assert!(matches!(partial, Err(Failed::Partial(_))));
    let file = root.join("downloads/motion-r1/sample.ffx");
    assert_eq!(calls, [(file.to_str().unwrap().to_owned(), target.clone())]);
    assert_eq!(stored_files(&root), before);
    let mut pending_panel = Panel::default();
    let mut ready_panel = Panel::default();
    pending_panel.set_visible(true);
    ready_panel.set_visible(true);
    let click = |panel: &mut Panel| {
        Activation::input(panel, &first[1], true, || {
            Ok(Target {
                project: "A".into(),
                position: "1/0.04/25".into(),
                comp: 1,
                layers: vec![8],
            })
        })
        .unwrap()
        .unwrap()
    };
    let pending = Activation::input(&mut pending_panel, &second[0], true, || Ok(target))
        .unwrap()
        .unwrap();
    let ready = click(&mut ready_panel).resolve(&root).unwrap();
    let mut racing_panel = Panel::default();
    racing_panel.set_visible(true);
    let racing = click(&mut racing_panel).resolve(&root).unwrap();
    let ticket = request_removal(&mut editor, item).unwrap();
    let approval = editor.answer(&ticket, true).unwrap();
    assert!(racing
        .apply(
            || {
                confirm_removal(&root, approval).unwrap();
                Some(Target {
                    project: "A".into(),
                    position: "1/0.04/25".into(),
                    comp: 1,
                    layers: vec![8],
                })
            },
            |_, _| panic!("applied after removal during target read")
        )
        .is_err());
    for tile in first.iter().chain(&second) {
        assert!(
            Activation::input(&mut editor, tile, true, || panic!("read stale target")).is_err()
        );
    }
    assert_eq!(search(&first, "").count(), 0);
    assert_eq!(search(&second, "字幕").count(), 0);
    assert_eq!(calls.len(), 1);
    assert!(pending
        .run(&root, |_| panic!("submitted stale edit"))
        .is_err());
    assert!(ready
        .apply(
            || panic!("read stale target"),
            |_, _| panic!("applied stale edit")
        )
        .is_err());
    for panel in 1..=5 {
        assert!(load_ffx(&root, panel).unwrap().is_empty());
    }
    let restarted = entries(&root).unwrap();
    assert!(restarted.iter().all(|entry| entry.id != "p"));
    assert_eq!(
        restarted
            .iter()
            .find(|entry| entry.id == "g")
            .unwrap()
            .members,
        ["s"]
    );
    let settings: serde_json::Value =
        serde_json::from_slice(&fs::read(root.join("settings/app.json")).unwrap()).unwrap();
    assert_eq!(
        settings["workspace"]["workspacePanels"]["panel1"]["workspacePresetLayouts"],
        serde_json::json!({"g":{"x":4,"extra":true}})
    );
    assert_eq!(
        settings["workspace"]["workspacePanels"]["panel1"]["panelPresetIds"],
        serde_json::json!(["g"])
    );
    assert_eq!(
        settings["workspace"]["workspacePanels"]["panel1"]["presetIds"],
        serde_json::json!(["g"])
    );
    assert_eq!(
        settings["workspace"]["workspacePanels"]["panel2"]["presetIds"],
        serde_json::json!([])
    );
    assert_eq!(
        fs::read(root.join("downloads/motion-r1/sample.ffx")).unwrap(),
        b"fixture"
    );
}

#[test]
fn reject_a_damaged_old_layout_before_changing_any_registration_or_placement() {
    use ty_plus_tiles::library::{confirm_removal, entries, request_removal};
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1099");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let root = migrate_fixture(run.path());
    fs::write(root.join(".ty-plus-test-copy"), b"").unwrap();
    let layouts = load_ffx(&root, 1).unwrap();
    let file = root.join("settings/app.json");
    for damaged in [serde_json::json!([]), serde_json::json!("broken")] {
        let settings = serde_json::json!({"workspace":{"workspacePanels":{"panel5":{"workspacePresetLayouts":damaged}}}});
        fs::write(&file, settings.to_string()).unwrap();
        let items = entries(&root).unwrap();
        let preset = items.iter().find(|entry| entry.id == "p").unwrap();
        let mut panel = Panel::default();
        panel.set_visible(true);
        let ticket = request_removal(&mut panel, preset).unwrap();
        assert!(confirm_removal(&root, panel.answer(&ticket, true).unwrap()).is_err());
        assert_eq!(entries(&root).unwrap(), items);
        assert_eq!(load_ffx(&root, 1).unwrap(), layouts);
        assert_eq!(fs::read_to_string(&file).unwrap(), settings.to_string());
    }
}

fn library_fixture() -> (tempfile::TempDir, std::path::PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1099");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let root = migrate_fixture(run.path());
    fs::write(root.join(".ty-plus-test-copy"), b"").unwrap();
    (run, root)
}

fn current(root: &Path, key: &str) -> ty_plus_tiles::library::Entry {
    ty_plus_tiles::library::entries(root)
        .unwrap()
        .into_iter()
        .find(|entry| entry.id == key)
        .unwrap()
}

fn stored_files(root: &Path) -> Vec<Vec<u8>> {
    [
        "presets/presets.json",
        "groups/groups.json",
        "settings/app.json",
        "widgets/widgets.json",
        "workspaces/workspace-1.json",
        "workspaces/workspace-2.json",
        "workspaces/workspace-3.json",
        "workspaces/workspace-4.json",
        "workspaces/workspace-5.json",
        "downloads/motion-r1/sample.ffx",
        "assets/workspace/scripts/sample.jsx",
        "assets/workspace/meta/preview.png",
    ]
    .into_iter()
    .map(|path| fs::read(root.join(path)).unwrap())
    .collect()
}

#[test]
fn copy_group_relink_and_duplicate_tiles_never_replace_an_original() {
    use ty_plus_tiles::library::{self, Edit, New};
    let (_run, root) = library_fixture();
    let original = current(&root, "p");
    let key = library::edit(&root, &original, Edit::Duplicate("Other".into())).unwrap();
    assert_ne!(key, "p");
    assert!(library::edit(&root, &original, Edit::Rename("Outdated".into())).is_err());
    library::edit(
        &root,
        &current(&root, &key),
        Edit::Rename("Other title".into()),
    )
    .unwrap();
    assert_eq!(current(&root, &key).title, "Other title");
    assert_eq!(current(&root, "p").title, original.title);
    library::edit(&root, &current(&root, &key), Edit::Place(1)).unwrap();
    library::edit(&root, &current(&root, &key), Edit::Place(1)).unwrap();
    library::edit(&root, &current(&root, &key), Edit::Place(2)).unwrap();
    assert_eq!(current(&root, &key).panels, [1, 1, 2]);
    assert_eq!(current(&root, "s").panels, [3]);
    let tiles = load_ffx(&root, 1).unwrap();
    assert_eq!(search(&tiles, "Other").count(), 2);
    assert_eq!(search(&load_ffx(&root, 2).unwrap(), "Other").count(), 1);
    let group = library::create(
        &root,
        "Titles",
        New::Group(vec![current(&root, "s"), current(&root, &key)]),
    )
    .unwrap();
    assert_eq!(
        current(&root, &group).members,
        vec!["s".to_owned(), key.clone()]
    );
    library::edit(&root, &current(&root, &group), Edit::Place(3)).unwrap();
    assert_eq!(current(&root, &group).panels, [3]);
    assert!(library::edit(
        &root,
        &current(&root, &group),
        Edit::Members(vec![current(&root, &group)])
    )
    .is_err());
    let source = "assets/workspace/replacement.ffx";
    fs::write(root.join(source), b"verified").unwrap();
    library::edit(&root, &current(&root, &key), Edit::Relink(source.into())).unwrap();
    assert_eq!(search(&tiles, "Other").count(), 0);
    assert_eq!(search(&tiles, "字幕").count(), 2);
    assert_eq!(current(&root, "p").path, original.path);
    fs::write(root.join(source), b"altered").unwrap();
    assert!(search(&load_ffx(&root, 1).unwrap(), "Other").all(|tile| tile.unavailable.is_some()));
    assert!(library::create(
        &root,
        "Escape",
        New::Local("assets/workspace/../../outside.jsx".into())
    )
    .is_err());
}

#[test]
fn loose_download_registration_is_verified_idempotent_and_does_not_revive_a_tile() {
    use ty_plus_tiles::library::{self, Edit};
    let (_run, root) = library_fixture();
    let digest = "f16d05ec6b29248d2c61adb1e9263f78e4f7bace1b955014a2d17872cfe4064d";
    let local = Path::new("downloads/motion-r1/sample.ffx");
    assert!(library::register_download(&root, "motion-r1", "New preset", local, digest).is_err());
    let file = Path::new("downloads/motion-r1/new.ffx");
    fs::write(root.join(file), b"fixture").unwrap();
    let register =
        |key: &str, hash: &str| library::register_download(&root, key, "New preset", file, hash);
    assert!(register("wrong-r2", digest).is_err());
    assert!(register("motion-r1", &"0".repeat(64)).is_err());
    let key = register("motion-r1", digest).unwrap();
    assert_eq!(register("motion-r1", digest).unwrap(), key);
    library::edit(&root, &current(&root, &key), Edit::Place(5)).unwrap();
    let tiles = load_ffx(&root, 5).unwrap();
    assert_eq!(tiles.len(), 1);
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = library::request_removal(&mut panel, &current(&root, &key)).unwrap();
    library::confirm_removal(&root, panel.answer(&ticket, true).unwrap()).unwrap();
    assert_ne!(register("motion-r1", digest).unwrap(), key);
    assert!(!tiles[0].current());
    assert!(load_ffx(&root, 5).unwrap().is_empty());
    fs::write(root.join(file), b"other").unwrap();
    assert!(register("motion-r1", digest).is_err());
}

#[test]
fn saved_definitions_survive_copy_replacement_and_reload_without_ae_targets() {
    use ty_plus_operations::{
        easing::{Curve, Handle, Kind},
        motion::Motion,
        Definition,
    };
    use ty_plus_tiles::{
        library::{self, Edit},
        settings::Settings,
    };
    let (_run, root) = library_fixture();
    let legacy = fs::read(root.join("presets/presets.json")).unwrap();
    let open = std::cell::Cell::new(true);
    let visible = || open.get();
    let fade = Motion::default().save().unwrap();
    let later = Motion {
        interval: 9,
        ..Motion::default()
    }
    .save()
    .unwrap();
    let curve = Curve {
        incoming: Handle::LINEAR,
        outgoing: Handle {
            kind: Kind::Bezier,
            slope: -0.9182736456123876,
            influence: 31.987654321,
        },
        label: None,
    }
    .save()
    .unwrap();
    for (kind, bytes) in [("motion", &fade), ("easing", &curve)] {
        Settings::read(&root).replace(kind, bytes, visible).unwrap();
        let id = library::capture_settings(&root, "Original", kind).unwrap();
        let copy =
            library::edit(&root, &current(&root, &id), Edit::Duplicate("Copy".into())).unwrap();
        library::edit(&root, &current(&root, &copy), Edit::Place(3)).unwrap();
        let entry = current(&root, &copy);
        assert_eq!(entry.panels, vec![3]);
        assert!(library::recipes(&root, 4).unwrap().is_empty());
        let recipe = library::recipes(&root, 3)
            .unwrap()
            .into_iter()
            .find(|tile| tile.identity().0 == copy)
            .unwrap();
        match recipe.parameters().unwrap() {
            library::Parameters::Fade(motion) => assert_eq!(&motion.save().unwrap(), bytes),
            library::Parameters::Easing(ease) => assert_eq!(&ease.save().unwrap(), bytes),
        }
        assert_eq!(recipe.run(|| Ok(1)).unwrap(), 1);
        assert_eq!(entry.definition.as_ref().unwrap().as_bytes(), bytes);
        open.set(false);
        assert_eq!(
            library::restore_settings(&root, &entry, visible),
            Err(Failed::Expired)
        );
        open.set(true);
        if kind == "motion" {
            Settings::read(&root)
                .replace(kind, &later, visible)
                .unwrap();
            library::update_settings(&root, &current(&root, &id)).unwrap();
            assert_eq!(
                library::restore_settings(&root, &entry, visible),
                Err(Failed::Changed)
            );
            assert_eq!(Settings::read(&root).get(kind).unwrap().unwrap(), later);
        }
        library::restore_settings(&root, &current(&root, &copy), visible).unwrap();
        assert_eq!(Settings::read(&root).get(kind).unwrap().unwrap(), bytes);
        let mut panel = Panel::default();
        panel.set_visible(true);
        let ticket = library::request_removal(&mut panel, &current(&root, &copy)).unwrap();
        library::confirm_removal(&root, panel.answer(&ticket, true).unwrap()).unwrap();
        assert!(!recipe.visible());
        assert!(recipe.parameters().is_err());
        assert!(recipe
            .run::<()>(|| panic!("removed recipe reached the host"))
            .is_err());
        assert!(library::recipes(&root, 3).unwrap().is_empty());
    }
    let future = br#"{"version":2,"presets":[]}"#;
    let sidecar = root.join(".ty-plus-library.json");
    fs::write(&sidecar, future).unwrap();
    assert!(library::capture_settings(&root, "Must not write", "motion").is_err());
    assert_eq!(fs::read(&sidecar).unwrap(), future);
    assert_eq!(fs::read(root.join("presets/presets.json")).unwrap(), legacy);
    assert_eq!(load_ffx(&root, 1).unwrap().len(), 2);
}

#[test]
fn panel_items_keep_every_script_and_group_until_explicit_removal() {
    use ty_plus_tiles::library::{self, destination, panel_items, Destination, Edit};
    let (_run, root) = library_fixture();
    let path = root.join("assets/workspace/scripts/sample.jsx");
    let original = fs::read(&path).unwrap();
    for (id, panel) in [("s", 1), ("s", 1), ("s", 2), ("g", 2)] {
        library::edit(&root, &current(&root, id), Edit::Place(panel)).unwrap();
    }
    let first = panel_items(&root, 1).unwrap();
    let second = panel_items(&root, 2).unwrap();
    assert_eq!(first.matching("調整").count(), 2);
    assert_eq!(second.matching("調整").count(), 1);
    for items in [&first, &second] {
        let group = items.matching("字幕").next().unwrap().1;
        assert_eq!(destination(group.entry()), Ok(Destination::Group));
        assert_eq!(group.entry().members, ["s", "p"]);
        assert!(items
            .matching("調整")
            .all(|(_, item)| destination(item.entry()) == Ok(Destination::Script)));
    }
    let entry = current(&root, "s");
    let mut panel = Panel::default();
    panel.set_visible(true);
    let remove = library::request_removal(&mut panel, &entry).unwrap();
    library::confirm_removal(&root, panel.answer(&remove, true).unwrap()).unwrap();
    for items in [&first, &second] {
        assert_eq!(items.matching("調整").count(), 0);
    }
    for n in [1, 2, 3] {
        assert_eq!(panel_items(&root, n).unwrap().matching("調整").count(), 0);
    }
    assert_eq!(current(&root, "g").members, ["p"]);
    assert_eq!(fs::read(&path).unwrap(), original);
}

#[test]
fn unavailable_legacy_placements_are_visible_but_cannot_be_added() {
    use ty_plus_tiles::library::{self, destination, panel_items, Edit};
    let (_run, root) = library_fixture();
    let path = root.join("presets/presets.json");
    let mut records: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    records["presets"][1]["filePath"] = "assets/workspace/scripts/legacy.jsxbin".into();
    fs::write(&path, records.to_string()).unwrap();
    let panel = root.join("workspaces/workspace-3.json");
    let original = fs::read(&panel).unwrap();
    let items = panel_items(&root, 3).unwrap();
    let tile = items.matching("調整").next().unwrap().1;
    assert!(destination(tile.entry()).unwrap_err().contains("UTF-8"));
    assert!(library::edit(&root, tile.entry(), Edit::Place(2)).is_err());
    assert_eq!(current(&root, "s").panels, [3]);
    assert_eq!(fs::read(&panel).unwrap(), original);
}

#[test]
fn scripts_only_submit_the_reviewed_text_with_one_fresh_approval() {
    use ty_plus_tiles::scripts::Review;
    let (_run, root) = library_fixture();
    let code = "// 日本語の試験用コメント\r\n// no executable statements\n";
    let path = root.join("assets/workspace/scripts/sample.jsx");
    fs::write(&path, code).unwrap();
    let entry = current(&root, "s");
    let target = || Target {
        project: "project".into(),
        position: "1/0.04/25".into(),
        comp: 3,
        layers: vec![7],
    };
    let mut panel = Panel::default();
    panel.set_visible(true);
    let review = || Review::inspect(&root, entry.clone(), target()).unwrap();
    let prompt = review().ask(&mut panel).unwrap();
    assert!(panel.answer(&prompt, false).is_none());
    let approve = |panel: &mut Panel| {
        let proposed = review();
        let prompt = proposed.ask(panel).unwrap();
        (proposed, panel.answer(&prompt, true).unwrap())
    };

    let (proposal, approval) = approve(&mut panel);
    fs::write(&path, "// stale").unwrap();
    assert!(proposal
        .run(&root, approval, |_| panic!("submitted changed source"))
        .is_err());
    for invalid in [
        "#include other.jsx",
        "@JSXBIN@ES@2.0@",
        "// evalFile",
        "\0",
        "#targetengine test",
    ] {
        fs::write(&path, invalid).unwrap();
        assert!(Review::inspect(&root, entry.clone(), target()).is_err());
    }
    fs::write(&path, code).unwrap();
    let (_, unrelated) = approve(&mut panel);
    let other = Review::inspect(
        &root,
        entry.clone(),
        Target {
            comp: 99,
            ..target()
        },
    )
    .unwrap();
    assert_eq!(
        other.run(&root, unrelated, |ready| ready.apply(
            || panic!("unrelated approval read the host"),
            |_| panic!("unrelated approval executed a script")
        )),
        Err(Failed::Changed)
    );
    let (proposal, approval) = approve(&mut panel);
    assert_eq!(
        proposal.run(&root, approval, |ready| ready.apply(
            || Some(Target {
                layers: vec![8],
                ..target()
            }),
            |_| panic!("changed target")
        )),
        Err(Failed::Changed)
    );

    let (proposal, approval) = approve(&mut panel);
    let mut calls = Vec::new();
    let result = proposal.run(&root, approval, |ready| {
        fs::write(&path, "// replaced after readback").unwrap();
        ready.apply(
            || Some(target()),
            |text| {
                calls.push(text.to_owned());
                Err(Failed::Unknown("No host acknowledgement".into()))
            },
        )
    });
    assert!(matches!(result, Err(Failed::Unknown(_))));
    assert_eq!(calls, [code]);
    let (proposal, approval) = approve(&mut panel);
    panel.set_visible(false);
    assert_eq!(
        proposal.run(&root, approval, |ready| ready.apply(
            || panic!("hidden panel"),
            |_| panic!("executed hidden script")
        )),
        Err(Failed::Expired)
    );
}

#[test]
fn unregister_script_revokes_old_reviews_approvals_and_queued_dispatch_on_all_panels() {
    use std::cell::Cell;
    use ty_plus_tiles::{
        library::{self, Edit},
        scripts::Review,
    };
    let (_run, root) = library_fixture();
    let file = root.join("assets/workspace/scripts/sample.jsx");
    let source = "// test comment only";
    fs::write(&file, source).unwrap();
    for panel in [1, 2, 3, 4, 5, 5] {
        library::edit(&root, &current(&root, "s"), Edit::Place(panel)).unwrap();
    }
    let row = current(&root, "s");
    assert_eq!(row.panels, [1, 2, 3, 3, 4, 5, 5]);
    let group = current(&root, "g");
    let target = Target {
        project: "reviewed project".into(),
        position: "1/0.04/25".into(),
        comp: 4,
        layers: vec![42],
    };
    let open = || {
        let mut panel = Panel::default();
        panel.set_visible(true);
        panel
    };
    let mut editor = open();
    let before = stored_files(&root);
    let ticket = library::request_removal(&mut editor, &row).unwrap();
    assert!(editor.answer(&ticket, false).is_none());
    assert_eq!(stored_files(&root), before);
    let review = || Review::inspect(&root, row.clone(), target.clone()).unwrap();
    let approve = |panel: &mut Panel| {
        let proposal = review();
        let ticket = proposal.ask(panel).unwrap();
        (proposal, panel.answer(&ticket, true).unwrap())
    };
    let (proposal, approval) = approve(&mut editor);
    let calls = Cell::new(0);
    let execute = |text: &str| {
        calls.set(calls.get() + 1);
        assert_eq!(text, source);
        Ok("Verified".to_owned())
    };
    let result = proposal.run(&root, approval, |ready| {
        ready.apply(|| Some(target.clone()), execute)
    });
    assert_eq!(result, Ok("Verified".into()));
    assert_eq!(calls.get(), 1);
    let mut pending = open();
    let awaiting_review = review();
    let prompted = review();
    let ticket = prompted.ask(&mut pending).unwrap();
    let mut approved = open();
    let (proposal, approval) = approve(&mut approved);
    let mut dispatched = open();
    let (queued, accepted) = approve(&mut dispatched);
    let mut delayed = None;
    let result = queued.run(&root, accepted, |ready| {
        delayed = Some(ready);
        Err(Failed::Unknown("Dispatch not acknowledged".into()))
    });
    assert!(matches!(result, Err(Failed::Unknown(_))));
    let remove = library::request_removal(&mut editor, &row).unwrap();
    library::confirm_removal(&root, editor.answer(&remove, true).unwrap()).unwrap();
    assert!(!row.visible());
    assert!(!group.visible());
    assert!(library::request_removal(&mut editor, &row).is_err());
    assert!(awaiting_review.ask(&mut editor).is_err());
    assert!(Review::inspect_with(&root, row.clone(), || panic!("read stale selection")).is_err());
    let answered = pending.answer(&ticket, true).unwrap();
    for (review, approved) in [(prompted, answered), (proposal, approval)] {
        assert!(review
            .run(&root, approved, |_| panic!("submitted a removed script"))
            .is_err());
    }
    assert!(delayed
        .unwrap()
        .apply(|| panic!("read stale selection"), execute)
        .is_err());
    assert_eq!(calls.get(), 1);
    assert_eq!(fs::read_to_string(&file).unwrap(), source);
    let restarted = library::entries(&root).unwrap();
    assert!(restarted.iter().all(|item| item.id != "s"));
    assert_eq!(current(&root, "g").members, ["p"]);
    assert_eq!(current(&root, "p").panels, [1, 1, 2]);
    for panel in 1..=5 {
        let raw = fs::read(root.join(format!("workspaces/workspace-{panel}.json"))).unwrap();
        let doc: serde_json::Value = serde_json::from_slice(&raw).unwrap();
        assert!(doc["presetLayoutRoster"]
            .as_array()
            .into_iter()
            .flatten()
            .all(|link| link["presetRefId"] != "s"));
    }
    assert_eq!(load_ffx(&root, 1).unwrap().len(), 2);
    assert_eq!(load_ffx(&root, 2).unwrap().len(), 1);
}

#[test]
fn managed_js_registration_binds_the_file_until_explicit_relink() {
    use ty_plus_tiles::{
        library::{self, Edit, New},
        scripts::Review,
    };
    let (_run, root) = library_fixture();
    let path = "assets/workspace/scripts/local.js";
    let file = root.join(path);
    fs::write(&file, "// trusted").unwrap();
    let id = library::create(&root, "Local", New::Local(path.into())).unwrap();
    let entry = current(&root, &id);
    assert!(entry.panels.is_empty());
    assert_eq!(entry.path.as_deref(), Some(path));
    let target = Target {
        project: "local".into(),
        position: "1/0.04/25".into(),
        comp: 3,
        layers: vec![4],
    };
    let review = Review::inspect(&root, entry.clone(), target.clone()).unwrap();
    assert_eq!(Some(&review.asset().revision), entry.digest.as_ref());
    let mut panel = Panel::default();
    panel.set_visible(true);
    let prompt = review.ask(&mut panel).unwrap();
    let approval = panel.answer(&prompt, true).unwrap();
    fs::write(&file, "// replacement").unwrap();
    assert!(review
        .run(&root, approval, |_| panic!("submitted replacement"))
        .is_err());
    assert!(Review::inspect_with(&root, entry.clone(), || panic!("read stale target")).is_err());
    library::edit(&root, &entry, Edit::Relink(path.into())).unwrap();
    let relinked = current(&root, &id);
    assert_ne!(relinked.digest, entry.digest);
    assert!(!entry.visible());
    assert!(Review::inspect(&root, relinked, target).is_ok());
}

#[test]
fn restored_definitions_build_new_editable_plans_and_removed_copies_cannot_restore() {
    use ty_plus_operations::{
        easing::{Curve, Handle, Key, Kind, Segment, Side},
        motion::{Motion, Snapshot, Source},
        selection::Selection,
        Definition,
    };
    use ty_plus_tiles::{
        library::{self, Edit},
        settings::Settings,
    };
    let (_run, root) = library_fixture();
    let fade = Motion::default().save().unwrap();
    let curve = Curve {
        incoming: Handle::LINEAR,
        outgoing: Handle {
            kind: Kind::Bezier,
            slope: 0.5,
            influence: 25.,
        },
        label: None,
    }
    .save()
    .unwrap();
    let mut panel = Panel::default();
    panel.set_visible(true);
    for (kind, bytes) in [("motion", fade), ("easing", curve)] {
        let active = || root.join(".ty-plus-test-copy").exists();
        Settings::read(&root).replace(kind, &bytes, active).unwrap();
        let id = library::capture_settings(&root, "Reusable", kind).unwrap();
        let copy =
            library::edit(&root, &current(&root, &id), Edit::Duplicate("Copy".into())).unwrap();
        for number in [2, 5] {
            library::edit(&root, &current(&root, &copy), Edit::Place(number)).unwrap();
        }
        let row = current(&root, &copy);
        assert_eq!(row.panels, [2, 5]);
        library::restore_settings(&root, &row, active).unwrap();
        let settings = Settings::read(&root);
        let restored = settings.get(kind).unwrap().unwrap();
        let target = Selection::new("other project".into(), 7, &[13]).unwrap();
        if kind == "motion" {
            let mut motion = Motion::load(restored).unwrap();
            motion.duration = 12;
            let plan = motion
                .plan(&Snapshot {
                    target: target.clone(),
                    fps: 24.,
                    duration: 5.,
                    layers: vec![Source {
                        id: 13,
                        index: 0,
                        in_point: 1.,
                        out_point: 4.,
                        opacity: Ok(80.),
                    }],
                })
                .unwrap();
            assert_eq!(plan.target, target);
            assert_eq!(plan.changes.fades[0].end, 1.5);
        } else {
            let mut curve = Curve::load(restored).unwrap();
            curve.outgoing.slope = 0.75;
            let side = Side {
                kind: Kind::Linear,
                speed: 0.,
                influence: 30.,
            };
            let key = |index, time, value| Key {
                index,
                time,
                value,
                incoming: side,
                outgoing: side,
            };
            let destination = Segment {
                stream: "Opacity".to_owned(),
                first: key(1., 0., 90.),
                last: key(2., 2., 50.),
                samples: [80., 70., 60.],
            };
            let plan = curve.preview(target.clone(), vec![destination]).unwrap();
            assert_eq!(plan.target, target);
            assert_eq!(plan.changes.segments[0].outgoing.speed, -15.);
        }
        let ticket = library::request_removal(&mut panel, &row).unwrap();
        library::confirm_removal(&root, panel.answer(&ticket, true).unwrap()).unwrap();
        assert!(!row.visible());
        assert_eq!(
            library::restore_settings(&root, &row, active),
            Err(Failed::Changed)
        );
        assert_eq!(Settings::read(&root).get(kind).unwrap().unwrap(), bytes);
        assert_eq!(current(&root, &id).definition.unwrap().as_bytes(), bytes);
    }
}

#[test]
fn deleting_a_managed_original_revokes_every_reference_and_never_revives() {
    use ty_plus_tiles::library;
    let (_run, root) = library_fixture();
    let entry = library::entries(&root)
        .unwrap()
        .into_iter()
        .find(|entry| entry.path.as_deref() == Some("assets/workspace/scripts/sample.jsx"))
        .expect("managed script registration");
    let file = root.join("assets/workspace/scripts/sample.jsx");
    assert!(file.is_file());
    let placements = entry.panels.clone();
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = library::request_deletion(&mut panel, &entry).unwrap();
    library::confirm_deletion(&root, panel.answer(&ticket, true).unwrap()).unwrap();
    assert!(!file.exists());
    assert!(!entry.visible());
    assert!(library::entries(&root)
        .unwrap()
        .iter()
        .all(|row| row.id != entry.id));
    for panel_number in placements {
        assert!(load_ffx(&root, panel_number)
            .unwrap()
            .iter()
            .all(|tile| tile.preset_id != entry.id));
    }
    assert!(library::request_deletion(&mut panel, &entry).is_err());
}
