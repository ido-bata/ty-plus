use super::*;
use std::cell::Cell;

#[path = "controls.rs"]
mod controls;
#[path = "migration_tests.rs"]
mod migration;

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
    fs::create_dir(root.path().join("presets")).unwrap();
    fs::write(
        root.path().join("presets/presets.json"),
        r#"{"version":1,"presets":[]}"#,
    )
    .unwrap();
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
                if self.fault == "unregister" {
                    fs::write(
                        parent.parent().unwrap().join("presets/presets.json"),
                        r#"{"version":1,"presets":[]}"#,
                    )
                    .unwrap();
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
                let revision = match self.fault {
                    "r1" => 1,
                    "r2" => 2,
                    _ => 4,
                };
                let payload = format!("revisions/r{revision}");
                fs::create_dir_all(dir.join(&payload)).unwrap();
                let bytes = if revision == 1 { b"old" } else { b"abc" };
                fs::write(dir.join(&payload).join("a.ffx"), bytes).unwrap();
                let mut record = json!({"contentId":"fade","revision":revision,"payloadDir":payload,"title":"Fade",
                        "type":"preset","version":"1.0.0","licenseId":"MIT","platforms":["after-effects"],
                        "installedAt":if self.fault=="legacy" {"2026-10-01T00:00:00Z"} else {"2026-12-01T00:00:00Z"},
                        "files":[{"path":"a.ffx","size":3,"sha256":SHA}]});
                if revision == 1 {
                    record["version"] = json!("0.9.0");
                    record["files"][0]["sha256"] = json!(format!("{:x}", Sha256::digest(bytes)));
                }
                if revision == 2 {
                    let companion = dir.join(&payload).join("refs");
                    fs::create_dir(&companion).unwrap();
                    fs::write(companion.join("help.txt"), b"Use Fade").unwrap();
                    record["files"].as_array_mut().unwrap().push(json!({
                        "path":"refs/help.txt","size":8,"sha256":format!("{:x}",Sha256::digest(b"Use Fade"))
                    }));
                }
                fs::write(dir.join("installed.json"), record.to_string()).unwrap();
                let installed = digest(&dir.join("installed.json")).unwrap();
                let transaction = json!({
                    "revision":format!("first-{installed}-{}", "a".repeat(64)),
                    "timestamp":"2026-12-01T00:00:00Z"
                });
                fs::write(dir.join("installed.rev.json"), transaction.to_string()).unwrap();
                if self.fault != "legacy" {
                    let mut evidence =
                        json!({"revision":revision,"size":3,"sha256":SHA,"name":"a.zip"});
                    if !matches!(self.fault, "" | "r1" | "r2") {
                        evidence[self.fault] = Value::Null
                    }
                    fs::write(dir.join("archive.json"), evidence.to_string()).unwrap();
                }
                Ok(record)
            }
            Method::OnlinePackageList => {
                let file = managed.join("packages/fade/installed.json");
                let items = if file.exists() {
                    vec![serde_json::from_slice::<Value>(&fs::read(file).unwrap()).unwrap()]
                } else {
                    vec![]
                };
                Ok(json!({"items":items}))
            }
            Method::OnlinePackageUninstall => {
                use ty_plus_protocol::{ApprovedPackageRemoval, OnlinePackageUninstallRequest};
                assert!(
                    serde_json::from_value::<OnlinePackageUninstallRequest>(payload.clone())
                        .is_err()
                );
                let approval: ApprovedPackageRemoval = serde_json::from_value(payload).unwrap();
                assert_eq!(approval.content_id, "fade");
                assert_eq!(approval.revision, 4);
                let dir = managed.join("packages/fade");
                assert_eq!(
                    approval.installed_sha256,
                    digest(&dir.join("installed.json")).unwrap()
                );
                assert_eq!(
                    approval.transaction_sha256,
                    digest(&dir.join("installed.rev.json")).unwrap()
                );
                assert_eq!(
                    approval.receipt_sha256,
                    digest(&dir.join("archive.json")).unwrap()
                );
                if self.fault == "old-worker" {
                    return Err(Failed::Unchanged("unsupported payload".into()));
                }
                fs::rename(&dir, managed.join("removed")).unwrap();
                if self.fault == "lost" {
                    return Err(Failed::Unknown("worker exited".into()));
                }
                if self.fault == "reinstalled" {
                    fs::rename(managed.join("removed"), &dir).unwrap();
                    let sidecar = dir.join("installed.rev.json");
                    let generation = fs::read_to_string(&sidecar)
                        .unwrap()
                        .replace("first-", "next-");
                    fs::write(sidecar, generation).unwrap();
                    return Err(Failed::Unknown("worker exited".into()));
                }
                Ok(json!({"contentId":"fade","removed":true}))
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
    assert_eq!(
        super::registered(&root, &id, &item(false)).unwrap(),
        current()
    );
    assert!(super::registered(&root, "different", &item(false)).is_err());
    let mut changed = item(false);
    changed.revision += 1;
    assert!(super::registered(&root, &id, &changed).is_err());
    let mut altered = item(false);
    altered.files[0].sha256 = "0".repeat(64);
    assert!(super::registered(&root, &id, &altered).is_err());
    assert_eq!(worker.calls.get(), 1);
    for panel in [4, 4, 1] {
        library::edit(&root, &current(), library::Edit::Place(panel)).unwrap();
    }
    let tiles = crate::load_ffx(&root, 4).unwrap();
    assert_eq!(tiles.len(), 2);
    let mut panel = Panel::default();
    panel.set_visible(true);
    let target = || Target {
        project: "example".into(),
        position: "1/0.04/25".into(),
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

fn installed(root: &Path, worker: &Sample<'_>) -> Vec<Package> {
    let Reply::Packages(rows) = Job::packages()
        .execute(root, worker, reject, &AtomicBool::new(false))
        .unwrap()
    else {
        panic!()
    };
    rows
}

#[test]
fn retired_package_offers_recovery_before_requesting_the_new_revision() {
    let (_parent, root) = migration::retired();
    let installed = root.join("packages/fade");
    let worker = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let pending = Offer::review(item(true))
        .unwrap()
        .confirm()
        .unwrap()
        .execute(&root, &worker, reject, &AtomicBool::new(false));
    assert_eq!(worker.calls.get(), 0);
    assert_eq!(
        fs::read(installed.join("revisions/r1/a.ffx")).unwrap(),
        b"old"
    );
    assert!(!installed.join("archive.json").exists());
    assert!(matches!(pending, Ok(Reply::Migration(_))), "{pending:?}");
}

#[test]
fn legacy_package_keeps_the_original_transaction_and_needs_a_real_archive_receipt() {
    let parent = copy();
    let root = parent.path().join("ty-plus");
    fs::create_dir(&root).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    let legacy = Sample {
        fault: "legacy",
        calls: Cell::new(0),
    };
    let cancel = AtomicBool::new(false);
    legacy
        .call(
            parent.path(),
            Method::OnlinePackageInstall,
            json!({"contentId":"fade"}),
            &cancel,
        )
        .unwrap();
    let dir = root.join("packages/fade");
    let before = fs::read(dir.join("installed.json")).unwrap();
    let sidecar = fs::read(dir.join("installed.rev.json")).unwrap();
    let row = installed(&root, &legacy).pop().unwrap();
    assert!(row.removal_details().is_none());
    assert!(row
        .confirm_removal()
        .execute(&root, &legacy, reject, &cancel)
        .is_err());
    assert_eq!(legacy.calls.get(), 2);
    for fault in ["offline", "legacy", "revision", "name", "sha256"] {
        assert!(attempt(&root, fault, reject, true).is_err());
        assert!(!dir.join("archive.json").exists());
        assert_eq!(fs::read(dir.join("installed.json")).unwrap(), before);
        assert_eq!(fs::read(dir.join("installed.rev.json")).unwrap(), sidecar);
    }
    assert!(matches!(
        attempt(&root, "", reject, true),
        Ok(Reply::Installed(_))
    ));
    assert_eq!(fs::read(dir.join("installed.json")).unwrap(), before);
    assert_eq!(fs::read(dir.join("installed.rev.json")).unwrap(), sidecar);
    assert_eq!(fs::read(dir.join("revisions/r4/a.ffx")).unwrap(), b"abc");
    assert!(dir.join("archive.json").exists());
    assert!(installed(&root, &legacy)[0].removal_details().is_some());
    assert!(matches!(
        attempt(&root, "offline", reject, true),
        Ok(Reply::Installed(_))
    ));
}

#[test]
fn review_is_invalidated_before_dispatch_if_the_receipt_changes() {
    let root = copy();
    attempt(root.path(), "", reject, true).unwrap();
    let worker = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let package = installed(root.path(), &worker).pop().unwrap();
    let path = root
        .path()
        .join(".ty-plus-online/ty-plus/packages/fade/archive.json");
    let mut receipt: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    receipt["name"] = json!("other.zip");
    fs::write(&path, receipt.to_string()).unwrap();
    assert!(package
        .confirm_removal()
        .execute(root.path(), &worker, reject, &AtomicBool::new(false))
        .is_err());
    assert_eq!(worker.calls.get(), 1);
    assert_eq!(fs::read_to_string(&path).unwrap(), receipt.to_string());
}

#[test]
fn removal_never_falls_back_or_retries_after_a_lost_response() {
    for fault in ["old-worker", "lost", "reinstalled", ""] {
        let root = copy();
        attempt(root.path(), "", reject, true).unwrap();
        let worker = Sample {
            fault,
            calls: Cell::new(0),
        };
        let package = installed(root.path(), &worker).pop().unwrap();
        let result = package.confirm_removal().execute(
            root.path(),
            &worker,
            reject,
            &AtomicBool::new(false),
        );
        let removed = matches!(fault, "lost" | "");
        assert_eq!(
            matches!(result, Ok(Reply::Removed { .. })),
            removed,
            "{fault}"
        );
        assert_eq!(worker.calls.get(), 2);
        assert_eq!(installed(root.path(), &worker).is_empty(), removed);
        assert_eq!(worker.calls.get(), 3);
    }
}

fn legacy_row() -> Value {
    json!({
        "id":"pcl:original","type":"preset","title":"My fade","filePath":FILE,
        "data":{"sourceCatalogId":"fade","other":true}
    })
}

fn loose(rows: Vec<Value>, content: Option<&[u8]>) -> tempfile::TempDir {
    let root = copy();
    fs::write(
        root.path().join("presets/presets.json"),
        json!({"version":1,"presets":rows}).to_string(),
    )
    .unwrap();
    if let Some(bytes) = content {
        fs::create_dir_all(root.path().join("downloads/fade-r4")).unwrap();
        fs::write(root.path().join(FILE), bytes).unwrap();
    }
    root
}

fn acquire(root: &Path, worker: &Sample<'_>, register: Register) -> Result<Reply, Failed> {
    Offer::review(item(false))?
        .confirm()?
        .execute(root, worker, register, &AtomicBool::new(false))
}

#[test]
fn cep_registration_preserves_the_id_and_all_placements_without_inventing_a_receipt() {
    use ty_plus_workspace::library;
    let root = loose(vec![legacy_row()], Some(b"abc"));
    let root = test_copy(root.path()).unwrap();
    fs::create_dir(root.join("workspaces")).unwrap();
    let layout = json!({
        "gridCells":[{"id":"one","x":0,"y":0,"width":1,"height":1},
                     {"id":"two","x":1,"y":0,"width":1,"height":1}],
        "presetLayoutRoster":[{"placementId":"one","presetRefId":"pcl:original"},
                              {"placementId":"two","presetRefId":"pcl:original"}]
    })
    .to_string();
    for panel in [1, 2] {
        fs::write(
            root.join(format!("workspaces/workspace-{panel}.json")),
            &layout,
        )
        .unwrap();
    }
    let preset = root.join("presets/presets.json");
    let before = fs::read(&preset).unwrap();
    let worker = Sample {
        fault: "offline",
        calls: Cell::new(0),
    };
    for _ in 0..2 {
        assert!(
            matches!(acquire(&root,&worker,reject), Ok(Reply::Registered(id)) if id=="original")
        );
        assert_eq!(
            library::register_download(&root, "fade-r4", "Fade", &root.join(FILE), SHA).unwrap(),
            "original"
        );
        let rows = library::entries(&root).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].title, "My fade");
        assert_eq!(rows[0].panels, [1, 1, 2, 2]);
        for panel in [1, 2] {
            assert_eq!(crate::load_ffx(&root, panel).unwrap().len(), 2);
            assert_eq!(
                fs::read_to_string(root.join(format!("workspaces/workspace-{panel}.json")))
                    .unwrap(),
                layout
            );
        }
        assert_eq!(fs::read(&preset).unwrap(), before);
        assert!(!root.join("downloads/fade-r4").join(RECEIPT).exists());
    }
    assert_eq!(worker.calls.get(), 0);
    let row = library::entries(&root).unwrap().pop().unwrap();
    library::unregister(&root, &row).unwrap();
    let cancel = AtomicBool::new(false);
    assert!(
        matches!(Job::saved().execute(&root,&worker,reject,&cancel), Ok(Reply::Saved(rows,0)) if rows.is_empty())
    );
    assert!(library::entries(&root).unwrap().is_empty());
    assert_eq!(worker.calls.get(), 0);
    assert!(acquire(&root, &worker, library::register_download).is_err());
    assert!(library::entries(&root).unwrap().is_empty());
    assert!(!root.join("downloads/fade-r4").join(RECEIPT).exists());
    let retry = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let Reply::Registered(id) = acquire(&root, &retry, library::register_download).unwrap() else {
        panic!()
    };
    assert_ne!(id, "original");
    let rows = library::entries(&root).unwrap();
    assert_eq!(rows.len(), 1);
    assert!(rows[0].panels.is_empty());
    assert_eq!(retry.calls.get(), 1);
    assert!(root.join("downloads/fade-r4").join(RECEIPT).exists());
    assert_eq!(fs::read(root.join(FILE)).unwrap(), b"abc");
}

