use super::*;
use crate::fixtures::{archive, package as fixture, PIN};
use std::cell::Cell;
use ty_plus_workspace::generation::Running;

fn verified(_: Target, _: &Path, _: &Path) -> io::Result<String> {
    Ok(PIN.to_owned())
}

fn worker(target: Target, fault: &str) -> Command {
    let spec: Value = serde_json::from_str(include_str!(
        "../../../../rust/crates/protocol/generated/wire.schema.json"
    ))
    .unwrap();
    let mut command = Command::new("bun");
    command
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/trial-worker.ts"))
        .env("TRIAL_FIXTURE_FAULT", fault)
        .env(
            "TRIAL_FIXTURE_PROTOCOL",
            spec["protocolVersion"].to_string(),
        )
        .env("TRIAL_FIXTURE_PLATFORM", target.platform())
        .env("TRIAL_FIXTURE_ARCH", target.architecture());
    command
}

#[test]
fn approved_archive_survives_contention_and_opens_once_after_exit() {
    for target in [Target::MacArm64, Target::WindowsX64] {
        for legacy in [false, true] {
            let scratch = tempfile::tempdir().unwrap();
            let base = scratch.path().canonicalize().unwrap();
            let root = base.join("store");
            fs::create_dir(&root).unwrap();
            let original = ty_plus_workspace::migration::create(&base).unwrap();
            let settings = "settings/app.json";
            fs::write(original.join(settings), b"{\"language\":\"ja\"}").unwrap();
            let open = || {
                if legacy {
                    Store::open(&root, &original, "0.14.0", target)
                } else {
                    Store::fresh(&root, target)
                }
            };
            let image = |pair: &Installation| {
                pair.distribution
                    .as_ref()
                    .unwrap()
                    .join(if target == Target::WindowsX64 {
                        crate::fixtures::WIN
                    } else {
                        crate::fixtures::MAC
                    })
            };
            let mut store = open().unwrap();
            let (release, bytes) = archive(target, "0.15.0", fixture(target, "0.15.0"));
            let selection = store.check_updates(&json!([release])).unwrap().unwrap();
            let active = store
                .attempt(&selection, &bytes, PIN, verified, |_| Ok(()))
                .unwrap();
            drop(store);
            let panel = Running::open_panel(&image(&active), "0.15.0", |_| Ok(())).unwrap();
            fs::write(
                panel.workspace().unwrap().join(settings),
                b"{\"language\":\"en\"}",
            )
            .unwrap();
            let (release, bytes) = archive(target, "0.16.0", fixture(target, "0.16.0"));
            let feed = json!([release]);
            let Review::Download(review) = Review::check(&panel, target, || Ok(feed.clone()))
                .unwrap()
                .unwrap()
            else {
                panic!("expected a download review");
            };
            review
                .reserve(&panel, || true, || Ok(feed.clone()), |_| Ok(bytes))
                .unwrap();
            assert!(open().is_err());
            drop(panel);
            let mut store = open().unwrap();
            let writer = active.workspace.join("locks/persistence.lock");
            fs::create_dir_all(&writer).unwrap();
            assert_eq!(
                store
                    .resume_with(
                        PIN,
                        || true,
                        || panic!("busy"),
                        verified,
                        |_| panic!("busy")
                    )
                    .unwrap_err()
                    .kind(),
                io::ErrorKind::WouldBlock
            );
            assert!(root.join("pending-update/reservation.json").is_file());
            fs::rename(&writer, base.join("released")).unwrap();
            let launches = Cell::new(0);
            let next = store
                .resume_with(
                    PIN,
                    || true,
                    || Ok(feed),
                    verified,
                    |trial| {
                        assert!(Running::attach(&image(trial), "0.16.0").is_err());
                        invoke(trial, target, PIN, Request::Trial, verified, |_| {
                            launches.set(launches.get() + 1);
                            worker(target, "")
                        })
                        .map(drop)
                    },
                )
                .unwrap()
                .unwrap();
            assert_eq!(launches.get(), 1);
            assert!(!root.join("pending-update").exists());
            assert!(store
                .resume_with(
                    PIN,
                    || true,
                    || panic!("replayed"),
                    verified,
                    |_| panic!("replayed")
                )
                .unwrap()
                .is_none());
            drop(store);
            assert!(Running::attach(&image(&active), "0.15.0").is_err());
            let panel = Running::open_panel(&image(&next), "0.16.0", |session| {
                let mut child = worker(target, "");
                child.args(["--native-release", "describe"]);
                let reply = wait(child, &base, 4096, Duration::from_secs(5))?;
                assert_eq!(reply["productVersion"], session.version());
                assert_eq!(reply["platform"], target.platform());
                assert_eq!(reply["architecture"], target.architecture());
                assert!(reply.get("trial").is_none());
                Ok(())
            })
            .unwrap();
            assert!(panel.update_notice().unwrap().contains("Update installed"));
            assert_eq!(next.workspace, panel.workspace().unwrap());
            for folder in [&next.workspace, &active.workspace] {
                assert_eq!(
                    fs::read(folder.join(settings)).unwrap(),
                    b"{\"language\":\"en\"}"
                );
                assert!(!folder.join(".ty-plus-test-copy").exists());
            }
            assert_eq!(
                fs::read(original.join(settings)).unwrap(),
                b"{\"language\":\"ja\"}"
            );
            drop(panel);
            let mut store = open().unwrap();
            assert_eq!(store.rollback().unwrap(), active);
            drop(store);
            let previous = Running::attach(&image(&active), "0.15.0").unwrap();
            assert!(previous.update_notice().unwrap().contains("Restored"));
        }
    }
}

