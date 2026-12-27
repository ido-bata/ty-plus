//! Adversarial inputs for a single library request. All files are generated fixtures.
use super::*;
use ty_plus_operations::{motion::Motion, Definition};
use ty_plus_tiles::{
    library::{destination, Destination, Parameters},
    scripts::Review,
    Failed, Panel, Target,
};

const RECIPES: &str = ".ty-plus-library.json";

fn register_folder(root: &Path, active: impl Fn() -> bool) -> Result<String, Failed> {
    library::create_while(
        root,
        "Titles",
        New::Folder {
            path: FOLDER.into(),
            recursive: true,
        },
        active,
    )
}

#[test]
fn closing_or_switching_during_a_scan_leaves_both_ledgers_untouched() {
    for switch in [false, true] {
        let fixture = Fixture::new();
        let root = &fixture.root;
        let before = [PRESETS, GROUPS].map(|name| fs::read(root.join(name)).unwrap());
        let destination = fixture.directory("next");
        let current = std::cell::RefCell::new(Some(root.clone()));
        let checks = Cell::new(0);
        let result = register_folder(root, || {
            checks.set(checks.get() + 1);
            if checks.get() == 2 {
                // Revoke the editor synchronously as the scanner yields.
                current.replace(switch.then(|| destination.clone()));
            }
            current.borrow().as_ref() == Some(root)
        });
        assert_eq!(
            [PRESETS, GROUPS].map(|name| fs::read(root.join(name)).unwrap()),
            before,
            "switch={switch}, active checks={}",
            checks.get()
        );
        assert!(checks.get() >= 2);
        assert_eq!(result, Err(Failed::Expired));
        assert!(fs::read_dir(destination).unwrap().next().is_none());
    }
}

#[test]
fn interruption_after_publishing_registrations_reports_partial_and_is_retryable() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    let original = fs::read(root.join(PRESETS)).unwrap();
    let groups = fs::read(root.join(GROUPS)).unwrap();
    let result = register_folder(root, || fs::read(root.join(PRESETS)).unwrap() == original);
    assert!(
        matches!(result, Err(Failed::Partial(ref why)) if why.contains("Reload") && why.contains("folder")),
        "{result:?}"
    );
    assert_eq!(fs::read(root.join(GROUPS)).unwrap(), groups);
    let saved = fs::read(root.join(PRESETS)).unwrap();
    assert_ne!(saved, original);
    assert_eq!(library::entries(root).unwrap().len(), 2);
    let group = fixture.folder();
    assert_eq!(entry(root, &group).members.len(), 2);
    assert_eq!(library::entries(root).unwrap().len(), 4);
    assert_eq!(fs::read(root.join(PRESETS)).unwrap(), saved);
}

fn future(id: &str) -> Value {
    json!({
        "id":id,
        "title":"Later",
        "type":"motion",
        "panels":[1, 1, 5],
        "futureMetadata":{"keep":[1,2,3]},
        "definition":r#"{ "version": 7, "operation":"motion", "arguments":{"new":3.14} }"#
    })
}

fn target(comp: u32) -> Target {
    Target {
        project: format!("fixture-{comp}"),
        comp,
        layers: vec![comp + 1],
        position: "1s".into(),
    }
}

