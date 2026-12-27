//! A CEP installation has the extracted payload and metadata, but no archive
//! receipt. The worker only offers r2 and cannot be asked to restore r1.
use super::*;
use crate::{
    library::{self, Edit, New},
    load_ffx,
};

const PACKAGE: &str = "packages/fade";
const OLD: &str = "packages/fade/revisions/r1/a.ffx";
const NEW: &str = "packages/fade/revisions/r2/a.ffx";

pub(super) fn retired() -> (tempfile::TempDir, PathBuf) {
    let parent = tempfile::tempdir().unwrap();
    let root = ty_plus_workspace::migration::create(parent.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    package_fixture::retired(&root);
    (parent, root)
}

pub(super) fn worker() -> Sample<'static> {
    Sample {
        fault: "r2",
        calls: Cell::new(0),
    }
}

fn select(root: &Path, worker: &impl Endpoint) -> Result<Reply, Failed> {
    let mut latest = item(true);
    latest.revision = 2;
    Offer::review(latest)?
        .confirm()?
        .execute(root, worker, reject, &AtomicBool::new(false))
}

pub(super) fn review(root: &Path, worker: &Sample<'_>) -> Box<Migration> {
    let before = worker.calls.get();
    let Reply::Migration(review) = select(root, worker).unwrap() else {
        panic!("expected migration review");
    };
    assert_eq!(before, worker.calls.get());
    let text = review.details();
    assert!(text.contains("Keep r1") && text.contains("install r2") && text.contains("a.zip"));
    review
}

pub(super) fn run(job: Job, root: &Path, worker: &impl Endpoint) -> Result<Reply, Failed> {
    job.execute(root, worker, reject, &AtomicBool::new(false))
}

fn row(root: &Path, worker: &Sample<'_>, revision: u64, retained: bool) -> Package {
    installed(root, worker)
        .into_iter()
        .find(|p| p.id() == "fade" && p.revision() == revision && p.is_retained() == retained)
        .expect("expected a verified package row")
}

fn place(root: &Path, id: &str) {
    for panel in [1, 4] {
        let entry = library::entries(root)
            .unwrap()
            .into_iter()
            .find(|p| p.id == id)
            .unwrap();
        library::edit(root, &entry, Edit::Place(panel)).unwrap();
    }
}

fn register(root: &Path, worker: &Sample<'_>) -> String {
    let selected = row(root, worker, 2, false);
    assert_eq!(selected.files(), ["a.ffx"]);
    let before = worker.calls.get();
    let Reply::Registered(id) = run(selected.register("a.ffx".into()), root, worker).unwrap()
    else {
        panic!("expected Library registration");
    };
    assert_eq!(worker.calls.get(), before);
    id
}

#[test]
fn verifying_r1_adds_only_the_real_receipt_and_never_grants_removal() {
    let (_parent, root) = retired();
    let worker = Sample {
        fault: "r1",
        calls: Cell::new(0),
    };
    let mut offered = item(true);
    offered.revision = 1;
    let dir = root.join(PACKAGE);
    let record = fs::read(dir.join("installed.json")).unwrap();
    let job = Offer::review(offered).unwrap().confirm().unwrap();
    run(job, &root, &worker).unwrap();
    assert_eq!(worker.calls.get(), 1);
    assert_eq!(fs::read(dir.join("installed.json")).unwrap(), record);
    assert_eq!(fs::read(root.join(OLD)).unwrap(), b"old");
    assert!(dir.join("archive.json").exists());
    assert!(!dir.join("installed.rev.json").exists());
    let old = row(&root, &worker, 1, false);
    assert!(old.removal_details().is_none());
    assert!(old.archive_details().unwrap().contains("a.zip"));
    assert_eq!(old.files(), ["a.ffx"]);
    assert!(run(old.clone().confirm_removal(), &root, &worker).is_err());
    assert!(matches!(
        run(old.register("a.ffx".into()), &root, &worker),
        Ok(Reply::Registered(_))
    ));
    assert_eq!(worker.calls.get(), 2);
}

fn assert_references(root: &Path, old: &str, new: &str) {
    let entries = library::entries(root).unwrap();
    assert_eq!(entries.len(), 2);
    for (id, bytes) in [(old, b"old"), (new, b"abc")] {
        let entry = entries.iter().find(|entry| entry.id == id).unwrap();
        assert_eq!(entry.panels, [1, 4]);
        assert_eq!(
            fs::read(root.join(entry.path.as_deref().unwrap())).unwrap(),
            bytes
        );
    }
    for panel in [1, 4] {
        let tiles = load_ffx(root, panel).unwrap();
        assert_eq!(tiles.len(), 2);
        let mut actual = tiles
            .iter()
            .map(|tile| {
                let path = ty_plus_workspace::presets::resolve_ffx(root, panel, tile).unwrap();
                fs::read(path).unwrap()
            })
            .collect::<Vec<_>>();
        actual.sort();
        assert_eq!(actual, [b"abc", b"old"]);
    }
}

