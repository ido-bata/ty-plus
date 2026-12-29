//! Workspace-level preset registration and references. Never delete the asset.
mod documents;
mod folders;
mod import;
mod placements;
pub use import::AnimationImport;
mod records;
mod visibility;

use crate::{files, lock};
use documents::Documents;
pub use folders::{browse, Listing};
pub use placements::prepare_placements;
pub use records::{register_download, register_package_asset, Edit, New};
use std::{
    fs, io,
    path::{Path, PathBuf},
};
pub use visibility::Generation;
pub(crate) use visibility::Visibility;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    visible: Visibility,
    /// Named operation content, independent of the set of panels using it.
    operation_revision: Option<String>,
    pub id: String,
    pub title: String,
    pub description: String,
    pub picture: Option<String>,
    pub icon: Option<String>,
    pub kind: String,
    pub revision: String,
    pub members: Vec<String>,
    pub path: Option<String>,
    pub digest: Option<String>,
    /// Keep the exact UTF-8 recipe. Re-encoding its f64 values can lose precision.
    pub definition: Option<String>,
    /// Opaque operations remain searchable. Their original rows stay in Documents.
    pub unavailable: Option<&'static str>,
    pub panels: Vec<u8>,
}

impl Entry {
    /// Reject old prompts and search results without querying the host. Workers
    /// also re-read the registration under the snapshot lock before dispatch.
    pub fn visible(&self) -> bool {
        self.visible.current()
    }
}

#[derive(Debug)]
pub enum ChangeError {
    Expired,
    Unchanged(io::Error),
    Partial(io::Error),
    Unknown(io::Error),
}

impl From<io::Error> for ChangeError {
    fn from(error: io::Error) -> Self {
        Self::Unchanged(error)
    }
}

pub fn entries(root: &Path) -> io::Result<Vec<Entry>> {
    let root = files::root(root)?;
    lock::snapshot(&root, || Documents::open(&root)?.entries(&root))
}

/// Open exactly the row returned by Online, including legacy records with no
/// saved digest. A matching title, path or reused ID alone is insufficient.
pub fn downloaded(
    root: &Path,
    id: &str,
    key: &str,
    path: &Path,
    sha256: &str,
) -> io::Result<Entry> {
    let root = files::root(root)?;
    lock::snapshot(&root, || {
        if crate::downloads::owner(&root, key, path, sha256)?.as_deref() != Some(id)
            || records::source(&root, path)?["nativeSha256"] != sha256
        {
            return Err(files::invalid("changed download registration"));
        }
        Documents::open(&root)?
            .entries(&root)?
            .into_iter()
            .find(|e| e.id == id)
            .ok_or_else(|| files::invalid("missing download registration"))
    })
}

pub(crate) fn validate_unlocked(root: &Path) -> io::Result<()> {
    Documents::open(root)?.entries(root).map(|_| ())
}

/// Each placement keeps the revision it displayed. Revoke existing views
/// even if a user later creates a preset with the same name.
#[derive(Clone)]
pub struct Placement {
    root: std::path::PathBuf,
    entry: Entry,
    cell: Option<Cell>,
}

#[derive(Clone)]
struct Cell {
    panel: u8,
    placement: String,
    visible: Visibility,
}

impl Placement {
    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn entry(&self) -> &Entry {
        &self.entry
    }

    pub fn placement_id(&self) -> Option<&str> {
        self.cell.as_ref().map(|cell| cell.placement.as_str())
    }

    pub fn registration_revision(&self) -> &str {
        self.entry
            .operation_revision
            .as_deref()
            .unwrap_or(&self.entry.revision)
    }

    pub fn visible(&self) -> bool {
        self.entry.visible() && self.cell.as_ref().is_none_or(|cell| cell.visible.current())
    }

    fn still_bound(&self) -> io::Result<bool> {
        if !self.visible() {
            return Ok(false);
        }
        let docs = Documents::open(&self.root)?;
        // Editing another placement must not invalidate a pending Quick action.
        // A new definition or a different binding for this placement must.
        let matches = docs.entries(&self.root)?.iter().any(|entry| {
            if let Some(revision) = &self.entry.operation_revision {
                entry.id == self.entry.id && entry.operation_revision.as_ref() == Some(revision)
            } else {
                entry == &self.entry
            }
        });
        if !matches {
            return Ok(false);
        }
        let Some(cell) = &self.cell else {
            return Ok(true);
        };
        Ok(docs
            .grid_references(cell.panel)?
            .iter()
            .any(|(id, registration)| id == &cell.placement && registration == &self.entry.id))
    }

