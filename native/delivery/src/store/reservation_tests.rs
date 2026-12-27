use super::*;
use crate::{
    fixtures::{archive as fixture, package as contents, PIN},
    store::STATE,
};
use std::{
    cell::{Cell, RefCell},
    fs,
    panic::{catch_unwind, AssertUnwindSafe},
    path::PathBuf,
};
use ty_plus_workspace::subscription::{Channel, Subscription};

const MAC: Target = Target::MacArm64;

struct Installed {
    _tmp: tempfile::TempDir,
    root: PathBuf,
    image: PathBuf,
    workspace: PathBuf,
}

fn verified(_: Target, _: &Path, _: &Path) -> io::Result<String> {
    Ok(PIN.into())
}

fn feed(target: Target, version: &str) -> (Value, Vec<u8>) {
    let (row, bytes) = fixture(target, version, contents(target, version));
    (json!([row]), bytes)
}

fn install(target: Target) -> Installed {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    let mut store = Store::fresh(&root, target).unwrap();
    let (listing, bytes) = feed(target, "0.15.0");
    let update = store.check_updates(&listing).unwrap().unwrap();
    let first = store
        .attempt(&update, &bytes, PIN, verified, |_| Ok(()))
        .unwrap();
    let image = first
        .distribution
        .unwrap()
        .join(if target == Target::WindowsX64 {
            "TyPlus.aex"
        } else {
            "TyPlus.bundle/Contents/MacOS/TyPlus"
        });
    Installed {
        _tmp: tmp,
        root,
        image,
        workspace: first.workspace,
    }
}

fn channel(root: &Path, channel: Channel) {
    Subscription::read(root)
        .unwrap()
        .save(root, channel, || root.join("settings").is_dir())
        .unwrap();
}

fn download<'a>(running: &'a Running, target: Target, listing: &Value) -> Download<'a> {
    let Review::Download(download) = Review::check(running, target, || Ok(listing.clone()))
        .unwrap()
        .unwrap()
    else {
        panic!("expected a new offer");
    };
    download
}

fn reserve(f: &Installed, target: Target, listing: &Value, bytes: &[u8]) -> Running {
    let running = Running::attach(&f.image, "0.15.0").unwrap();
    let review = download(&running, target, listing);
    assert_eq!(review.candidate().sha256(), digest(bytes));
    review
        .reserve(
            &running,
            || running.workspace().is_ok_and(|path| path == f.workspace),
            || Ok(listing.clone()),
            |_| Ok(bytes.to_vec()),
        )
        .unwrap();
    assert!(Store::fresh(&f.root, target).is_err());
    assert!(Review::check(&running, target, || panic!("duplicate request")).is_err());
    assert_eq!(running.workspace().unwrap(), f.workspace);
    running
}

#[test]
fn verify_subscription_and_official_target_before_download() {
    let f = install(MAC);
    let running = Running::attach(&f.image, "0.15.0").unwrap();
    let (beta, _) = feed(MAC, "0.16.0-beta.1");
    let (windows, _) = feed(Target::WindowsX64, "0.16.0");
    let (mut zxp, _) = feed(MAC, "0.17.0");
    zxp[0]["assets"][0]["name"] = json!("extension.zxp");
    for wrong in [windows, zxp, beta.clone()] {
        assert!(Review::check(&running, MAC, || Ok(wrong))
            .unwrap()
            .is_none());
    }
    channel(&f.workspace, Channel::Beta);
    let offer = download(&running, MAC, &beta);
    assert_eq!(offer.channel(), "beta");
    channel(&f.workspace, Channel::Insider);
    assert!(offer
        .reserve(
            &running,
            || running.workspace().is_ok_and(|path| path == f.workspace),
            || panic!("expired"),
            |_| panic!("expired")
        )
        .is_err());
    fs::write(f.workspace.join("settings/app.json"), b"{").unwrap();
    assert!(Review::check(&running, MAC, || panic!("invalid settings")).is_err());
    assert!(!f.root.join(PENDING).exists());
}

