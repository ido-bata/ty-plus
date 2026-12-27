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

fn reserve(f: &Installed, target: Target, listing: &Value, bytes: &[u8]) -> Running {
    let running = Running::attach(&f.image, "0.15.0").unwrap();
    let review = Review::check(&running, target, || Ok(listing.clone()))
        .unwrap()
        .unwrap();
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
    let offer = Review::check(&running, MAC, || Ok(beta.clone()))
        .unwrap()
        .unwrap();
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
    let check = || {
        Review::check(&running, MAC, || Ok(listing.clone()))
            .unwrap()
            .unwrap()
    };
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
