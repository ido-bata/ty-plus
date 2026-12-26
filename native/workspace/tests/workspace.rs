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
            json!({"version":1,"presets":[{"id":"p","filePath":"presets/assets/a.ffx","type":"preset","title":"Motion","descriptionImage":"presets/assets/i.png"}]}),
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
    let (_run, old, session) = roots();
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
        assert!(panel
            .place("widget-search", rect, |_| Err(io::Error::other(
                "disk full"
            )))
            .is_err());
        assert!(!panel.undo(save).unwrap());
        assert_eq!(panel.document(), load().document());
        assert!(panel.place("widget-search", rect, save).unwrap());
        assert_eq!(load().document()["gridCells"][0]["x"], 4);
        assert!(panel
            .undo(|_| Err(io::Error::other("write failure")))
            .is_err());
        assert!(panel.undo(save).unwrap());
        assert_eq!(fs::read(&file).unwrap(), before);
        assert!(panel.redo(|_| Err(io::Error::other("disk full"))).is_err());
        assert_eq!(panel.document(), load().document());
        assert!(panel.redo(save).unwrap());
        assert_eq!(load().document()["gridCells"][0]["height"], 2);
        assert_eq!(fs::read(old.join(&name)).unwrap(), before);
    }
}

#[test]
fn reject_missing_targets_and_unsafe_sources() {
    let (_run, old, session) = roots();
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

fn roots() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1088");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let old = run.path().join("old");
    let session = run.path().join("native");
    fs::create_dir(&session).unwrap();
    fixture(&old);
    (run, old, session)
}

#[test]
fn duplicate_placements_share_one_preset() {
    let (_run, old, session) = roots();
    let layout = json!({
        "gridCells":[
            {"id":"second","x":3,"y":2,"width":1,"height":1},
            {"id":"first","x":1,"y":1,"width":1,"height":1}
        ],
        "presetLayoutRoster":[
            {"placementId":"first","presetRefId":"p"},
            {"placementId":"second","presetRefId":"p"}
        ]
    });
    let path = "workspaces/workspace-1.json";
    fs::write(old.join(path), layout.to_string()).unwrap();
    let new = migrate(&old, &session).unwrap();
    assert_eq!(
        fs::read(new.join(path)).unwrap(),
        fs::read(old.join(path)).unwrap()
    );
}

#[test]
fn managed_absolute_asset_survives_loss_of_original() {
    let (_run, old, session) = roots();
    let asset = "downloads/motion.ffx";
    fs::create_dir(old.join("downloads")).unwrap();
    fs::write(old.join(asset), [42]).unwrap();
    let catalog = "presets/presets.json";
    let data = json!({"version":1,"presets":[{"id":"p","type":"preset","title":"Motion","filePath":old.join(asset)}]});
    fs::write(old.join(catalog), data.to_string()).unwrap();
    let new = migrate(&old, &session).unwrap();
    assert_eq!(
        fs::read_to_string(old.join(catalog)).unwrap(),
        data.to_string()
    );
    fs::rename(&old, old.with_file_name("offline")).unwrap();
    let migrated: serde_json::Value =
        serde_json::from_slice(&fs::read(new.join(catalog)).unwrap()).unwrap();
    let path = new.join(migrated["presets"][0]["filePath"].as_str().unwrap());
    assert_eq!(path, new.join(asset));
    assert_eq!(fs::read(path).unwrap(), [42]);
}

#[test]
fn group_member_cannot_be_a_widget() {
    let (_run, old, session) = roots();
    let data = json!({"version":1,"groups":[{"id":"g","presetIds":["widget-search"]}]});
    fs::write(old.join("groups/groups.json"), data.to_string()).unwrap();
    assert!(migrate(&old, &session).is_err());
    assert!(!session.join("ty-plus").exists());
}