#[test]
fn switch_register_once_and_restore_both_revisions_offline() {
    let (_parent, root) = retired();
    let worker = worker();
    let existing = root.join("assets/workspace/old.ffx");
    fs::write(&existing, b"old").unwrap();
    let old = library::create(&root, "Fade", New::Local(existing)).unwrap();
    place(&root, &old);
    let old_record = fs::read(root.join(PACKAGE).join("installed.json")).unwrap();
    let old_package = row(&root, &worker, 1, false);
    assert!(old_package.legacy());
    assert!(old_package.removal_details().is_none());
    assert!(old_package.files().is_empty());
    let before = worker.calls.get();
    drop(review(&root, &worker));
    assert!(matches!(
        run(review(&root, &worker).confirm(), &root, &worker),
        Ok(Reply::Installed(_))
    ));
    assert_eq!(worker.calls.get(), before + 1);
    assert_eq!(fs::read(root.join(NEW)).unwrap(), b"abc");
    assert!(matches!(select(&root, &worker), Ok(Reply::Installed(_))));
    assert_eq!(worker.calls.get(), before + 1);
    let new = register(&root, &worker);
    assert_ne!(new, old);
    assert_eq!(
        fs::read(root.join("assets/workspace/packages/fade/revisions/r2/refs/help.txt")).unwrap(),
        b"Use Fade"
    );
    place(&root, &new);
    assert_eq!(register(&root, &worker), new);
    assert_references(&root, &old, &new);

    let restore = row(&root, &worker, 1, true);
    assert!(restore.restore_details().unwrap().contains("current r2"));
    let offline = Sample {
        fault: "offline",
        calls: Cell::new(0),
    };
    run(restore.confirm_restore(), &root, &offline).unwrap();
    assert_eq!(fs::read(root.join(OLD)).unwrap(), b"old");
    assert_eq!(
        fs::read(root.join(PACKAGE).join("installed.json")).unwrap(),
        old_record
    );
    assert!(!root.join(PACKAGE).join("archive.json").exists());
    assert_references(&root, &old, &new);
    let restore = row(&root, &worker, 2, true);
    run(restore.confirm_restore(), &root, &offline).unwrap();
    assert_eq!(offline.calls.get(), 0);
    assert_eq!(register(&root, &worker), new);
    assert_references(&root, &old, &new);
}

#[test]
fn selecting_r2_again_after_rollback_reuses_the_verified_copy() {
    let (_parent, root) = retired();
    let worker = worker();
    run(review(&root, &worker).confirm(), &root, &worker).unwrap();
    for _ in 0..2 {
        let rollback = row(&root, &worker, 1, true).confirm_restore();
        let calls = worker.calls.get();
        run(rollback, &root, &worker).unwrap();
        let proposal = review(&root, &worker);
        assert!(proposal.details().contains("without downloading"));
        run(proposal.confirm(), &root, &worker).unwrap();
        assert_eq!(worker.calls.get(), calls);
        assert_eq!(fs::read(root.join(NEW)).unwrap(), b"abc");
        assert_eq!(installed(&root, &worker).len(), 2);
    }
}