    /// Revalidate on the storage worker. A registration edit cannot pass
    /// between the revision check and dispatch of the approved plan.
    pub fn with_current<T>(&self, apply: impl FnOnce() -> T) -> io::Result<Option<T>> {
        lock::snapshot(&self.root, || Ok(self.still_bound()?.then(apply)))
    }
}

pub fn panel_placements(root: &Path, panel: u8) -> io::Result<Vec<Placement>> {
    let root = files::root(root)?;
    if !(1..=5).contains(&panel) {
        return Err(files::invalid("panel number"));
    }
    lock::snapshot(&root, || {
        let docs = Documents::open(&root)?;
        let rows = docs.entries(&root)?;
        let by_id = rows
            .iter()
            .map(|e| (e.id.as_str(), e))
            .collect::<std::collections::BTreeMap<_, _>>();
        let mut placements = Vec::new();
        for (placement, registration) in docs.grid_references(panel)? {
            if let Some(&entry) = by_id.get(registration.as_str()) {
                placements.push(Placement {
                    root: root.clone(),
                    cell: Some(Cell {
                        visible: Visibility::placement(&root, panel, &placement),
                        panel,
                        placement,
                    }),
                    entry: entry.clone(),
                });
            }
        }
        Ok(placements)
    })
}

/// Quick actions list a registration once, even before it has any panel placements.
pub fn named_recipes(root: &Path) -> io::Result<Vec<Placement>> {
    let root = files::root(root)?;
    lock::snapshot(&root, || {
        Ok(Documents::open(&root)?
            .entries(&root)?
            .into_iter()
            .filter(|entry| entry.definition.is_some())
            .map(|entry| Placement {
                root: root.clone(),
                cell: None,
                entry,
            })
            .collect())
    })
}

/// Read a standalone script only inside the caller's workspace snapshot.
/// The returned UTF-8 source is the exact text to submit to the host.
pub fn script(root: &Path, expected: &Entry) -> io::Result<(std::path::PathBuf, String, String)> {
    use sha2::{Digest, Sha256};
    if expected.kind != "script" || !current(root, expected) {
        return Err(files::invalid("changed script registration"));
    }
    let relative = files::managed(
        root,
        Path::new(
            expected
                .path
                .as_deref()
                .ok_or_else(|| files::invalid("script path"))?,
        ),
    )?;
    let path = files::file(root, relative)?;
    let extension = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    if !extension.eq_ignore_ascii_case("jsx") && !extension.eq_ignore_ascii_case("js") {
        return Err(files::invalid("standalone UTF-8 JSX or JS only"));
    }
    let source = std::fs::read_to_string(&path)?;
    let plain = source.trim_start_matches('\u{feff}').trim();
    if plain.is_empty()
        || source.contains('\0')
        || plain.starts_with("@JSXBIN")
        || plain
            .split(['\n', '\r'])
            .any(|line| line.trim_start().starts_with('#'))
        || source.contains("#include")
        || source.contains("evalFile")
    {
        return Err(files::invalid(
            "standalone script without directives, includes or evalFile",
        ));
    }
    let digest = format!("{:x}", Sha256::digest(source.as_bytes()));
    if expected
        .digest
        .as_ref()
        .is_some_and(|saved| saved != &digest)
    {
        return Err(files::invalid("changed script bytes"));
    }
    Ok((path, digest, source))
}

/// Use only on the storage worker while holding the workspace snapshot lock.
pub fn current(root: &Path, expected: &Entry) -> bool {
    expected.visible()
        && Documents::open(root)
            .and_then(|docs| docs.entries(root))
            .is_ok_and(|items| items.contains(expected))
}

fn modify<T>(
    root: &Path,
    expected: Option<&Entry>,
    revoke: bool,
    update: impl FnOnce(&mut Documents, &Path) -> io::Result<T>,
) -> Result<T, ChangeError> {
    modify_while(root, expected, revoke, &|| true, update)
}