#[test]
fn only_the_selected_generation_can_answer_an_isolated_trial() {
    for target in [Target::MacArm64, Target::MacX64, Target::WindowsX64] {
        let root = tempfile::tempdir().unwrap();
        let mut store = Store::fresh(root.path(), target).unwrap();
        let version = "0.16.0";
        let (release, bytes) = archive(target, version, fixture(target, version));
        let update = store.check_updates(&json!([release])).unwrap().unwrap();
        let binary = if target == Target::WindowsX64 {
            crate::fixtures::WIN
        } else {
            crate::fixtures::MAC
        };
        let activated = store
            .attempt(&update, &bytes, PIN, verified, |trial| {
                let image = trial.distribution.as_ref().unwrap().join(binary);
                assert!(Running::attach(&image, version).is_err());
                let first = invoke(trial, target, PIN, Request::Trial, verified, |copy| {
                    assert!(!copy.starts_with(trial.workspace.parent().unwrap()));
                    assert_eq!(
                        fs::read(copy).unwrap().len(),
                        if target == Target::WindowsX64 {
                            256
                        } else {
                            160
                        }
                    );
                    worker(target, "")
                })?;
                let next = invoke(trial, target, PIN, Request::Trial, verified, |_| {
                    worker(target, "")
                })?;
                assert_ne!(first["trial"], next["trial"]);
                Ok(())
            })
            .unwrap();
        assert_eq!(activated, store.current().unwrap());
        drop(store);
        let image = activated.distribution.as_ref().unwrap().join(binary);
        let panel = Running::attach(&image, version).unwrap();
        assert_eq!(panel.workspace().unwrap(), activated.workspace);
        assert_eq!(panel.version(), version);
        assert!(Store::fresh(root.path(), target).is_err());
    }
}

#[test]
fn trial_process_must_match_every_field_and_exit_successfully() {
    let root = tempfile::tempdir().unwrap();
    let target = Target::WindowsX64;
    let mut store = Store::fresh(root.path(), target).unwrap();
    let (release, bytes) = archive(target, "0.16.0", fixture(target, "0.16.0"));
    let update = store.check_updates(&json!([release])).unwrap().unwrap();
    for fault in [
        "trial",
        "platform",
        "architecture",
        "worker",
        "productVersion",
        "protocolVersion",
        "actions",
        "no-response",
        "exit",
    ] {
        let dispatched = Cell::new(false);
        let check = |trial: &Installation| {
            invoke(trial, target, PIN, Request::Trial, verified, |_| {
                assert!(!dispatched.replace(true));
                worker(target, fault)
            })
            .map(drop)
        };
        assert!(
            store
                .attempt(&update, &bytes, PIN, verified, check)
                .is_err(),
            "{fault}"
        );
        assert!(dispatched.get(), "{fault}");
        assert!(store.current().is_err());
    }
}

#[test]
fn wrong_signer_changed_binary_and_stale_manifest_never_start_a_worker() {
    let root = tempfile::tempdir().unwrap();
    let target = Target::WindowsX64;
    let mut store = Store::fresh(root.path(), target).unwrap();
    let (release, bytes) = archive(target, "0.16.0", fixture(target, "0.16.0"));
    let update = store.check_updates(&json!([release])).unwrap().unwrap();
    for fault in ["signature", "manifest", "worker", "panel"] {
        let check = |trial: &Installation| {
            let dir = trial.distribution.as_ref().unwrap();
            let manifest = dir.join("worker/manifest.json");
            let doc = read(&manifest)?;
            match fault {
                "manifest" => fs::write(manifest, b"{}")?,
                "worker" => fs::write(
                    dir.join(doc["workers"]["windows"]["relativePath"].as_str().unwrap()),
                    b"modified",
                )?,
                "panel" => fs::write(dir.join("TyPlus.aex"), b"modified")?,
                _ => {}
            }
            let inspect = if fault == "signature" {
                |_: Target, _: &Path, _: &Path| Ok("cd".repeat(32))
            } else {
                verified as package::Verify
            };
            invoke(trial, target, PIN, Request::Trial, inspect, |_| {
                panic!("unverified worker")
            })
            .map(drop)
        };
        assert!(store
            .attempt(&update, &bytes, PIN, verified, check)
            .is_err());
        assert!(store.current().is_err());
    }
}
