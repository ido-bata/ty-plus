//! Interrupted upgrades, packed layouts and a fresh target for the imported definition.
use super::*;
use ty_plus_operations::{
    motion::{MotionPlan, Snapshot, Source},
    selection::Selection,
};
use ty_plus_tiles::{
    workspace::{Choice, Location},
    Failed,
};

#[test]
fn an_interrupted_upgrade_fills_missing_occurrences_and_never_changes_future_rows() {
    let (_run, root) = fixture();
    let fade = operation(&root, Motion::default());
    let mut source = read(&root, LIBRARY);
    source["presets"][0]["panels"] = json!([1, 3, 1]);
    let future = json!({"id":"future","type":"motion","panels":[2,2],
        "definition":"{\"version\":7,\"operation\":\"motion\",\"arguments\":{}}","keep":true});
    source["presets"]
        .as_array_mut()
        .unwrap()
        .push(future.clone());
    write(&root, LIBRARY, source.clone());
    let old = read(&root, PANEL);
    let app = read(&root, SETTINGS);
    assert_eq!(
        library::prepare_placements(&root, || false),
        Err(Failed::Expired)
    );
    assert_eq!(read(&root, PANEL), old);
    assert!(matches!(
        library::prepare_placements(&root, || read(&root, PANEL) == old),
        Err(Failed::Partial(_))
    ));
    let recovered = placements(&board(&root, 1), &fade);
    assert_eq!(recovered.len(), 2);
    assert_eq!(read(&root, SETTINGS), app);
    assert_eq!(read(&root, LIBRARY), source);
    assert_eq!(entry(&root, &fade).panels, [1, 1, 3]);
    library::prepare_placements(&root, || root.is_dir()).unwrap();
    let snapshot = || {
        [PANEL, "workspaces/workspace-3.json", SETTINGS, LIBRARY]
            .map(|file| fs::read(root.join(file)).unwrap())
    };
    let first = snapshot();
    for _ in 0..3 {
        library::prepare_placements(&root, || root.is_dir()).unwrap();
        assert_eq!(snapshot(), first);
        assert_eq!(placements(&board(&root, 1), &fade), recovered);
        assert_eq!(placements(&board(&root, 3), &fade).len(), 1);
        assert_eq!(library::named_recipes(&root).unwrap().len(), 1);
    }
    let settings = read(&root, SETTINGS);
    assert_eq!(
        settings["workspace"]["workspacePanels"]["panel1"]["presetIds"],
        json!(["existing", fade])
    );
    assert_eq!(
        settings["workspace"]["workspacePanels"]["panel3"]["presetIds"],
        json!([fade])
    );
    source["presets"][0]["panels"] = json!([]);
    assert_eq!(read(&root, LIBRARY), source);
    assert_eq!(read(&root, LIBRARY)["presets"][1], future);
}

fn plan(recipe: &Recipe, comp: u32) -> MotionPlan {
    let Parameters::Fade(fade) = recipe.parameters().unwrap() else {
        panic!("expected a fade")
    };
    let layer = comp + 1;
    fade.plan(&Snapshot {
        target: Selection::new(format!("project-{comp}"), comp, &[layer]).unwrap(),
        fps: 24.,
        duration: 5.,
        layers: vec![Source {
            id: layer,
            index: 0,
            in_point: 1.,
            out_point: 3.,
            opacity: Ok(80.),
        }],
    })
    .unwrap()
}

