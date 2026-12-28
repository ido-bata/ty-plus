use super::{Installation, Store, STATE};
use crate::{
    fixtures::{archive, package, PIN},
    Target,
};
use serde_json::{json, Value};
use std::{
    fs, io,
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
};

const MAC: Target = Target::MacArm64;
const SETTINGS: &str = "settings/app.json";
const ORIGINAL: &[u8] = br#"{"language":"ja"}"#;
const NATIVE: &[u8] = br#"{"language":"en"}"#;
use ty_plus_workspace::generation::Running;

fn plugin(pair: &Installation) -> PathBuf {
    pair.distribution
        .as_ref()
        .unwrap()
        .join(crate::fixtures::MAC)
}

#[test]
fn failed_first_panel_cannot_loop_or_approve_the_worker_only_trial() {
    let (_tmp, root, old) = setup();
    let open = || Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let mut store = open();
    let first = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    fs::write(first.workspace.join(SETTINGS), NATIVE).unwrap();
    let second = run(&mut store, "0.16.0", |_| Ok(())).unwrap();
    drop(store);
    assert!(
        Running::open_panel(&plugin(&second), "0.16.0", |_| Err(io::Error::other(
            "worker exited"
        )))
        .is_err()
    );
    assert!(Running::open_panel(&plugin(&second), "0.16.0", |_| panic!(
        "repeated failed startup"
    ))
    .is_err());
    let store = open();
    assert_eq!(store.current().unwrap(), first);
    drop(store);
    assert!(Running::attach(&plugin(&second), "0.16.0").is_err());
    let panel = Running::open_panel(&plugin(&first), "0.15.0", |_| Ok(())).unwrap();
    let message = panel.update_notice().unwrap();
    assert!(message.contains("First startup failed") && message.contains("Check now"));
    assert_eq!(
        fs::read(panel.workspace().unwrap().join(SETTINGS)).unwrap(),
        NATIVE
    );
    assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
    drop(panel);
    let repeated = Running::open_panel(&plugin(&first), "0.15.0", |_| Ok(())).unwrap();
    assert_eq!(repeated.workspace().unwrap(), first.workspace);
}

#[test]
fn restart_after_provisional_publication_restores_both_previous_components() {
    let (_tmp, root, old) = setup();
    let open = || Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let mut store = open();
    let first = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    let before = super::read(&root.join(STATE)).unwrap();
    let second = run(&mut store, "0.16.0", |_| Ok(())).unwrap();
    let mut interrupted = super::read(&root.join(STATE)).unwrap();
    interrupted["trial"] = interrupted["active"].clone();
    interrupted["prior"] = before.clone();
    store.write(&interrupted).unwrap();
    drop(store);
    assert!(Running::attach(&plugin(&second), "0.16.0").is_err());
    assert!(Running::attach(&plugin(&first), "0.15.0").is_err());
    let recovered = open();
    assert_eq!(recovered.current().unwrap(), first);
    assert_eq!(super::read(&root.join(STATE)).unwrap(), before);
    drop(recovered);
    let session = Running::open_panel(&plugin(&first), "0.15.0", |_| Ok(())).unwrap();
    assert!(session.update_notice().unwrap().contains("interrupted"));
}

#[test]
fn rollback_preserves_a_busy_workspace_and_its_writer() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let current = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    let lock = current.workspace.join("locks/persistence.lock");
    fs::create_dir_all(&lock).unwrap();
    assert!(store.rollback().is_err());
    assert_eq!(store.current().unwrap(), current);
    assert!(lock.is_dir());
    assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
}

