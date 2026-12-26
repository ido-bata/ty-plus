use super::{Installation, Store, STATE};
use crate::{
    fixtures::{archive, package, PIN},
    Target,
};
use serde_json::Value;
use std::{
    fs, io,
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
};

const MAC: Target = Target::MacArm64;
const SETTINGS: &str = "settings/app.json";
const ORIGINAL: &[u8] = br#"{"language":"ja"}"#;
const NATIVE: &[u8] = br#"{"language":"en"}"#;

fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let original = tmp.path().join("cep");
    let root = tmp.path().join("native");
    fs::create_dir(&root).unwrap();
    for (name, body) in [
        ("presets/presets.json", r#"{"version":1,"presets":[]}"#),
        ("groups/groups.json", r#"{"version":1,"groups":[]}"#),
        ("widgets/widgets.json", r#"{"version":1,"widgets":[]}"#),
        (SETTINGS, std::str::from_utf8(ORIGINAL).unwrap()),
    ] {
        let path = original.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }
    (tmp, root, original)
}

fn run(
    store: &mut Store,
    version: &str,
    check: impl FnOnce(&Installation) -> io::Result<()>,
) -> io::Result<Installation> {
    let (release, raw) = archive(MAC, version, package(MAC, version));
    store.attempt(
        &release,
        "stable",
        &raw,
        PIN,
        |_, _, _| Ok(PIN.into()),
        check,
    )
}

#[test]
fn fresh_installation_can_upgrade_without_a_cep_workspace() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::fresh(root.path(), MAC).unwrap();
    assert!(store.current().is_err());
    run(&mut store, "0.15.0", |trial| {
        fs::write(trial.workspace.join(SETTINGS), NATIVE)
    })
    .unwrap();
    let second = run(&mut store, "0.16.0", |_| Ok(())).unwrap();
    assert_eq!(fs::read(second.workspace.join(SETTINGS)).unwrap(), NATIVE);
    assert_eq!(store.rollback().unwrap().version, "0.15.0");
}

#[test]
fn copy_on_upgrade_and_return_to_the_untouched_original() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let active = run(&mut store, "0.15.0", |trial| {
        assert_eq!(fs::read(trial.workspace.join(SETTINGS))?, ORIGINAL);
        fs::write(trial.workspace.join(SETTINGS), NATIVE)
    })
    .unwrap();
    assert!(active.distribution.unwrap().join("TyPlus.bundle").is_dir());
    assert_eq!(
        fs::read(store.current().unwrap().workspace.join(SETTINGS)).unwrap(),
        NATIVE
    );
    let restored = store.rollback().unwrap();
    assert_eq!(restored.workspace, old.canonicalize().unwrap());
    assert!(restored.distribution.is_none());
    assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
}

#[test]
fn recover_after_interrupted_validation_then_retry_and_roll_back_both_components() {
    let (_tmp, root, old) = setup();
    let open = || Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let mut store = open();
    let first = run(&mut store, "0.15.0", |trial| {
        fs::write(trial.workspace.join(SETTINGS), NATIVE)
    })
    .unwrap();
    let interrupted = catch_unwind(AssertUnwindSafe(|| {
        run(&mut store, "0.16.0", |trial| {
            assert_eq!(fs::read(trial.workspace.join(SETTINGS))?, NATIVE);
            fs::write(trial.workspace.join(SETTINGS), b"incomplete")?;
            panic!("Simulated interruption after writing the pending marker")
        })
    }));
    assert!(interrupted.is_err());
    drop(store);
    let pending: Value = serde_json::from_slice(&fs::read(root.join(STATE)).unwrap()).unwrap();
    assert!(pending["trial"].is_string());
    let mut store = open();
    let restored = store.current().unwrap();
    assert_eq!(restored.distribution, first.distribution);
    assert_eq!(restored.workspace, first.workspace);
    assert_eq!(fs::read(restored.workspace.join(SETTINGS)).unwrap(), NATIVE);
    run(&mut store, "0.16.0", |trial| {
        fs::write(trial.workspace.join(SETTINGS), ORIGINAL)
    })
    .unwrap();
    assert_eq!(store.current().unwrap().version, "0.16.0");
    let previous = store.rollback().unwrap();
    assert_eq!(previous.version, "0.15.0");
    assert_eq!(previous.distribution, first.distribution);
    assert_eq!(fs::read(previous.workspace.join(SETTINGS)).unwrap(), NATIVE);
    assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
}

#[test]
fn failures_during_download_inspection_copy_or_startup_preserve_the_active_pair() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let state = || fs::read(root.join(STATE)).unwrap();
    let before = state();
    let (release, mut raw) = archive(MAC, "0.15.0", package(MAC, "0.15.0"));
    let never = |_: &Installation| -> io::Result<()> { panic!("Cannot attempt startup") };
    fn unsigned(_: Target, _: &Path, _: &Path) -> io::Result<String> {
        Err(io::Error::other("Mock rejected signature"))
    }
    assert!(store
        .attempt(&release, "stable", &raw, PIN, unsigned, never)
        .is_err());
    assert_eq!(state(), before);
    raw.pop();
    assert!(store.update(&release, "stable", &raw, PIN, never).is_err());
    assert_eq!(state(), before);
    fs::write(old.join("presets/presets.json"), b"[]").unwrap();
    assert!(run(&mut store, "0.15.0", never).is_err());
    assert_eq!(state(), before);
    fs::write(
        old.join("presets/presets.json"),
        br#"{"version":1,"presets":[]}"#,
    )
    .unwrap();
    assert!(run(&mut store, "0.15.0", |_| Err(io::Error::other(
        "Cannot start"
    )))
    .is_err());
    assert_eq!(state(), before);
    assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
}
