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