#[test]
fn imported_layout_keeps_the_instances_but_replans_for_the_destination_selection() {
    let (run, root) = fixture();
    let (fade, _) = mixed(&root);
    let source = fade_from(&root, Some(1), &fade);
    let export = run.path().join("export");
    let copy = run.path().join("copy");
    fs::create_dir(&export).unwrap();
    fs::create_dir(&copy).unwrap();
    let pack = ty_plus_workspace::pack::export(&root, &export, || root.is_dir()).unwrap();
    let location = Location::Preferences(run.path().join("prefs"));
    let destination = location
        .open(
            Choice::ImportPack {
                source: pack,
                destination: copy,
            },
            || root.is_dir(),
        )
        .unwrap();
    library::prepare_placements(&destination, || destination.is_dir()).unwrap();
    for number in [1, 3] {
        assert_eq!(
            placements(&board(&destination, number), &fade),
            placements(&board(&root, number), &fade)
        );
    }
    let restored = fade_from(&destination, Some(1), &fade);
    assert_eq!(restored.len(), 2);
    assert_eq!(source[0].placement_id(), restored[0].placement_id());
    let mut panel = Panel::default();
    panel.set_visible(true);
    let wrong = panel.begin(plan(&source[0], 10)).unwrap();
    let origin = || Some(Origin::Named(Box::new(restored[0].clone())));
    assert_eq!(
        reuse::submit(origin(), wrong, |request| {
            request.dispatch(
                |_| Some(plan(&restored[0], 20)),
                |_| -> Result<(), Failed> { panic!("wrong selection") },
            )
        }),
        Err(Failed::Changed)
    );
    let active = panel.begin(plan(&restored[0], 20)).unwrap();
    let calls = Cell::new(0);
    reuse::submit(origin(), active, |request| {
        request.dispatch(
            |_| Some(plan(&restored[0], 20)),
            |approved| {
                calls.set(calls.get() + 1);
                assert_eq!(approved.target.comp.id, 20);
                assert_eq!(approved.changes.fades[0].id, 21);
                Ok(())
            },
        )
    })
    .unwrap();
    assert_eq!(calls.get(), 1);
    let id = restored[0].placement_id().unwrap().to_owned();
    assert!(board(&destination, 1)
        .edit(&destination, Change::MoveTo { id, panel: 3 }, || {
            destination.is_dir()
        })
        .unwrap());
    assert!(!restored[0].visible());
    assert!(restored[1].visible());
    assert!(source[0].visible());
    assert_eq!(entry(&root, &fade).panels, [1, 1, 3]);
    assert_eq!(entry(&destination, &fade).panels, [1, 3, 3]);
}

#[test]
fn unreadable_settings_do_not_publish_a_partial_grid_or_clear_the_legacy_slot() {
    let (_run, root) = fixture();
    operation(&root, Motion::default());
    let mut source = read(&root, LIBRARY);
    source["presets"][0]["panels"] = json!([1, 1]);
    write(&root, LIBRARY, source);
    let mut app = read(&root, SETTINGS);
    app["workspace"]["workspacePanels"]["panel1"]["presetIds"] = json!(["existing", null]);
    write(&root, SETTINGS, app);
    let snapshot = || [PANEL, SETTINGS, LIBRARY].map(|path| fs::read(root.join(path)).unwrap());
    let before = snapshot();
    assert!(library::prepare_placements(&root, || root.is_dir()).is_err());
    assert_eq!(snapshot(), before);
}

#[test]
fn a_future_library_envelope_does_not_interfere_with_independent_ffx_or_widgets() {
    let (_run, root) = fixture();
    let future = json!({"version":9, "presets":[{"id":"new","panels":[1,1]}]});
    write(&root, LIBRARY, future.clone());
    library::prepare_placements(&root, || root.is_dir()).unwrap();
    assert_eq!(load_ffx(&root, 1).unwrap().len(), 1);
    assert_eq!(board(&root, 1).widgets(), [("wsi:align", "align")]);
    assert_eq!(read(&root, LIBRARY), future);
}

#[test]
fn a_different_writer_cannot_retarget_an_old_click_or_replace_an_approved_definition() {
    let (_run, root) = fixture();
    let (fade, curve) = mixed(&root);
    let tiles = fade_from(&root, Some(1), &fade);
    let quick = fade_from(&root, None, &fade);
    let mut layout = read(&root, PANEL);
    layout["presetLayoutRoster"][0]["presetRefId"] = json!(curve);
    write(&root, PANEL, layout);
    assert!(tiles[0].visible());
    assert!(tiles[0]
        .run::<()>(|| panic!("retargeted placement reached the host"))
        .is_err());
    assert_eq!(tiles[1].run(|| Ok(1)), Ok(1));
    assert_eq!(quick[0].run(|| Ok(2)), Ok(2));
    let mut data = read(&root, LIBRARY);
    let motion = Motion {
        duration: 12,
        ..Motion::default()
    };
    data["presets"][0]["definition"] = json!(String::from_utf8(motion.save().unwrap()).unwrap());
    write(&root, LIBRARY, data);
    for stale in [&tiles[1], &quick[0]] {
        assert!(stale
            .run::<()>(|| panic!("old definition reached the host"))
            .is_err());
    }
    let current = fade_from(&root, None, &fade);
    assert!(matches!(current[0].parameters(), Ok(Parameters::Fade(value)) if value.duration == 12));
}
