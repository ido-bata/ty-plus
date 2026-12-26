use super::*;
use std::cell::Cell;

const SHA: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const FILE: &str = "downloads/fade-r4/a.ffx";

fn item(package: bool) -> Item {
    serde_json::from_value(json!({
            "contentId":"fade","revision":4,"type":"preset","title":"Fade","author":{"name":"Sample"},
            "creatorId":package.then_some("publisher"),"platforms":["after-effects"],"license":{"id":"MIT"},
            "files":[{"name":if package{"a.zip"}else{"a.ffx"},"sha256":SHA,"size":3}],
            "publishedAt":"2026-12-01T00:00:00Z"
        })).unwrap()
}

fn copy() -> tempfile::TempDir {
    let root = tempfile::tempdir().unwrap();
    fs::write(root.path().join(".ty-plus-test-copy"), []).unwrap();
    root
}

fn registered(root: &Path, key: &str, title: &str, path: &Path, sha: &str) -> io::Result<String> {
    assert_eq!((key, title, sha), ("fade-r4", "Fade", SHA));
    assert_eq!(path, root.join(FILE));
    assert_eq!(fs::read(path)?, b"abc");
    let registration = root.join("registered");
    if !registration.try_exists()? {
        fs::write(&registration, "one")?
    }
    fs::read_to_string(registration)
}

fn reject(_: &Path, _: &str, _: &str, _: &Path, _: &str) -> io::Result<String> {
    panic!("unexpected registration")
}

struct Sample<'a> {
    fault: &'a str,
    calls: Cell<usize>,
}

impl Endpoint for Sample<'_> {
    fn call(
        &self,
        parent: &Path,
        method: Method,
        payload: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, Failed> {
        self.calls.set(self.calls.get() + 1);
        if self.fault == "offline" {
            return Err(Failed::Unchanged("offline".into()));
        }
        let managed = parent.join("ty-plus");
        match method {
            Method::OnlineCatalogSearch => {
                assert_eq!(payload["q"], "fade");
                Ok(json!({"items":[item(false)],"total":1,"limit":20,"offset":0}))
            }
            Method::OnlineDownload => {
                assert_eq!(payload["destination"], FILE);
                assert_eq!(payload["presetId"], "fade");
                assert_eq!(
                    payload["expected"],
                    json!({"revision":4,"fileName":"a.ffx","sha256":SHA,"sizeBytes":3})
                );
                let path = managed.join(FILE);
                fs::create_dir_all(path.parent().unwrap()).unwrap();
                fs::write(
                    path,
                    if self.fault == "corrupt" {
                        b"bad"
                    } else {
                        b"abc"
                    },
                )
                .unwrap();
                if self.fault == "exit" {
                    return Err(Failed::Unknown("worker exited".into()));
                }
                if self.fault == "cancel" {
                    cancel.store(true, Ordering::Release)
                }
                let mut reply = json!({"bytes_written":3,"destination":FILE,"sha256":SHA,
                        "final_url":"https://example.invalid/private"});
                if self.fault == "path" {
                    reply["destination"] = json!("elsewhere")
                }
                if self.fault == "digest" {
                    reply["sha256"] = json!("0".repeat(64))
                }
                if self.fault == "size" {
                    reply["bytes_written"] = json!(4)
                }
                Ok(reply)
            }
            Method::OnlinePackageInstall => {
                assert_eq!(payload["contentId"], "fade");
                let dir = managed.join("packages/fade");
                fs::create_dir_all(dir.join("revisions/r4")).unwrap();
                fs::write(dir.join("revisions/r4/a.ffx"), b"abc").unwrap();
                let record = json!({"contentId":"fade","revision":4,"payloadDir":"revisions/r4","title":"Fade",
                        "files":[{"path":"a.ffx","size":3,"sha256":SHA}]});
                fs::write(dir.join("installed.json"), record.to_string()).unwrap();
                if self.fault != "legacy" {
                    let mut evidence = json!({"revision":4,"size":3,"sha256":SHA,"name":"a.zip"});
                    if !self.fault.is_empty() {
                        evidence[self.fault] = Value::Null
                    }
                    fs::write(dir.join("archive.json"), evidence.to_string()).unwrap();
                }
                Ok(record)
            }
            _ => panic!("unexpected method"),
        }
    }
}

fn attempt(root: &Path, fault: &str, register: Register, package: bool) -> Result<Reply, Failed> {
    let worker = Sample {
        fault,
        calls: Cell::new(0),
    };
    let job = Offer::review(item(package))?.confirm()?;
    job.execute(root, &worker, register, &AtomicBool::new(false))
}

