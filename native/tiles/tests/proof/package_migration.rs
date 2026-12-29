//! Drive the production dock from a retired CEP package to a verified Library copy.
use super::{fixture, Board, Dock};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::atomic::Ordering,
};
use ty_plus_tiles::library;

const PACKAGE: &str = "packages/fade";
const COPY: &str = "assets/workspace/packages/fade/revisions/r2";
const ASSET: &str = "assets/workspace/packages/fade/revisions/r2/a.ffx";
type Files = BTreeMap<PathBuf, Vec<u8>>;

fn inventory(root: &Path) -> Files {
    let mut pending = vec![root.to_owned()];
    let mut files = Files::new();
    while let Some(parent) = pending.pop() {
        for entry in fs::read_dir(parent).unwrap() {
            let entry = entry.unwrap();
            let file = entry.path();
            let kind = entry.file_type().unwrap();
            if kind.is_dir() {
                pending.push(file);
            } else {
                assert!(kind.is_file());
                files.insert(
                    file.strip_prefix(root).unwrap().into(),
                    fs::read(file).unwrap(),
                );
            }
        }
    }
    files
}

fn fingerprints(files: &Files) -> BTreeMap<&Path, String> {
    files
        .iter()
        .map(|(path, bytes)| (path.as_path(), format!("{:x}", Sha256::digest(bytes))))
        .collect()
}

fn saved(root: &Path, expected: &Files) {
    let copies = fs::read_dir(root.join(".ty-plus-package-history"))
        .unwrap()
        .filter_map(|item| {
            let path = item.unwrap().path().join(PACKAGE);
            path.exists().then_some(path)
        })
        .collect::<Vec<_>>();
    assert_eq!(copies.len(), 1);
    assert_eq!(inventory(&copies[0]), *expected);
}

fn placed(root: &Path, id: &str) {
    let entries = library::entries(root).unwrap();
    let entry = entries.iter().find(|entry| entry.id == id).unwrap();
    assert_eq!(entry.panels, [1, 4]);
    assert_eq!(entry.path.as_deref(), Some(ASSET));
    for panel in 1..=5 {
        let board = Board::read(root, panel).unwrap().unwrap();
        assert_eq!(
            board
                .cells()
                .filter(|(key, _)| board.registration(key) == Some(id))
                .count(),
            usize::from(matches!(panel, 1 | 4))
        );
    }
    let files = inventory(&root.join(COPY));
    assert_eq!(files.len(), 2);
    assert_eq!(files[Path::new("a.ffx")], b"abc");
    assert_eq!(files[Path::new("refs/help.txt")], b"Use Fade");
}

impl Dock {
    fn review_button(&mut self, label: &str) {
        let before = self.step;
        self.point(label);
        self.visible(label);
        if self.step > before {
            self.shot(&format!("{}-button-{before}", self.task));
        }
    }

    fn upgrade_preview(&mut self) {
        self.press("*Package · r2");
        self.expect("Sample · MIT · fade · r2");
        self.expect("a.zip · 3 bytes");
        self.expect("packages/fade/revisions/r2");
        self.shot(&format!("{}-offer", self.task));
        self.review_button("Confirm package install");
        self.press("Confirm package install");
        self.expect("Keep r1");
        self.expect("install r2?");
        self.expect("No original archive receipt");
        self.expect("Destination · packages/fade/revisions/r2");
        self.shot(&format!("{}-confirm", self.task));
        self.review_button("Keep old and install new");
    }

    fn register_package(&mut self) {
        self.press("Review package");
        self.expect("Fade · fade · r2");
        self.expect("refs/help.txt");
        self.shot(&format!("{}-files", self.task));
        self.press("Add to Library");
        self.expect("Registered in Library");
        self.shot(&format!("{}-registered", self.task));
    }

    fn restore_package(&mut self, revision: u8) {
        self.press("Review restore");
        self.expect(&format!("Restore Fade (fade, r{revision})"));
        self.expect(&format!("current r{}", 3 - revision));
        self.shot(&format!("package-restore-r{revision}"));
        self.press("Restore this revision");
        self.expect("Installed Fade");
        self.press("Packages");
        self.press("Reload installed packages");
        self.expect("1 installed · 1 retained");
        assert!(
            !self.labels().iter().any(|s| s == "Open in Library"),
            "Previous registration survived a version change"
        );
        self.expect(&format!("Current · Fade · fade · r{revision}"));
        self.expect(&format!("Retained · Fade · fade · r{}", 3 - revision));
        self.shot(&format!("package-restored-r{revision}"));
    }