#[test]
fn ambiguous_or_conflicting_registrations_cannot_publish_or_duplicate() {
    use ty_plus_workspace::library;
    for fault in [
        "revision",
        "ambiguous",
        "native",
        "digest",
        "title-only",
        "type",
        "bytes",
        "other",
    ] {
        let mut row = legacy_row();
        let mut rows = vec![];
        match fault {
            "revision" => row["filePath"] = json!("downloads/fade-r3/a.ffx"),
            "ambiguous" => {
                let mut other = row.clone();
                other["id"] = json!("second");
                rows.push(other);
            }
            "native" => {
                row["nativeDownload"] = json!("fade-r3");
                row["nativeSha256"] = json!(SHA);
            }
            "digest" => row["nativeSha256"] = json!("0".repeat(64)),
            "title-only" => row["data"] = json!({}),
            "type" => row["type"] = json!("script"),
            "other" => row["data"]["sourceCatalogId"] = json!("other"),
            "bytes" => {}
            _ => unreachable!(),
        }
        rows.push(row);
        let bytes = if fault == "bytes" { b"bad" } else { b"abc" };
        let root = loose(rows, Some(bytes));
        let preset = root.path().join("presets/presets.json");
        let before = fs::read(&preset).unwrap();
        let worker = Sample {
            fault: "",
            calls: Cell::new(0),
        };
        assert!(acquire(root.path(), &worker, reject).is_err(), "{fault}");
        assert!(
            library::register_download(root.path(), "fade-r4", "Fade", Path::new(FILE), SHA)
                .is_err(),
            "{fault}"
        );
        assert_eq!(worker.calls.get(), 0, "{fault}");
        assert_eq!(fs::read(preset).unwrap(), before);
        assert_eq!(fs::read(root.path().join(FILE)).unwrap(), bytes);
        assert!(!root.path().join("downloads/fade-r4").join(RECEIPT).exists());
    }
}