#[test]
fn restored_and_registered_files_must_still_match_their_review() {
    let (_parent, root) = retired();
    let worker = worker();
    run(review(&root, &worker).confirm(), &root, &worker).unwrap();
    let restore = row(&root, &worker, 1, true).confirm_restore();
    let register = row(&root, &worker, 2, false).register("a.ffx".into());
    let before = worker.calls.get();
    let backup = fs::read_dir(root.join(".ty-plus-package-history"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path()
        .join(OLD);
    fs::write(&backup, b"bad").unwrap();
    assert!(run(restore, &root, &worker).is_err());
    assert_eq!(fs::read(backup).unwrap(), b"bad");
    let extra = root.join("packages/fade/revisions/r2/extra.js");
    fs::write(&extra, b"kept").unwrap();
    assert!(run(register, &root, &worker).is_err());
    assert_eq!(fs::read(extra).unwrap(), b"kept");
    assert_eq!(worker.calls.get(), before);
    assert_eq!(fs::read(root.join(NEW)).unwrap(), b"abc");
    assert!(library::entries(&root).unwrap().is_empty());
    assert!(!root.join("assets/workspace/packages").exists());
}

#[test]
fn restart_between_publications_recovers_the_retained_package() {
    let (_parent, root) = retired();
    let worker = worker();
    run(review(&root, &worker).confirm(), &root, &worker).unwrap();
    // Model a terminated publisher: the old directory has moved and the
    // staged replacement is not present at its final location.
    fs::rename(root.join(PACKAGE), root.join("unpublished")).unwrap();
    let rows = installed(&root, &worker);
    assert_eq!(rows.len(), 1);
    let restore = rows.into_iter().next().unwrap();
    assert!(restore.is_retained());
    assert_eq!(restore.revision(), 1);
    let before = worker.calls.get();
    run(restore.confirm_restore(), &root, &worker).unwrap();
    assert_eq!(worker.calls.get(), before);
    assert_eq!(fs::read(root.join(OLD)).unwrap(), b"old");
    assert!(!root.join(PACKAGE).join("archive.json").exists());
    assert_eq!(
        fs::read(root.join("unpublished/revisions/r2/a.ffx")).unwrap(),
        b"abc"
    );
}

#[test]
fn changed_or_ambiguous_approval_never_reaches_the_worker() {
    for mutation in ["extra", "payload", "transaction", "metadata", "root"] {
        let (_parent, root) = retired();
        let worker = worker();
        let pending = review(&root, &worker).confirm();
        let (_other, elsewhere) = retired();
        let dir = root.join(PACKAGE);
        let target = match mutation {
            "extra" => (dir.join("extra"), "new"),
            "payload" => (root.join(OLD), "bad"),
            "transaction" => (dir.join("installed.rev.json"), "{}"),
            "metadata" => (dir.join("installed.json"), "{}"),
            _ => (elsewhere.join("unrelated"), "kept"),
        };
        fs::write(&target.0, target.1).unwrap();
        let destination = if mutation == "root" {
            &elsewhere
        } else {
            &root
        };
        assert!(run(pending, destination, &worker).is_err());
        assert_eq!(worker.calls.get(), 0);
        assert_eq!(fs::read_to_string(target.0).unwrap(), target.1);
        assert!(!root.join(NEW).exists());
    }
}

struct Interference<'a> {
    fault: &'a str,
    worker: Sample<'static>,
}

impl Endpoint for Interference<'_> {
    fn call(
        &self,
        parent: &Path,
        method: Method,
        payload: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, Failed> {
        assert_eq!(method, Method::OnlinePackageInstall);
        let reply = self.worker.call(parent, method, payload, cancel)?;
        let root = parent.parent().unwrap();
        match self.fault {
            "cancel" => cancel.store(true, Ordering::Release),
            "unknown" => return Err(Failed::Unknown("lost response".into())),
            "staged" => fs::write(parent.join("ty-plus").join(NEW), b"bad").unwrap(),
            "added" => fs::write(root.join(PACKAGE).join("extra"), b"new").unwrap(),
            "lease" => fs::create_dir_all(root.join("locks/persistence.lock")).unwrap(),
            _ => unreachable!(),
        }
        Ok(reply)
    }
}

#[test]
fn cancelled_unverified_or_contended_download_keeps_the_only_copy() {
    for fault in ["cancel", "unknown", "staged", "added", "lease"] {
        let (_parent, root) = retired();
        let worker = Interference {
            fault,
            worker: worker(),
        };
        let pending = review(&root, &worker.worker).confirm();
        let before = fs::read(root.join(PACKAGE).join("installed.json")).unwrap();
        assert!(run(pending, &root, &worker).is_err());
        assert_eq!(worker.worker.calls.get(), 1);
        assert_eq!(fs::read(root.join(OLD)).unwrap(), b"old");
        assert_eq!(
            fs::read(root.join(PACKAGE).join("installed.json")).unwrap(),
            before
        );
        assert!(!root.join(PACKAGE).join("archive.json").exists());
        assert!(!root.join(NEW).exists());
        if fault == "added" {
            assert_eq!(fs::read(root.join(PACKAGE).join("extra")).unwrap(), b"new");
        } else if fault != "lease" {
            let pending = review(&root, &worker.worker).confirm();
            run(pending, &root, &worker.worker).unwrap();
            assert_eq!(worker.worker.calls.get(), 2);
        }
    }
}

#[test]
fn reopening_a_registered_package_checks_the_copy_and_its_companions() {
    let (_parent, root) = retired();
    let worker = worker();
    run(review(&root, &worker).confirm(), &root, &worker).unwrap();
    let job = row(&root, &worker, 2, false).register("a.ffx".into());
    let receipt = job.registration().unwrap();
    let Reply::Registered(id) = run(job, &root, &worker).unwrap() else {
        panic!("missing registration");
    };
    let old = row(&root, &worker, 1, true).confirm_restore();
    let before = worker.calls.get();
    run(old, &root, &worker).unwrap();
    let verified = receipt.open(&root, &id).unwrap();
    assert_eq!(verified.id, id);
    assert!(receipt.open(&root, "other").is_err());
    let copy = root.join("assets/workspace/packages/fade/revisions/r2");
    fs::write(copy.join("refs/help.txt"), b"modified").unwrap();
    assert!(receipt.open(&root, &id).is_err());
    fs::write(copy.join("refs/help.txt"), b"Use Fade").unwrap();
    fs::write(copy.join("a.ffx"), b"bad").unwrap();
    assert!(receipt.open(&root, &id).is_err());
    assert_eq!(worker.calls.get(), before);
}