fn modify_while<T>(
    root: &Path,
    expected: Option<&Entry>,
    revoke: bool,
    active: &dyn Fn() -> bool,
    update: impl FnOnce(&mut Documents, &Path) -> io::Result<T>,
) -> Result<T, ChangeError> {
    let root = files::root(root)?;
    let mut attempted = false;
    lock::snapshot(&root, || {
        let mut docs = Documents::open(&root)?;
        let previous = docs.entries(&root)?;
        if expected.is_some_and(|entry| entry.unavailable.is_some() || !previous.contains(entry)) {
            return Err(files::invalid("changed preset registration"));
        }
        let result = update(&mut docs, &root)?;
        docs.entries(&root)?;
        attempted = true;
        let outcome = docs.commit(&root, active);
        if revoke
            && !matches!(
                outcome,
                Err(ChangeError::Unchanged(_) | ChangeError::Expired)
            )
        {
            if let Some(entry) = expected {
                Visibility::revoke(&root, &entry.id);
                for group in previous
                    .iter()
                    .filter(|row| row.members.contains(&entry.id))
                {
                    Visibility::revoke(&root, &group.id);
                }
            }
        }
        Ok(outcome.map(|_| result))
    })
    .map_err(|error| {
        if attempted {
            ChangeError::Unknown(error)
        } else if !active() {
            ChangeError::Expired
        } else {
            ChangeError::Unchanged(error)
        }
    })?
}

pub fn unregister(root: &Path, expected: &Entry) -> Result<(), ChangeError> {
    modify(root, Some(expected), true, |docs, _| docs.remove(expected))
}

/// Remove the managed original together with its registration. This is a
/// separate approval from `unregister`: only user-owned `assets/workspace`
/// files qualify, a shared original is refused, and recorded bytes are
/// re-verified before the registration commit. The file is removed only after
/// the commit succeeds; a failed removal reports `Partial` with the
/// registration already gone and the original left on disk.
pub fn delete_original(
    root: &Path,
    expected: &Entry,
    active: impl Fn() -> bool,
) -> Result<(), ChangeError> {
    use sha2::{Digest, Sha256};
    use std::fs::File;

    let root = files::root(root)?;
    let relative = expected
        .path
        .as_deref()
        .filter(|path| path.starts_with("assets/workspace/"))
        .ok_or_else(|| files::invalid("original file"))?;
    let asset: PathBuf = files::file(&root, Path::new(relative))?;
    modify_while(&root, Some(expected), true, &active, |docs, root| {
        if docs
            .entries(root)?
            .iter()
            .any(|row| row.id != expected.id && row.path.as_deref() == Some(relative))
        {
            return Err(files::invalid("shared original"));
        }
        if let Some(digest) = expected.digest.as_deref() {
            let mut hash = Sha256::new();
            let bytes = io::copy(&mut File::open(&asset)?, &mut hash)?;
            if bytes == 0 || format!("{:x}", hash.finalize()) != digest {
                return Err(files::invalid("changed original"));
            }
        }
        docs.remove(expected)
    })?;
    fs::remove_file(&asset).map_err(ChangeError::Partial)
}

pub fn edit(root: &Path, entry: &Entry, edit: Edit) -> Result<String, ChangeError> {
    let revoke = !matches!(edit, Edit::Duplicate(_) | Edit::Place(_));
    modify(root, Some(entry), revoke, |docs, root| {
        docs.edit(root, entry, edit)
    })
}

pub fn create(root: &Path, title: &str, source: New) -> Result<String, ChangeError> {
    create_while(root, title, source, || true)
}