    pub(super) fn package_migration(&mut self, root: &Path) {
        let calls = fixture::packages();
        let before = self.host.applied();
        let initial = library::entries(root).unwrap();
        let original = initial.iter().find(|e| e.id == "fade-in").unwrap();
        assert_eq!(original.panels, [1, 2]);
        assert_eq!(
            fs::read(root.join(original.path.as_ref().unwrap())).unwrap(),
            b"old"
        );
        let source = root.join(PACKAGE);
        let old = inventory(&source);
        assert_eq!(old.len(), 2);
        assert_eq!(old[Path::new("revisions/r1/a.ffx")], b"old");
        assert!(old.contains_key(Path::new("installed.json")));
        let original_intact = || {
            assert_eq!(inventory(&source), old);
            assert_eq!(library::entries(root).unwrap(), initial);
            assert!(!root.join(COPY).exists());
        };

        self.task = "package-cancel";
        self.press("Library");
        self.press("Online");
        self.press("Packages");
        self.expect("Fade · fade · r1");
        self.shot("package-older");
        self.press("Review older install");
        self.expect("no archive receipt");
        self.shot("package-missing-receipt");
        self.press("Find available versions");
        self.upgrade_preview();
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        self.press("Cancel");
        self.expect("Cancelled");
        assert!(
            !self.labels().iter().any(|s| s == "Open in Library"),
            "A previous loose download appeared in package recovery"
        );
        self.shot("package-cancel");
        original_intact();
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert_eq!(self.host.applied(), before);

        self.task = "package-failure";
        self.upgrade_preview();
        self.press("Keep old and install new");
        self.expect("Offline");
        assert!(!self.labels().iter().any(|s| s == "Open in Library"));
        self.shot("package-offline");
        original_intact();
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert_eq!(self.host.applied(), before);

        self.task = "package-retry";
        self.upgrade_preview();
        self.press("Keep old and install new");
        self.expect("Installed Fade");
        self.shot("package-installed");
        assert_eq!(calls.load(Ordering::SeqCst), 2);
        assert_eq!(library::entries(root).unwrap(), initial);
        assert_eq!(self.host.applied(), before);
        let new = inventory(&source);
        assert_eq!(new.len(), 5);
        assert_eq!(new[Path::new("revisions/r2/a.ffx")], b"abc");
        assert_eq!(new[Path::new("revisions/r2/refs/help.txt")], b"Use Fade");
        assert!(new.contains_key(Path::new("archive.json")));
        saved(root, &old);

        self.task = "package-register";
        self.press("Packages");
        self.expect("1 installed · 1 retained");
        self.expect("Retained · Fade · fade · r1");
        self.expect("Current · Fade · fade · r2");
        self.shot("package-versions");
        self.register_package();
        let entries = library::entries(root).unwrap();
        assert_eq!(entries.len(), initial.len() + 1);
        let entry = entries
            .iter()
            .find(|e| e.path.as_deref() == Some(ASSET))
            .unwrap();
        assert_ne!(entry.id, original.id);
        assert!(entry.panels.is_empty());
        assert_eq!(self.host.applied(), before);
        self.press("Open in Library");
        self.expect(&entry.id);
        self.expect("Verified package");
        self.shot("package-library");

        self.task = "package-place";
        self.press("Place on panel 1");
        self.expect("Placed. Nothing has run.");
        self.press("4");
        self.press("Place on panel 4");
        placed(root, &entry.id);
        let complete = library::entries(root).unwrap();
        self.shot("package-placed");
        self.press("Show on panel 4");
        self.expect("Fade · a.ffx · r2 selected");
        self.shot("package-ready");
        assert_eq!(self.host.applied(), before);
        self.press("Apply selected preset");
        self.applied("ffx");
        assert_eq!(self.host.applied().len(), before.len() + 1);
        let writes = self.host.presets();
        let (path, target) = writes.last().unwrap();
        assert_eq!(*path, root.join(ASSET).canonicalize().unwrap());
        assert_eq!(target.layers, [8]);
        self.shot("package-applied");

        self.task = "package-rollback";
        self.press("Library");
        self.press("Online");
        self.press("Packages");
        self.restore_package(1);
        self.press("Review older install");
        self.expect("no archive receipt");
        self.shot("package-rolled-back");
        self.press("Cancel");
        assert_eq!(inventory(&source), old);
        saved(root, &new);
        placed(root, &entry.id);
        assert_eq!(library::entries(root).unwrap(), complete);
        assert_eq!(self.host.presets().len(), writes.len());
        self.host.select(vec![9]);
        self.settle();
        self.press("Board");
        self.press("*Fade · a.ffx");
        self.expect("Apply selected preset");
        assert_eq!(self.host.applied().len(), before.len() + 1);
        self.press("Apply selected preset");
        self.applied("ffx");
        let after = self.host.presets();
        assert_eq!(after.len(), writes.len() + 1);
        assert_eq!(after.last().unwrap().0, *path);
        assert_eq!(after.last().unwrap().1.layers, [9]);
        self.shot("package-reused");

        self.task = "package-reinstate";
        self.press("Library");
        self.press("Online");
        self.press("Packages");
        self.restore_package(2);
        self.register_package();
        self.press("Open in Library");
        self.expect(&entry.id);
        self.shot("package-reinstated");
        assert_eq!(inventory(&source), new);
        saved(root, &old);
        placed(root, &entry.id);
        assert_eq!(library::entries(root).unwrap(), complete);
        assert_eq!(calls.load(Ordering::SeqCst), 2);
        assert_eq!(self.host.applied().len(), before.len() + 2);
        let rows = library::entries(root).unwrap();
        let restored = rows.iter().find(|e| e.id == entry.id).unwrap();
        let unchanged = rows.iter().find(|e| e.id == original.id).unwrap();
        assert_eq!(unchanged.panels, original.panels);
        assert_eq!(unchanged.path, original.path);
        assert_eq!(
            fs::read(root.join(unchanged.path.as_ref().unwrap())).unwrap(),
            b"old"
        );
        if let Some(dir) = &self.output {
            let result = json!({
                "installed":fingerprints(&new),"retained":fingerprints(&old),
                "library_copy":fingerprints(&inventory(&root.join(COPY))),
                "old":{"id":unchanged.id,"panels":unchanged.panels,"path":unchanged.path},
                "added":{"id":restored.id,"panels":restored.panels,"path":restored.path},
                "worker_attempts":calls.load(Ordering::SeqCst),
                "host_before":before.len(),"host_after":self.host.applied().len(),
                "targets":[target.layers,after.last().unwrap().1.layers],
            });
            fs::write(
                dir.join("package-results.json"),
                serde_json::to_vec_pretty(&result).unwrap(),
            )
            .unwrap();
        }
        self.log(
            "result",
            "2 install attempts, 1 new registration, 2 placements, 2 explicit applications",
            std::time::Duration::ZERO,
        );
        fixture::network("online");
    }
}