#[test]
fn delayed_download_cannot_restore_a_withdrawn_registration() {
    let root = loose(vec![legacy_row()], None);
    let worker = Sample {
        fault: "unregister",
        calls: Cell::new(0),
    };
    assert!(matches!(
        acquire(root.path(), &worker, reject),
        Err(Failed::Changed)
    ));
    assert_eq!(worker.calls.get(), 1);
    assert!(!root.path().join("downloads").exists());
    assert!(ty_plus_workspace::library::entries(root.path())
        .unwrap()
        .is_empty());
}

#[test]
fn lost_registration_result_is_reconciled_from_the_real_library_offline() {
    use ty_plus_workspace::library;
    let root = copy();
    let worker = Sample {
        fault: "",
        calls: Cell::new(0),
    };
    let lost: Register = |root, key, title, path, sha| {
        library::register_download(root, key, title, path, sha)?;
        Err(io::Error::other("lost response"))
    };
    assert!(matches!(
        acquire(root.path(), &worker, lost),
        Err(Failed::Unknown(_))
    ));
    let before = fs::read(root.path().join("presets/presets.json")).unwrap();
    let rows = library::entries(root.path()).unwrap();
    assert_eq!(rows.len(), 1);
    let record: Value = serde_json::from_slice(&before).unwrap();
    assert_eq!(record["presets"][0]["data"]["sourceCatalogId"], "fade");
    assert_eq!(record["presets"][0]["nativeDownload"], "fade-r4");
    let result = Offer::review_saved(item(false))
        .unwrap()
        .confirm()
        .unwrap()
        .execute(root.path(), &worker, reject, &AtomicBool::new(false));
    assert!(matches!(result,Ok(Reply::Registered(id)) if id==rows[0].id));
    assert_eq!(worker.calls.get(), 1);
    assert_eq!(
        fs::read(root.path().join("presets/presets.json")).unwrap(),
        before
    );
}