#[test]
fn live_writers_block_migration_and_transient_files_are_never_copied() {
    let (_run, old, session) = roots();
    let owner = old.join("locks/persistence.lock");
    fs::create_dir_all(&owner).unwrap();
    fs::write(owner.join("owner.json"), "busy").unwrap();
    assert!(migrate(&old, &session).is_err());
    assert_eq!(
        fs::read_to_string(owner.join("owner.json")).unwrap(),
        "busy"
    );
    assert_eq!(fs::read_dir(&session).unwrap().count(), 0);
    fs::rename(&owner, owner.with_file_name("persistence.lock.orphan")).unwrap();

    fs::create_dir(old.join("control")).unwrap();
    let lock = fs::File::create_new(old.join("control/operation.lock")).unwrap();
    fs2::FileExt::try_lock_exclusive(&lock).unwrap();
    assert!(migrate(&old, &session).is_err());
    drop(lock);
    let partial_write = "presets/presets.json.tmp-7-3-abcdef";
    fs::write(old.join(partial_write), "partial").unwrap();
    let interrupted = session.join(".migration-interrupted");
    fs::create_dir(&interrupted).unwrap();
    fs::write(interrupted.join("partial"), "unverified").unwrap();
    let new = migrate(&old, &session).unwrap();
    for path in ["locks", "control/operation.lock", partial_write] {
        assert!(old.join(path).exists());
        assert!(!new.join(path).exists());
    }
    assert!(!new.join("partial").exists());
    assert!(interrupted.join("partial").exists());
    assert_eq!(
        migrate(&old, &session).unwrap_err().kind(),
        io::ErrorKind::AlreadyExists
    );
}

#[test]
fn existing_empty_destination_is_never_claimed() {
    let (_run, old, session) = roots();
    fs::create_dir(session.join("ty-plus")).unwrap();
    assert!(migrate(&old, &session).is_err());
    assert_eq!(fs::read_dir(session.join("ty-plus")).unwrap().count(), 0);
}

#[test]
fn missing_panels_are_not_rewritten_and_corruption_is_never_treated_as_empty() {
    let (_run, old, session) = roots();
    let path = old.join("workspaces/workspace-3.json");
    for value in [
        "{",
        "null",
        "{}",
        r#"{"gridCells":[{}]}"#,
        r#"{"gridCells":[],"presetLayoutRoster":{}}"#,
        r#"{"gridCells":[{"id":"other","x":0,"y":0,"width":1,"height":1}],"presetLayoutRoster":[{"placementId":"other","presetRefId":"g"}]}"#,
    ] {
        fs::write(&path, value).unwrap();
        assert!(migrate(&old, &session).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), value);
        assert!(!session.join("ty-plus").exists());
    }
    fs::write(&path, "  \n").unwrap();
    fs::remove_file(old.join("workspaces/workspace-5.json")).unwrap();
    let new = migrate(&old, &session).unwrap();
    assert!(Layout::read(&new, 3).unwrap().is_none());
    assert!(Layout::read(&new, 5).unwrap().is_none());
    assert!(!new.join("workspaces/workspace-5.json").exists());
    assert!(Layout::read(&new, 6).is_err());
}

#[test]
fn failed_copy_is_not_published_and_retry_succeeds_once() {
    let (_run, old, session) = roots();
    let mut nested = old.join("assets");
    for _ in 0..65 {
        nested.push("x");
    }
    fs::create_dir_all(&nested).unwrap();
    assert!(migrate(&old, &session).is_err());
    assert_eq!(fs::read_dir(&session).unwrap().count(), 0);
    assert!(!old.join("locks").exists());
    fs::remove_dir_all(old.join("assets")).unwrap();
    let original = old.join("presets/assets/a.ffx");
    fs::remove_file(&original).unwrap();
    assert!(migrate(&old, &session).is_err());
    fs::write(&original, [0, 1, 2]).unwrap();
    assert!(migrate(&old, &session).is_ok());
    assert_eq!(fs::read_dir(&session).unwrap().count(), 1);
}