#[test]
fn updater_waits_until_the_last_panel_process_exits() {
    use std::{
        io::{Read, Write},
        process::{Command, Stdio},
        thread,
        time::{Duration, Instant},
    };
    const IMAGE: &str = "TY_PLUS_TEST_WRITER_GUARD";
    const READY: &str = "TY_PLUS_TEST_WRITER_READY";
    if let Some(image) = std::env::var_os(IMAGE) {
        let guard = Running::attach(Path::new(&image), "0.15.0").unwrap();
        fs::write(PathBuf::from(std::env::var_os(READY).unwrap()), b"attached").unwrap();
        let mut one = [0];
        io::stdin().read_exact(&mut one).unwrap();
        assert_eq!(one, [1]);
        drop(guard);
        return;
    }
    let (_tmp, root, old) = setup();
    let open = || Store::open(&root, &old, "0.14.0", MAC);
    let first = run(&mut open().unwrap(), "0.15.0", |_| Ok(())).unwrap();
    let mut children = Vec::new();
    for number in 0..2 {
        let ready = root.join(format!("writer-{number}"));
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "store::trial::updater_waits_until_the_last_panel_process_exits",
            ])
            .env(IMAGE, plugin(&first))
            .env(READY, &ready)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let start = Instant::now();
        while !ready.is_file() {
            assert!(child.try_wait().unwrap().is_none());
            assert!(start.elapsed() < Duration::from_secs(10));
            thread::sleep(Duration::from_millis(10));
        }
        children.push(child);
    }
    for mut child in children {
        assert!(open().is_err());
        child.stdin.take().unwrap().write_all(&[1]).unwrap();
        assert!(child.wait().unwrap().success());
    }
    assert_eq!(open().unwrap().current().unwrap(), first);
}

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
    let update = store.check_updates(&json!([release]))?.unwrap();
    store.attempt(&update, &raw, PIN, |_, _, _| Ok(PIN.into()), check)
}

#[test]
fn trial_response_does_not_approve_a_changed_distribution_or_workspace() {
    for relative in [
        "distribution/TyPlus.bundle/Contents/MacOS/TyPlus",
        "ty-plus/presets/presets.json",
    ] {
        let (_tmp, root, old) = setup();
        let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
        let first = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
        let result = run(&mut store, "0.16.0", |trial| {
            fs::write(trial.workspace.parent().unwrap().join(relative), b"changed")?;
            Ok(())
        });
        assert!(result.is_err(), "a changed {relative} was activated");
        assert_eq!(store.current().unwrap(), first);
        assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
    }
}

#[test]
fn trial_response_cannot_commit_while_an_old_data_writer_is_active() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let first = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    let lock = first.workspace.join("locks/persistence.lock");
    let result = run(&mut store, "0.16.0", |_| {
        fs::create_dir_all(&lock)?;
        Ok(())
    });
    assert!(result.is_err(), "an active writer was ignored");
    assert_eq!(store.current().unwrap(), first);
    assert!(lock.is_dir());
}

#[test]
fn fresh_installation_can_upgrade_without_a_cep_workspace() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::fresh(root.path(), MAC).unwrap();
    assert!(store.current().is_err());
    let first = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    fs::write(first.workspace.join(SETTINGS), NATIVE).unwrap();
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
        Ok(())
    })
    .unwrap();
    fs::write(active.workspace.join(SETTINGS), NATIVE).unwrap();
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
    let first = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    fs::write(first.workspace.join(SETTINGS), NATIVE).unwrap();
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
    let next = run(&mut store, "0.16.0", |_| Ok(())).unwrap();
    fs::write(next.workspace.join(SETTINGS), ORIGINAL).unwrap();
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
    let update = store.check_updates(&json!([release])).unwrap().unwrap();
    let never = |_: &Installation| -> io::Result<()> { panic!("Cannot attempt startup") };
    fn unsigned(_: Target, _: &Path, _: &Path) -> io::Result<String> {
        Err(io::Error::other("Mock rejected signature"))
    }
    assert!(store.attempt(&update, &raw, PIN, unsigned, never).is_err());
    assert_eq!(state(), before);
    raw.pop();
    assert!(store.update(&update, &raw, PIN, never).is_err());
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

