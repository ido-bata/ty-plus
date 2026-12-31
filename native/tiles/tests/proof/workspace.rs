use serde_json::json;
use std::{
    fs,
    path::{Path, PathBuf},
};
use ty_plus_operations::Definition;
use ty_plus_tiles::{
    library::{self, Edit},
    settings::Settings,
};

pub fn workspace(light: bool) -> (tempfile::TempDir, PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/proof");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = ty_plus_workspace::migration::create(run.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    // Opening the workspace reapplies its appearance, overriding the initial context.
    let snapshot = ty_plus_tiles::preferences::Snapshot::read(&root).unwrap();
    let mut settings = snapshot.current().unwrap();
    use ty_plus_tiles::preferences::Mode;
    settings.palette.mode = if light { Mode::Light } else { Mode::Dark };
    snapshot
        .edit(settings)
        .apply(&root, || root.join(".ty-plus-test-copy").is_file())
        .unwrap();
    crate::fixture::package_fixture::retired(&root);
    fs::create_dir_all(root.join("assets/workspace")).unwrap();
    for name in ["fade-in", "ease-out", "subtitle"] {
        fs::write(
            root.join(format!("assets/workspace/{name}.ffx")),
            if name == "fade-in" {
                &b"old"[..]
            } else {
                &b"fixture"[..]
            },
        )
        .unwrap();
    }
    fs::write(root.join("assets/workspace/review.js"), "// fixture").unwrap();
    let presets = json!({"version":1,"presets":[
        {"id":"fade-in","type":"preset","filePath":"assets/workspace/fade-in.ffx","title":"Fade in · 12 f"},
        {"id":"ease-out","type":"preset","filePath":"assets/workspace/ease-out.ffx","title":"Ease out title"},
        {"id":"subtitle","type":"preset","filePath":"assets/workspace/subtitle.ffx","title":"字幕フェード · Subtitle fade"},
        {"id":"review","type":"script","title":"Review selection","filePath":"assets/workspace/review.js"}
    ]});
    fs::write(root.join("presets/presets.json"), presets.to_string()).unwrap();
    let widgets = json!({"version":1,"widgets":[
        {"id":"align","type":"align"},
        {"id":"anchor","type":"anchor-point"},
        {"id":"info","type":"info"},
        {"id":"easing","type":"easing"},
        {"id":"quick","type":"quick-actions"},
        {"id":"search","type":"search"},
        {"id":"lock","type":"layout-lock"}
    ]});
    fs::write(root.join("widgets/widgets.json"), widgets.to_string()).unwrap();
    for panel in 1..=5 {
        let (items, placements) = match panel {
            1 => (
                r#"[
                    {"id":"tile-fade","x":0,"y":0,"width":2,"height":1},
                    {"id":"tile-ease","x":2,"y":0,"width":1,"height":1},
                    {"id":"tile-sub","x":0,"y":1,"width":1,"height":1},
                    {"id":"wsi:align","x":1,"y":1,"width":1,"height":1},
                    {"id":"wsi:search","x":2,"y":1,"width":1,"height":1},
                    {"id":"wsi:quick","x":0,"y":2,"width":1,"height":1},
                    {"id":"wsi:lock","x":1,"y":2,"width":1,"height":1},
                    {"id":"tile-review","x":2,"y":2,"width":1,"height":1}
                ]"#,
                r#"[
                    {"placementId":"tile-fade","presetRefId":"fade-in"},
                    {"placementId":"tile-ease","presetRefId":"ease-out"},
                    {"placementId":"tile-sub","presetRefId":"subtitle"},
                    {"placementId":"tile-review","presetRefId":"review"}
                ]"#,
            ),
            2 => (
                r#"[
                    {"id":"tile-fade2","x":0,"y":0,"width":1,"height":1},
                    {"id":"wsi:search","x":1,"y":0,"width":1,"height":1}
                ]"#,
                r#"[{"placementId":"tile-fade2","presetRefId":"fade-in"}]"#,
            ),
            _ => ("[]", "[]"),
        };
        let layout = json!({
            "version":2,
            "items":serde_json::from_str::<serde_json::Value>(items).unwrap(),
            "presetLayoutRoster":serde_json::from_str::<serde_json::Value>(placements).unwrap()
        });
        fs::write(
            root.join(format!("workspaces/workspace-{panel}.json")),
            layout.to_string(),
        )
        .unwrap();
    }
    // Saved fade/easing settings power the Quick tool and the shelf shortcuts.
    let motion = ty_plus_operations::motion::Motion {
        interval: 3,
        duration: 6,
        order: ty_plus_operations::motion::Order::BottomFirst,
    };
    let curve = ty_plus_operations::easing::Curve {
        outgoing: ty_plus_operations::easing::Handle {
            kind: ty_plus_operations::easing::Kind::Bezier,
            slope: 0.75,
            influence: 40.,
        },
        incoming: ty_plus_operations::easing::Handle {
            kind: ty_plus_operations::easing::Kind::Bezier,
            slope: 0.25,
            influence: 30.,
        },
        label: None,
    };
    Settings::read(&root)
        .replace("motion", &motion.save().unwrap(), || root.is_dir())
        .unwrap()
        .replace("easing", &curve.save().unwrap(), || root.is_dir())
        .unwrap();
    // Named saved operations for the Quick tool and the shelf's recipe row.
    for (title, kind) in [("Caption fade", "motion"), ("Title ease", "easing")] {
        let id = library::capture_settings(&root, title, kind).unwrap();
        let entry = library::entries(&root)
            .unwrap()
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap();
        if kind == "motion" {
            library::edit(&root, &entry, Edit::Place(1)).unwrap();
        }
    }
    (run, root)
}
