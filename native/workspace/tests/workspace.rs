use serde_json::json;
use std::{fs, io, path::Path};
use ty_plus_workspace::{
    layout::{Layout, Rect},
    migration::migrate,
};

fn fixture(root: &Path) {
    for dir in [
        "workspaces",
        "settings",
        "presets/assets",
        "groups",
        "widgets",
    ] {
        fs::create_dir_all(root.join(dir)).unwrap();
    }
    for (path, doc) in [
        (
            "presets/presets.json",
            json!({"version":1,"presets":[{"id":"p","filePath":"assets/a.ffx","type":"preset","title":"Motion","descriptionImage":"assets/i.png"}]}),
        ),
        ("settings/app.json", json!({"language":"ja"})),
        (
            "groups/groups.json",
            json!({"version":1,"groups":[{"id":"g","title":"Group","presetIds":["p"]}]}),
        ),
        (
            "widgets/widgets.json",
            json!({"version":1,"widgets":[{"id":"widget-search","type":"search","param":{}}]}),
        ),
    ] {
        fs::write(root.join(path), doc.to_string()).unwrap();
    }
    fs::write(root.join("presets/assets/a.ffx"), [0, 1, 2]).unwrap();
    fs::write(root.join("presets/assets/i.png"), [3, 4, 5]).unwrap();
    for i in 1..=5 {
        fs::write(
            root.join(format!("workspaces/workspace-{i}.json")),
            json!({"gridCells":[{"id":"widget-search","x":0,"y":i,"width":4,"height":1}]})
                .to_string(),
        )
        .unwrap();
    }
}

#[test]
fn copy_validate_publish_and_rollback() {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let old = run.path().join("old");
    let session = run.path().join("native");
    fs::create_dir(&session).unwrap();
    fixture(&old);
    let path = old.join("presets/presets.json");
    let original = fs::read(&path).unwrap();
    fs::write(&path, r#"{"version":42,"presets":[]}"#).unwrap();
    assert!(migrate(&old, &session).is_err());
    assert!(!session.join("ty-plus").exists());
    fs::write(&path, &original).unwrap();
    let new = migrate(&old, &session).unwrap();
    assert_eq!(
        migrate(&old, &session).unwrap_err().kind(),
        io::ErrorKind::AlreadyExists
    );
    for name in [
        "settings/app.json",
        "presets/assets/i.png",
        "presets/assets/a.ffx",
        "groups/groups.json",
        "presets/presets.json",
    ] {
        assert_eq!(
            fs::read(old.join(name)).unwrap(),
            fs::read(new.join(name)).unwrap()
        );
    }
    for i in 1..=5 {
        let name = format!("workspaces/workspace-{i}.json");
        let before = fs::read(old.join(&name)).unwrap();
        let file = new.join(&name);
        assert_eq!(fs::read(&file).unwrap(), before);
        let load =
            || Layout::load(serde_json::from_slice(&fs::read(&file).unwrap()).unwrap()).unwrap();
        let save = |doc: &serde_json::Value| fs::write(&file, doc.to_string());
        let mut panel = load();
        let rect = Rect {
            x: 4,
            y: 9,
            width: 3,
            height: 2,
        };
        assert!(panel.place("widget-search", rect, save).unwrap());
        assert_eq!(load().document()["gridCells"][0]["x"], 4);
        assert!(panel
            .undo(|_| Err(io::Error::other("write failure")))
            .is_err());
        assert!(panel.undo(save).unwrap());
        assert_eq!(fs::read(&file).unwrap(), before);
        assert!(panel.redo(save).unwrap());
        assert_eq!(load().document()["gridCells"][0]["height"], 2);
        assert_eq!(fs::read(old.join(&name)).unwrap(), before);
    }
}

#[test]
fn reject_missing_targets_and_unsafe_sources() {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let old = run.path().join("old");
    let session = run.path().join("native");
    fs::create_dir(&session).unwrap();
    fixture(&old);
    assert!(migrate(&old, &old.join("settings")).is_err());
    let path = old.join("presets/presets.json");
    let original = fs::read(&path).unwrap();
    fs::write(&path, r#"{"version":1,"presets":[]}"#).unwrap();
    assert!(migrate(&old, &session).is_err());
    assert_eq!(fs::read_dir(&session).unwrap().count(), 0);
    fs::write(&path, original).unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&session, old.join("escape")).unwrap();
        assert!(migrate(&old, &session).is_err());
        assert_eq!(fs::read_dir(&session).unwrap().count(), 0);
    }
}
