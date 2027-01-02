use super::*;
use crate::migration;
use serde_json::json;
use std::{cell::Cell, fs, path::PathBuf};
use tempfile::TempDir;

struct Fixture {
    _temp: TempDir,
    store: PathBuf,
    image: PathBuf,
    workspace: PathBuf,
}

fn install(platform: &str, migrate: bool) -> Fixture {
    let temp = tempfile::tempdir().unwrap();
    let base = temp.path().canonicalize().unwrap();
    let store = base.join("store");
    let slot = store.join("slot-current");
    let distribution = slot.join("distribution");
    let windows = platform == "windows";
    let image = distribution.join(if windows { WINDOWS } else { MAC });
    fs::create_dir_all(image.parent().unwrap()).unwrap();
    if !windows {
        fs::create_dir_all(distribution.join("TyPlus.bundle/Contents/Resources")).unwrap();
    }
    fs::write(&image, b"image").unwrap();
    let manifest = json!({
        "format":"ty-plus.native/1", "platform":platform, "profile":"release", "e2e":false,
        "releaseVersion":"0.15.0-beta.3", "plugin":format!("{:x}", Sha256::digest(b"image")),
        "worker":"ab".repeat(32)
    });
    fs::write(distribution.join("native.json"), manifest.to_string()).unwrap();
    let workspace = if migrate {
        let original = migration::create(&base).unwrap();
        fs::write(original.join("settings/app.json"), b"{\"version\":2}").unwrap();
        migration::migrate(&original, &slot).unwrap()
    } else {
        migration::create(&slot).unwrap()
    };
    let original = base.join("ty-plus");
    let source = migrate.then(|| {
        format!(
            "{:x}",
            Sha256::digest(original.as_os_str().as_encoded_bytes())
        )
    });
    let state = json!({
        "source":{"platform":platform, "version":if migrate {"0.14.0"} else {"0.0.0"}, "root":source},
        "active":"slot-current", "previous":migrate.then_some("cep"), "trial":null
    });
    fs::write(store.join("activation.json"), state.to_string()).unwrap();
    fs::write(store.join("update.lock"), []).unwrap();
    Fixture {
        _temp: temp,
        store,
        image,
        workspace,
    }
}

#[test]
fn attach_only_to_the_committed_pair_and_exclude_updates_until_exit() {
    for (platform, migrate) in [("macos", true), ("windows", false)] {
        let fixture = install(platform, migrate);
        let open = || Running::attach(&fixture.image, "0.15.0");
        let running = open().unwrap();
        assert_eq!(running.workspace().unwrap(), fixture.workspace);
        assert_eq!(running.subscription().unwrap(), Channel::Beta);
        assert!(!fixture.workspace.join(".ty-plus-test-copy").exists());
        let lock = File::options()
            .read(true)
            .write(true)
            .open(fixture.store.join("update.lock"))
            .unwrap();
        assert!(fs2::FileExt::try_lock_exclusive(&lock).is_err());
        Subscription::read(&fixture.workspace)
            .unwrap()
            .save(running.workspace().unwrap(), Channel::Insider, || {
                running
                    .workspace()
                    .is_ok_and(|path| path == fixture.workspace)
            })
            .unwrap();
        assert_eq!(open().unwrap().subscription().unwrap(), Channel::Insider);
        if migrate {
            let original = fixture.store.parent().unwrap().join("ty-plus");
            assert_eq!(
                fs::read(original.join("settings/app.json")).unwrap(),
                b"{\"version\":2}"
            );
            assert!(!original.join(".ty-plus-test-copy").exists());
        }
        drop(running);
        fs2::FileExt::try_lock_exclusive(&lock).unwrap();
        assert!(open().is_err());
        drop(lock);
        fs::write(fixture.workspace.join(".ty-plus-test-copy"), []).unwrap();
        assert!(open().is_err());
    }
}