#[test]
fn independent_recipes_groups_and_scripts_survive_a_future_neighbor_and_pack_roundtrip() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    let group = fixture.folder();
    let script_path = "assets/workspace/fixture.jsx";
    fs::write(root.join(script_path), b"// generated fixture").unwrap();
    let script = library::create(root, "Script", New::Local(script_path.into())).unwrap();
    let definition = String::from_utf8(Motion::default().save().unwrap()).unwrap();
    let fade = library::create(
        root,
        "Fade",
        New::Recipe {
            operation: "motion".into(),
            definition: definition.clone(),
        },
    )
    .unwrap();
    library::edit(root, &entry(root, &fade), Edit::Place(1)).unwrap();
    let mut doc = document(root, RECIPES);
    let unknown = future("future");
    doc["presets"]
        .as_array_mut()
        .unwrap()
        .insert(0, unknown.clone());
    save(root, RECIPES, doc);
    let verify = |workspace: &Path| {
        let rows = library::entries(workspace).unwrap();
        let unavailable = library::matching(&rows, "Later")[0];
        assert!(destination(unavailable).unwrap_err().contains("version"));
        assert!(library::restore_settings(workspace, unavailable, || workspace.is_dir()).is_err());
        assert!(library::edit(workspace, unavailable, Edit::Place(2)).is_err());
        assert!(library::edit(workspace, unavailable, Edit::Replace(definition.clone())).is_err());
        assert_eq!(library::members(&entry(workspace, &group), &rows).len(), 2);
        assert_eq!(
            destination(&entry(workspace, &script)),
            Ok(Destination::Script)
        );
        let recipes = library::named_recipes(workspace).unwrap();
        assert_eq!(recipes.len(), 1);
        assert_eq!(recipes[0].identity().0, fade);
        let placed = library::recipes(workspace, 1).unwrap();
        assert_eq!(placed.len(), 1);
        assert!(
            matches!(placed[0].parameters().unwrap(), Parameters::Fade(value) if value == Motion::default())
        );
        library::edit(
            workspace,
            &entry(workspace, &fade),
            Edit::Rename("Renamed".into()),
        )
        .unwrap();
        assert_eq!(document(workspace, RECIPES)["presets"][0], unknown);
        assert_eq!(
            entry(workspace, &fade).definition.as_ref(),
            Some(&definition)
        );
    };
    verify(root);
    let mut panel = Panel::default();
    panel.set_visible(true);
    let source = Review::inspect(root, entry(root, &script), target(10)).unwrap();
    let ticket = source.ask(&mut panel).unwrap();
    let approval = panel.answer(&ticket, true).unwrap();
    let pack = fixture.export();
    let restored = fixture
        .import(&pack, &fixture.directory("restored"))
        .unwrap();
    verify(&restored);
    assert!(source
        .run(&restored, approval, |_| panic!(
            "old authorization reached host"
        ))
        .is_err());
    let review = Review::inspect(&restored, entry(&restored, &script), target(20)).unwrap();
    let ticket = review.ask(&mut panel).unwrap();
    let authorization = panel.answer(&ticket, true).unwrap();
    let sent = Cell::new(0);
    let result = review.run(&restored, authorization, |ready| {
        ready.apply(
            || Some(target(20)),
            |text| {
                sent.set(sent.get() + 1);
                assert_eq!(text, "// generated fixture");
                Ok("recorded".into())
            },
        )
    });
    assert_eq!(result.unwrap(), "recorded");
    assert_eq!(sent.get(), 1);
    assert_eq!(document(root, RECIPES)["presets"][0], unknown);
}

#[test]
fn operation_ids_must_not_alias_assets_groups_widgets_or_placement_ids() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    let group = fixture.folder();
    let item = entry(root, &group).members[0].clone();
    library::edit(root, &entry(root, &item), Edit::Place(1)).unwrap();
    let layout = document(root, "workspaces/workspace-1.json");
    let placement = layout["presetLayoutRoster"][0]["placementId"]
        .as_str()
        .unwrap();
    save(
        root,
        "widgets/widgets.json",
        json!({"version":1,"widgets":[{"id":"anchor","type":"anchor-point"}]}),
    );
    for (index, id) in ["anchor", placement, &group, &item].iter().enumerate() {
        let mut row = future(&format!("ppi:{id}"));
        row["definition"] = json!(String::from_utf8(Motion::default().save().unwrap()).unwrap());
        let sidecar = json!({"version":1,"presets":[row]});
        save(root, RECIPES, sidecar.clone());
        let before = [PRESETS, GROUPS].map(|p| fs::read(root.join(p)).unwrap());
        assert!(
            library::create(root, "Copy", New::Local(MAIN.into())).is_err(),
            "{id}"
        );
        assert_eq!(
            [PRESETS, GROUPS].map(|p| fs::read(root.join(p)).unwrap()),
            before
        );
        assert_eq!(document(root, RECIPES), sidecar);
        let parent = fixture.directory(&format!("refused-{index}"));
        assert!(fixture
            .location
            .export(root, &parent, || root.is_dir())
            .is_err());
        assert!(fs::read_dir(parent).unwrap().next().is_none());
    }
}