#[test]
fn selection_uses_the_active_copy_and_expires_before_download_or_commit() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let active = run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    let path = active.workspace.join(SETTINGS);
    let set = |name: &str| {
        fs::write(&path, json!({"ui": {"updateChannel":name}}).to_string()).unwrap();
    };
    let release = |version| archive(MAC, version, package(MAC, version));
    let (beta, data) = release("0.17.0-beta.10");
    let list = json!([
        release("0.18.0-insider.1").0,
        beta,
        release("0.16.0").0,
        release("0.17.0-beta.2").0
    ]);
    for (channel, version) in [
        ("insider", "0.18.0-insider.1"),
        ("stable", "0.16.0"),
        ("beta", "0.17.0-beta.10"),
    ] {
        set(channel);
        let update = store.check_updates(&list).unwrap().unwrap();
        assert_eq!(update.subscription(), channel);
        assert_eq!(update.candidate().version().to_string(), version);
    }
    assert!(store.check_updates(&json!([])).unwrap().is_none());
    assert!(store.check_updates(&json!({"releases":list})).is_err());
    assert!(store.check_updates(&json!([beta, beta])).is_err());
    let update = store.check_updates(&list).unwrap().unwrap();
    let original = fs::read(root.join(STATE)).unwrap();
    set("stable");
    assert!(store
        .attempt(
            &update,
            &data,
            PIN,
            |_, _, _| panic!("stale signature request"),
            |_| panic!("stale trial")
        )
        .is_err());
    set("beta");
    assert!(store
        .attempt(
            &update,
            &data,
            PIN,
            |_, _, _| Ok(PIN.into()),
            |_| {
                set("stable");
                Ok(())
            }
        )
        .is_err());
    assert_eq!(fs::read(root.join(STATE)).unwrap(), original);
    assert_eq!(fs::read(old.join(SETTINGS)).unwrap(), ORIGINAL);
}

#[test]
fn absent_channel_inherits_the_build_but_invalid_settings_block_requests() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0-beta.1", MAC).unwrap();
    assert_eq!(store.subscription().unwrap(), "beta");
    let path = old.join(SETTINGS);
    let (release, raw) = archive(MAC, "0.15.0", package(MAC, "0.15.0"));
    let feed = json!([release]);
    let update = store.check_updates(&feed).unwrap().unwrap();
    for malformed in [
        "{",
        "[]",
        "null",
        r#"{"ui":[]}"#,
        r#"{"ui":{"updateChannel":null}}"#,
        r#"{"ui":{"updateChannel":"nightly"}}"#,
        r#"{"ui":{"updateChannel":3}}"#,
    ] {
        fs::write(&path, malformed).unwrap();
        assert!(store.subscription().is_err());
        assert!(store.check_updates(&feed).is_err());
        assert!(store
            .attempt(
                &update,
                &raw,
                PIN,
                |_, _, _| panic!("unexpected signing probe"),
                |_| panic!("unexpected trial")
            )
            .is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), malformed);
    }
}

#[test]
fn accepted_download_is_bound_to_the_workspace_and_installed_generation() {
    let (_tmp, root, old) = setup();
    let mut store = Store::open(&root, &old, "0.14.0", MAC).unwrap();
    let (release, raw) = archive(MAC, "0.16.0", package(MAC, "0.16.0"));
    let selected = store.check_updates(&json!([release])).unwrap().unwrap();
    let stale = |store: &mut Store| {
        assert!(store
            .attempt(
                &selected,
                &raw,
                PIN,
                |_, _, _| panic!("wrong generation"),
                |_| panic!("unexpected trial")
            )
            .is_err());
    };
    let (_other, root2, old2) = setup();
    stale(&mut Store::open(&root2, &old2, "0.14.0", MAC).unwrap());
    run(&mut store, "0.15.0", |_| Ok(())).unwrap();
    stale(&mut store);
}