#[test]
fn dropped_hidden_replaced_corrupt_and_interrupted_downloads_publish_nothing() {
    let f = install(MAC);
    let running = Running::attach(&f.image, "0.15.0").unwrap();
    let (listing, bytes) = feed(MAC, "0.16.0");
    let check = || download(&running, MAC, &listing);
    let before = fs::read(f.root.join(STATE)).unwrap();
    drop(check());
    let open = Cell::new(false);
    let visible = || open.get();
    assert!(check()
        .reserve(&running, visible, || panic!("hidden"), |_| panic!("hidden"))
        .is_err());
    open.set(true);
    let mut changed = listing.clone();
    changed[0]["assets"][0]["digest"] = json!(format!("sha256:{}", "ab".repeat(32)));
    assert!(check()
        .reserve(&running, visible, || Ok(changed), |_| panic!("substituted"))
        .is_err());
    let reload = || Ok(listing.clone());
    assert!(check()
        .reserve(&running, visible, reload, |_| Err(io::Error::other(
            "offline"
        )))
        .is_err());
    assert!(check()
        .reserve(&running, visible, reload, |_| Ok(b"damaged".to_vec()))
        .is_err());
    assert!(check()
        .reserve(&running, visible, reload, |_| {
            open.set(false);
            Ok(bytes.clone())
        })
        .is_err());
    open.set(true);
    assert!(check()
        .reserve(&running, visible, reload, |_| {
            channel(&f.workspace, Channel::Beta);
            Ok(bytes)
        })
        .is_err());
    assert!(!f.root.join(PENDING).exists());
    assert_eq!(fs::read(f.root.join(STATE)).unwrap(), before);
}

#[test]
fn only_an_exclusive_stopped_launcher_can_claim_the_approved_pair_once() {
    for target in [MAC, Target::MacX64, Target::WindowsX64] {
        let f = install(target);
        let (listing, bytes) = feed(target, "0.16.0");
        let settings = f.workspace.join("settings/app.json");
        let saved = br#"{"language":"ja"}"#;
        fs::write(&settings, saved).unwrap();
        let panel = reserve(&f, target, &listing, &bytes);
        drop(panel);
        let writers = Cell::new(1);
        let stopped = || writers.get() == 0;
        let mut store = Store::fresh(&f.root, target).unwrap();
        let result = store.resume_reserved(PIN, stopped, || panic!("busy"), |_| panic!("busy"));
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::WouldBlock);
        writers.set(0);
        assert!(store
            .resume_reserved(
                PIN,
                stopped,
                || Err(io::Error::other("offline")),
                |_| panic!("offline")
            )
            .is_err());
        assert!(f.root.join(PENDING).is_dir());
        let next = store
            .resume_with(
                PIN,
                stopped,
                || Ok(listing),
                verified,
                |trial| {
                    assert_eq!(fs::read(trial.workspace.join("settings/app.json"))?, saved);
                    Ok(())
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(next.version, "0.16.0");
        assert_ne!(next.workspace, f.workspace);
        assert_eq!(store.current().unwrap(), next);
        assert_eq!(store.rollback().unwrap().workspace, f.workspace);
        assert_eq!(fs::read(settings).unwrap(), saved);
        assert!(store
            .resume_reserved(PIN, stopped, || panic!("replay"), |_| panic!("replay"))
            .unwrap()
            .is_none());
    }
}

fn require_new_approval(damage: impl FnOnce(&Path)) {
    let f = install(MAC);
    let (listing, bytes) = feed(MAC, "0.16.0");
    let settings = f.workspace.join("settings/app.json");
    let saved = br#"{"language":"ja"}"#;
    fs::write(&settings, saved).unwrap();
    drop(reserve(&f, MAC, &listing, &bytes));
    let state = fs::read(f.root.join(STATE)).unwrap();
    let image = fs::read(&f.image).unwrap();
    damage(&f.root.join(PENDING).join(RECEIPT));
    let mut store = Store::fresh(&f.root, MAC).unwrap();
    assert!(store
        .resume_reserved(PIN, || true, || panic!("untrusted"), |_| panic!("trial"))
        .is_err());
    assert!(store
        .resume_reserved(PIN, || true, || panic!("replay"), |_| panic!("trial"))
        .unwrap()
        .is_none());
    drop(store);
    let retained = quarantined(&f);
    assert_eq!(fs::read(retained.join(ARCHIVE)).unwrap(), bytes);
    assert_eq!(fs::read(f.root.join(STATE)).unwrap(), state);
    assert_eq!(fs::read(settings).unwrap(), saved);
    assert_eq!(fs::read(&f.image).unwrap(), image);
    drop(reserve(&f, MAC, &listing, &bytes));
}

fn quarantined(f: &Installed) -> PathBuf {
    let mut entries = fs::read_dir(&f.root)
        .unwrap()
        .map(Result::unwrap)
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("quarantine-")
        });
    let path = entries.next().unwrap().path().join(PENDING);
    assert!(entries.next().is_none());
    assert!(!f.root.join(PENDING).exists());
    path
}