#[test]
fn loss_of_the_editor_after_staging_before_the_first_rename_publishes_nothing() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    let before = [PRESETS, GROUPS].map(|name| fs::read(root.join(name)).unwrap());
    let count = || fs::read_dir(root.join("presets")).unwrap().count();
    let initial = count();
    let result = register_folder(root, || count() == initial);
    assert_eq!(result, Err(Failed::Expired));
    assert_eq!(count(), initial);
    assert_eq!(
        [PRESETS, GROUPS].map(|name| fs::read(root.join(name)).unwrap()),
        before
    );
}

#[test]
fn explicit_operation_references_survive_transfer_without_becoming_ffx_or_legacy_duplicates() {
    use ty_plus_tiles::workspace::Board;
    let fixture = Fixture::new();
    let root = &fixture.root;
    let mut row = future("saved");
    row["definition"] = json!(String::from_utf8(Motion::default().save().unwrap()).unwrap());
    row["panels"] = json!([]);
    save(root, RECIPES, json!({"version":1,"presets":[row]}));
    let layout = json!({
        "gridCells":[
            {"id":"placement-a","x":1,"y":1,"width":1,"height":1},
            {"id":"placement-b","x":2,"y":1,"width":2,"height":1}
        ],
        "presetLayoutRoster":[
            {"placementId":"placement-a","presetRefId":"saved"},
            {"placementId":"placement-b","presetRefId":"ppi:saved"}
        ]
    });
    let panel = "workspaces/workspace-2.json";
    save(root, panel, layout.clone());
    let pack = fixture.export();
    let copy = fixture.import(&pack, &fixture.directory("copy")).unwrap();
    for path in [root, &copy] {
        let board = Board::read(path, 2).unwrap().unwrap();
        assert_eq!(board.registration("placement-a"), Some("saved"));
        assert_eq!(board.registration("placement-b"), Some("saved"));
        assert_eq!(library::recipes(path, 2).unwrap().len(), 2);
        assert_eq!(library::named_recipes(path).unwrap().len(), 1);
        assert!(load_ffx(path, 2).unwrap().is_empty());
        assert_eq!(document(path, panel), layout);
    }
    let mut approvals = Panel::default();
    approvals.set_visible(true);
    let ticket = library::request_removal(&mut approvals, &entry(&copy, "saved")).unwrap();
    library::confirm_removal(&copy, approvals.answer(&ticket, true).unwrap()).unwrap();
    assert!(Board::read(&copy, 2)
        .unwrap()
        .unwrap()
        .cells()
        .next()
        .is_none());
    assert!(library::named_recipes(&copy).unwrap().is_empty());
    assert_eq!(document(root, panel), layout);
}

#[test]
fn omitted_dependencies_and_unsupported_formats_do_not_reach_selection_or_execution() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    for (name, content) in [
        ("caption.jsx", "#include \"helper.jsx\""),
        ("binary.jsxbin", "@JSXBIN"),
        ("clip.mov", "media"),
        ("effect.aex", "plugin"),
    ] {
        let path = format!("assets/workspace/{name}");
        fs::write(root.join(&path), content).unwrap();
        library::create(root, name, New::Local(path.into())).unwrap();
    }
    let helper = "assets/workspace/helper.jsx";
    fs::write(root.join(helper), "// fixture dependency").unwrap();
    let pack = fixture.export();
    let restored = fixture
        .import(&pack, &fixture.directory("destination"))
        .unwrap();
    assert!(!restored.join(helper).exists());
    let entries = library::entries(&restored).unwrap();
    assert_eq!(entries.len(), 4);
    for row in entries {
        if row.kind == "script" {
            assert!(Review::inspect_with(&restored, row, || panic!(
                "unsupported script reached host"
            ))
            .is_err());
        } else {
            assert!(destination(&row).is_err());
            assert!(!restored.join(row.path.unwrap()).exists());
        }
    }
}