#[test]
fn changed_or_unconfirmed_installations_never_gain_workspace_access() {
    let fixture = install("macos", false);
    let open = || Running::attach(&fixture.image, "0.15.0");
    let running = open().unwrap();
    assert!(Running::attach(&fixture.image, "0.14.0").is_err());
    let path = fixture.store.join("activation.json");
    let saved = fs::read(&path).unwrap();
    for (field, bad) in [
        ("active", json!("cep")),
        ("active", json!("slot-replaced")),
        ("active", json!("slot-../../current")),
        ("trial", json!("slot-unconfirmed")),
        ("source", json!({"platform":"windows"})),
    ] {
        let mut modified: Value = serde_json::from_slice(&saved).unwrap();
        modified[field] = bad;
        fs::write(&path, modified.to_string()).unwrap();
        assert!(running.workspace().is_err());
        assert!(open().is_err());
    }
    fs::write(&path, saved).unwrap();
    running
        .verify_worker(running.resources(), &"ab".repeat(32))
        .unwrap();
    assert!(running
        .verify_worker(&fixture.store, &"ab".repeat(32))
        .is_err());
    assert!(running
        .verify_worker(running.resources(), &"cd".repeat(32))
        .is_err());
    fs::write(&fixture.image, b"different").unwrap();
    assert!(running
        .verify_worker(running.resources(), &"ab".repeat(32))
        .is_err());
    assert!(open().is_err());
}

#[test]
fn check_before_contact_and_bind_approval_to_the_original_session() {
    let fixture = install("windows", false);
    let running = Running::attach(&fixture.image, "0.15.0").unwrap();
    let settings = fixture.workspace.join("settings/app.json");
    let set = |name: &str| {
        let doc = json!({"version":2, "ui":{"updateChannel":name}});
        fs::write(&settings, doc.to_string()).unwrap();
    };
    let offer = || {
        running
            .check(|_, _| Ok(Some("approved upload")))
            .unwrap()
            .unwrap()
    };
    for invalid in [
        "{",
        "[]",
        r#"{"version":3}"#,
        r#"{"ui":{"updateChannel":"nightly"}}"#,
    ] {
        fs::write(&settings, invalid).unwrap();
        assert!(running
            .check::<()>(|_, _| panic!("Unexpected network access"))
            .is_err());
    }
    set("beta");
    let obsolete = offer();
    set("stable");
    assert!(obsolete
        .approve::<()>(&running, |_| panic!("Unexpected download"))
        .is_err());
    let switched = Running::attach(&fixture.image, "0.15.0").unwrap();
    assert!(offer()
        .approve::<()>(&switched, |_| panic!("Wrong session"))
        .is_err());
    assert!(running
        .check::<()>(|_, _| {
            set("insider");
            Ok(Some(()))
        })
        .is_err());
    let downloaded = Cell::new(0);
    let current = running
        .check(|subscription, version| {
            assert_eq!(subscription, Channel::Insider);
            assert_eq!(version, "0.15.0-beta.3");
            Ok(Some("specific digest"))
        })
        .unwrap()
        .unwrap();
    assert_eq!(*current.candidate(), "specific digest");
    let staged = current
        .approve(&running, |selected| {
            downloaded.set(downloaded.get() + 1);
            assert_eq!(selected, "specific digest");
            Ok("verified")
        })
        .unwrap();
    assert_eq!(staged, "verified");
    assert_eq!(downloaded.get(), 1);
    assert!(offer()
        .approve(&running, |_| {
            set("stable");
            Ok("expired during verification")
        })
        .is_err());
    let altered = offer();
    let native = running.resources().join("native.json");
    let mut manifest = read(running.resources(), "native.json").unwrap();
    manifest["releaseVersion"] = json!("0.15.0");
    fs::write(native, manifest.to_string()).unwrap();
    assert!(altered
        .approve::<()>(&running, |_| panic!("Obsolete version"))
        .is_err());
}

#[cfg(unix)]
#[test]
fn dropped_attachment_releases_lease_while_an_inherited_descriptor_is_open() {
    use std::process::{Command, Stdio};

    let fixture = install("macos", false);
    let running = Running::attach(&fixture.image, "0.15.0").unwrap();
    let contender = File::options()
        .read(true)
        .write(true)
        .open(fixture.store.join("update.lock"))
        .unwrap();
    let inherited = running._lease.0.try_clone().unwrap();
    let mut child = Command::new("/bin/sleep")
        .arg("30")
        .stdin(Stdio::from(inherited))
        .spawn()
        .unwrap();
    let while_attached = fs2::FileExt::try_lock_exclusive(&contender);
    drop(running);
    let while_child_alive = fs2::FileExt::try_lock_exclusive(&contender);
    let child_alive = child.try_wait().unwrap().is_none();
    let _ = child.kill();
    child.wait().unwrap();

    assert!(child_alive);
    assert_eq!(
        while_attached.unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
    while_child_alive.unwrap();
}