#[test]
fn missing_receipt_requires_new_approval() {
    require_new_approval(|path| fs::rename(path, path.with_extension("missing")).unwrap());
}

#[test]
fn truncated_receipt_requires_new_approval() {
    require_new_approval(|path| fs::write(path, b"{").unwrap());
}

#[test]
fn ambiguous_or_incomplete_receipts_never_reach_the_network() {
    require_new_approval(|path| {
        let original = fs::read_to_string(path).unwrap();
        fs::write(path, format!(r#"{{"version":"0.17.0",{}"#, &original[1..])).unwrap();
    });
    require_new_approval(|path| {
        let mut saved = read(path).unwrap();
        saved["url"] = Value::Null;
        fs::write(path, saved.to_string()).unwrap();
    });
}

#[test]
fn missing_or_truncated_receipt_during_recheck_never_reaches_trial() {
    for missing in [true, false] {
        let f = install(MAC);
        let (listing, bytes) = feed(MAC, "0.16.0");
        drop(reserve(&f, MAC, &listing, &bytes));
        let mut store = Store::fresh(&f.root, MAC).unwrap();
        let before = store.current().unwrap();
        let path = f.root.join(PENDING).join(RECEIPT);
        assert!(store
            .resume_with(
                PIN,
                || true,
                || {
                    if missing {
                        fs::rename(&path, path.with_extension("missing"))?;
                    } else {
                        fs::write(&path, b"{")?;
                    }
                    Ok(listing.clone())
                },
                |_, _, _| panic!("inspection"),
                |_| panic!("trial")
            )
            .is_err());
        assert_eq!(store.current().unwrap(), before);
        let retained = quarantined(&f);
        assert_eq!(fs::read(retained.join(ARCHIVE)).unwrap(), bytes);
        if missing {
            assert!(!retained.join(RECEIPT).exists());
        } else {
            assert_eq!(fs::read(retained.join(RECEIPT)).unwrap(), b"{");
        }
        drop(store);
        drop(reserve(&f, MAC, &listing, &bytes));
    }
}

fn quarantine(running: &Running) -> Quarantine<'_> {
    let Review::Quarantine(action) = Review::check(running, MAC, || panic!("unexpected fetch"))
        .unwrap()
        .unwrap()
    else {
        panic!("expected quarantine");
    };
    action
}

#[test]
fn quarantine_invalidates_other_panels_outstanding_approvals() {
    let f = install(MAC);
    let (listing, bytes) = feed(MAC, "0.16.0");
    let first = Running::attach(&f.image, "0.15.0").unwrap();
    let stale = download(&first, MAC, &listing);
    let second = reserve(&f, MAC, &listing, &bytes);
    let path = f.root.join(PENDING).join(RECEIPT);
    fs::write(&path, b"{").unwrap();
    let older = quarantine(&first);
    quarantine(&second).confirm(&second, || true).unwrap();
    assert!(stale
        .reserve(
            &first,
            || true,
            || panic!("stale listing"),
            |_| panic!("stale download"),
        )
        .is_err());
    let current = reserve(&f, MAC, &listing, &bytes);
    fs::write(&path, b"{").unwrap();
    assert!(older.confirm(&first, || true).is_err());
    assert!(path.exists());
    quarantine(&current).confirm(&current, || true).unwrap();
    drop(reserve(&f, MAC, &listing, &bytes));
}

#[test]
fn quarantine_requires_the_same_active_generation_and_still_invalid_reservation() {
    let f = install(MAC);
    let (listing, bytes) = feed(MAC, "0.16.0");
    let panel = reserve(&f, MAC, &listing, &bytes);
    let path = f.root.join(PENDING).join(RECEIPT);
    let saved = fs::read(&path).unwrap();
    fs::write(&path, b"{").unwrap();
    let another = Running::attach(&f.image, "0.15.0").unwrap();
    assert!(quarantine(&panel).confirm(&another, || true).is_err());
    assert!(quarantine(&panel).confirm(&panel, || false).is_err());
    let action = quarantine(&panel);
    let state = f.root.join(STATE);
    let before = fs::read(&state).unwrap();
    fs::write(&state, b"{}").unwrap();
    assert!(action.confirm(&panel, || true).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"{");
    fs::write(&state, &before).unwrap();
    let action = quarantine(&panel);
    fs::write(&path, &saved).unwrap();
    assert!(action.confirm(&panel, || true).is_err());
    assert_eq!(fs::read(&path).unwrap(), saved);
    fs::write(&path, b"{").unwrap();
    quarantine(&panel).confirm(&panel, || true).unwrap();
    assert_eq!(fs::read(quarantined(&f).join(RECEIPT)).unwrap(), b"{");
    assert_eq!(fs::read(&state).unwrap(), before);
    drop(reserve(&f, MAC, &listing, &bytes));
}

#[test]
fn changed_channel_bytes_or_signature_and_failed_trial_protect_the_previous_generation() {
    for failure in ["channel", "bytes", "signature", "trial", "interruption"] {
        let f = install(MAC);
        let (listing, bytes) = feed(MAC, "0.16.0");
        let session = RefCell::new(Some(reserve(&f, MAC, &listing, &bytes)));
        let stopped = || session.borrow().is_none();
        assert!(!stopped());
        drop(session.take());
        match failure {
            "channel" => channel(&f.workspace, Channel::Insider),
            "bytes" => fs::write(f.root.join(PENDING).join(ARCHIVE), b"corrupt").unwrap(),
            _ => (),
        }
        let mut store = Store::fresh(&f.root, MAC).unwrap();
        let before = store.current().unwrap();
        let result = catch_unwind(AssertUnwindSafe(|| {
            store.resume_with(
                PIN,
                stopped,
                || {
                    assert_ne!(failure, "channel");
                    Ok(listing)
                },
                if failure == "signature" {
                    |_, _, _| Err(io::Error::other("wrong publisher"))
                } else {
                    verified
                },
                |_| {
                    if failure == "interruption" {
                        panic!("simulated interrupted trial");
                    }
                    assert_eq!(failure, "trial");
                    Err(io::Error::other("startup"))
                },
            )
        }));
        if failure == "interruption" {
            assert!(result.is_err());
        } else {
            assert!(result.unwrap().is_err());
        }
        drop(store);
        let mut restarted = Store::fresh(&f.root, MAC).unwrap();
        assert_eq!(restarted.current().unwrap(), before);
        assert!(restarted
            .resume_reserved(PIN, stopped, || panic!("replay"), |_| panic!("replay"))
            .unwrap()
            .is_none());
    }
}