/// A request can outlive its editor or workspace while walking managed folders.
pub fn create_while(
    root: &Path,
    title: &str,
    source: New,
    active: impl Fn() -> bool,
) -> Result<String, ChangeError> {
    if !active() {
        return Err(ChangeError::Expired);
    }
    modify_while(root, None, false, &active, |docs, root| {
        docs.create(root, title, source, &active)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{catalog::PRESETS, presets::load_ffx};
    use std::fs;

    const ASSET: &str = "assets/workspace/example.ffx";

    fn fixture() -> tempfile::TempDir {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1099");
        fs::create_dir_all(&scratch).unwrap();
        let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
        let root = run.path();
        for dir in ["presets", "workspaces", "assets/workspace", "control"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        fs::write(root.join(ASSET), b"fixture").unwrap();
        let presets = serde_json::json!({
            "version":1,
            "presets":[{"id":"sample","filePath":ASSET,"type":"preset"}]
        });
        fs::write(root.join(PRESETS), presets.to_string()).unwrap();
        fs::write(
            root.join("workspaces/workspace-1.json"),
            r#"[{"id":"sample","x":0,"y":0,"width":1,"height":1}]"#,
        )
        .unwrap();
        run
    }

    #[test]
    fn failed_last_publication_requires_a_fresh_review_of_the_remaining_registration() {
        let run = fixture();
        let root = run.path();
        let row = entries(root).unwrap().pop().unwrap();
        let tile = load_ffx(root, 1).unwrap().pop().unwrap();
        let result = modify(root, Some(&row), true, |docs, root| {
            docs.remove(&row)?;
            // Block just the last rename after reading the isolated fixture.
            fs::rename(root.join(PRESETS), root.join("original"))?;
            fs::create_dir(root.join(PRESETS))
        });
        assert!(matches!(result, Err(ChangeError::Partial(_))));
        assert!(!tile.current());
        fs::rename(root.join(PRESETS), root.join("obstruction")).unwrap();
        fs::rename(root.join("original"), root.join(PRESETS)).unwrap();
        assert!(load_ffx(root, 1).unwrap().is_empty());
        assert!(matches!(
            unregister(root, &row),
            Err(ChangeError::Unchanged(_))
        ));
        let remaining = entries(root).unwrap().pop().unwrap();
        assert_eq!(remaining.id, row.id);
        assert!(remaining.panels.is_empty());
        unregister(root, &remaining).unwrap();
        assert!(entries(root).unwrap().is_empty());
        assert_eq!(fs::read(root.join(ASSET)).unwrap(), b"fixture");
    }

    #[test]
    fn operation_lock_appearing_before_acknowledgement_requires_reloading_the_result() {
        let run = fixture();
        let root = run.path();
        let row = entries(root).unwrap().pop().unwrap();
        let result = modify(root, Some(&row), true, |docs, root| {
            docs.remove(&row)?;
            fs::write(root.join("control/operation.lock"), b"")
        });
        assert!(matches!(result, Err(ChangeError::Unknown(_))));
        assert!(!row.visible());
        assert!(entries(root).unwrap().is_empty());
        assert!(load_ffx(root, 1).unwrap().is_empty());
        assert_eq!(fs::read(root.join(ASSET)).unwrap(), b"fixture");
    }

    fn sha256(bytes: &[u8]) -> String {
        use sha2::{Digest, Sha256};
        format!("{:x}", Sha256::digest(bytes))
    }

    #[test]
    fn deleting_an_original_removes_the_registration_and_the_managed_file() {
        let run = fixture();
        let root = run.path();
        let row = entries(root).unwrap().pop().unwrap();
        delete_original(root, &row, || true).unwrap();
        assert!(entries(root).unwrap().is_empty());
        assert!(load_ffx(root, 1).unwrap().is_empty());
        assert!(!root.join(ASSET).exists());
    }

    #[test]
    fn a_shared_original_is_never_deleted() {
        let run = fixture();
        let root = run.path();
        let mut presets: serde_json::Value =
            serde_json::from_slice(&fs::read(root.join(PRESETS)).unwrap()).unwrap();
        presets["presets"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({"id":"copy","filePath":ASSET,"type":"preset"}));
        fs::write(root.join(PRESETS), presets.to_string()).unwrap();
        let row = entries(root)
            .unwrap()
            .into_iter()
            .find(|row| row.id == "sample")
            .unwrap();
        assert!(matches!(
            delete_original(root, &row, || true),
            Err(ChangeError::Unchanged(_))
        ));
        assert_eq!(entries(root).unwrap().len(), 2);
        assert_eq!(fs::read(root.join(ASSET)).unwrap(), b"fixture");
    }

    #[test]
    fn changed_original_bytes_block_deletion() {
        let run = fixture();
        let root = run.path();
        let mut presets: serde_json::Value =
            serde_json::from_slice(&fs::read(root.join(PRESETS)).unwrap()).unwrap();
        presets["presets"][0]["nativeSha256"] = serde_json::json!(sha256(b"other bytes"));
        fs::write(root.join(PRESETS), presets.to_string()).unwrap();
        let row = entries(root).unwrap().pop().unwrap();
        assert!(matches!(
            delete_original(root, &row, || true),
            Err(ChangeError::Unchanged(_))
        ));
        assert_eq!(entries(root).unwrap().len(), 1);
        assert_eq!(fs::read(root.join(ASSET)).unwrap(), b"fixture");
    }

    #[cfg(unix)]
    #[test]
    fn an_original_that_cannot_be_removed_reports_partial_with_registration_gone() {
        use std::os::unix::fs::PermissionsExt;
        let run = fixture();
        let root = run.path();
        let row = entries(root).unwrap().pop().unwrap();
        let dir = root.join("assets/workspace");
        let mut perms = fs::metadata(&dir).unwrap().permissions();
        perms.set_mode(0o555);
        fs::set_permissions(&dir, perms.clone()).unwrap();
        let result = delete_original(root, &row, || true);
        perms.set_mode(0o755);
        fs::set_permissions(&dir, perms).unwrap();
        assert!(matches!(result, Err(ChangeError::Partial(_))));
        assert!(entries(root).unwrap().is_empty());
        assert!(root.join(ASSET).exists());
    }
}