#[test]
fn approved_download_reloads_as_one_local_preset_and_removal_revokes_every_panel() {
    use crate::{library, Activation, Target};
    let scratch = tempfile::tempdir().unwrap();
    let root = ty_plus_workspace::migration::create(scratch.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    let worker = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let cancel = AtomicBool::new(false);
    let Reply::Registered(id) = Offer::review(item(false))
        .unwrap()
        .confirm()
        .unwrap()
        .execute(&root, &worker, library::register_download, &cancel)
        .unwrap()
    else {
        panic!()
    };
    assert!(crate::load_ffx(&root, 4).unwrap().is_empty());
    let Reply::Registered(existing) = Offer::review_saved(item(false))
        .unwrap()
        .confirm()
        .unwrap()
        .execute(&root, &worker, library::register_download, &cancel)
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(existing, id);
    assert_eq!(worker.calls.get(), 1);
    let current = || {
        let entries = library::entries(&root).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].id, id);
        entries.into_iter().next().unwrap()
    };
    for panel in [4, 4, 1] {
        library::edit(&root, &current(), library::Edit::Place(panel)).unwrap();
    }
    let tiles = crate::load_ffx(&root, 4).unwrap();
    assert_eq!(tiles.len(), 2);
    let mut panel = Panel::default();
    panel.set_visible(true);
    let target = || Target {
        project: "example".into(),
        comp: 7,
        layers: vec![3, 8],
    };
    let click = |panel: &mut Panel| {
        Activation::input(panel, &tiles[1], true, || Ok(target()))
            .unwrap()
            .unwrap()
    };
    let applied = Cell::new(0);
    click(&mut panel)
        .run(&root, |ready| {
            ready.apply(
                || Some(target()),
                |file, selection| {
                    assert_eq!(Path::new(&file), root.join(FILE));
                    assert_eq!(selection, target());
                    applied.set(applied.get() + 1);
                    Ok("Applied".into())
                },
            )
        })
        .unwrap();
    let queued = click(&mut panel);
    let mut editor = Panel::default();
    editor.set_visible(true);
    let request = library::request_removal(&mut editor, &current()).unwrap();
    library::confirm_removal(&root, editor.answer(&request, true).unwrap()).unwrap();
    assert!(queued.run(&root, |_| panic!("removed placement")).is_err());
    for number in [1, 4] {
        assert!(crate::load_ffx(&root, number).unwrap().is_empty());
    }
    assert_eq!(crate::search(&tiles, "fade").count(), 0);
    assert_eq!(applied.get(), 1);
    assert_eq!(fs::read(root.join(FILE)).unwrap(), b"abc");
}

#[test]
fn search_requires_a_fresh_confirmation_before_downloading() {
    let root = copy();
    let worker = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let cancel = AtomicBool::new(false);
    let Reply::Found(mut found) = Job::search(" fade ")
        .execute(root.path(), &worker, reject, &cancel)
        .unwrap()
    else {
        panic!()
    };
    let offer = Offer::review(found.items.remove(0)).unwrap();
    assert_eq!(offer.destination(), FILE);
    drop(offer);
    assert_eq!(worker.calls.get(), 1);
    assert!(!root.path().join(FILE).exists());
    let mut malformed = item(true);
    malformed.creator_id = Some("../bad".into());
    assert!(Offer::review(malformed).is_err());
}

#[test]
fn a_saved_registration_cannot_trigger_a_download_even_if_the_file_disappears() {
    let root = copy();
    let worker = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let job = Offer::review_saved(item(false)).unwrap().confirm().unwrap();
    assert!(job
        .execute(root.path(), &worker, reject, &AtomicBool::new(false))
        .is_err());
    assert_eq!(worker.calls.get(), 0);
}

#[test]
fn incomplete_and_unverified_results_never_publish_and_can_be_retried() {
    for fault in [
        "offline", "exit", "cancel", "corrupt", "path", "digest", "size",
    ] {
        let root = copy();
        assert!(attempt(root.path(), fault, reject, false).is_err());
        assert!(!root.path().join("downloads").exists());
        assert!(matches!(
            attempt(root.path(), "", registered, false),
            Ok(Reply::Registered(_))
        ));
    }
}

#[test]
fn reconcile_after_registration_failure_or_lost_success_before_any_network_retry() {
    for committed in [false, true] {
        let root = copy();
        let register: Register = if committed {
            |root, key, title, path, sha| {
                registered(root, key, title, path, sha)?;
                Err(io::Error::other("lost response"))
            }
        } else {
            |_, _, _, _, _| Err(io::Error::other("disk full"))
        };
        assert!(matches!(
            attempt(root.path(), "", register, false),
            Err(Failed::Unknown(_))
        ));
        assert_eq!(root.path().join("registered").exists(), committed);
        let saved =
            fs::read_to_string(root.path().join("downloads/fade-r4").join(RECEIPT)).unwrap();
        assert!(!saved.contains("private"));
        let offline = Sample {
            fault: "offline",
            calls: Cell::new(0),
        };
        let cancel = AtomicBool::new(false);
        let damaged = root.path().join("downloads/other-r1");
        fs::create_dir(&damaged).unwrap();
        fs::write(damaged.join(RECEIPT), b"bad").unwrap();
        let Reply::Saved(mut rows, 1) = Job::saved()
            .execute(root.path(), &offline, reject, &cancel)
            .unwrap()
        else {
            panic!()
        };
        let review = Offer::review_saved(rows.remove(0)).unwrap();
        let result = review
            .confirm()
            .unwrap()
            .execute(root.path(), &offline, registered, &cancel);
        assert!(matches!(result,Ok(Reply::Registered(id)) if id=="one"));
        assert_eq!(offline.calls.get(), 0);
        fs::write(root.path().join(FILE), b"bad").unwrap();
        assert!(attempt(root.path(), "", reject, false).is_err());
        assert_eq!(fs::read(root.path().join(FILE)).unwrap(), b"bad");
    }
}

#[test]
fn package_is_never_registered_as_a_loose_file_and_requires_archive_evidence() {
    let root = copy();
    let target = root.path().join(".ty-plus-online/ty-plus/packages/fade");
    for fault in ["legacy", "revision", "size", "sha256", "name"] {
        assert!(attempt(root.path(), fault, reject, true).is_err());
        assert!(!target.exists());
    }
    assert!(matches!(
        attempt(root.path(), "", reject, true),
        Ok(Reply::Installed(_))
    ));
    assert!(matches!(
        attempt(root.path(), "offline", reject, true),
        Ok(Reply::Installed(_))
    ));
    fs::write(target.join("extra.txt"), "preserve").unwrap();
    assert!(attempt(root.path(), "offline", reject, true).is_err());
    assert_eq!(
        fs::read_to_string(target.join("extra.txt")).unwrap(),
        "preserve"
    );
}
