//! Workspace-level preset registration and references. Never delete the asset.
mod documents;
mod records;
mod visibility;

use crate::{files, lock};
use documents::Documents;
pub use records::{register_download, Edit, New};
use std::{io, path::Path};
pub(crate) use visibility::Visibility;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub revision: String,
    pub members: Vec<String>,
    pub path: Option<String>,
    pub digest: Option<String>,
    /// Keep the exact UTF-8 recipe. Re-encoding its f64 values can lose precision.
    pub definition: Option<String>,
    pub panels: Vec<u8>,
}

#[derive(Debug)]
pub enum ChangeError {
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
    Documents::open(root)
        .and_then(|docs| docs.entries(root))
        .is_ok_and(|items| items.contains(expected))
}

fn modify<T>(
    root: &Path,
    expected: Option<&Entry>,
    revoke: bool,
    update: impl FnOnce(&mut Documents, &Path) -> io::Result<T>,
) -> Result<T, ChangeError> {
    let root = files::root(root)?;
    let mut attempted = false;
    lock::snapshot(&root, || {
        let mut docs = Documents::open(&root)?;
        let previous = docs.entries(&root)?;
        if expected.is_some_and(|entry| !previous.contains(entry)) {
            return Err(files::invalid("changed preset registration"));
        }
        let result = update(&mut docs, &root)?;
        docs.entries(&root)?;
        attempted = true;
        let outcome = docs.commit(&root);
        if revoke && !matches!(outcome, Err(ChangeError::Unchanged(_))) {
            if let Some(entry) = expected {
                Visibility::revoke(&root, &entry.id);
            }
        }
        Ok(outcome.map(|_| result))
    })
    .map_err(|error| {
        if attempted {
            ChangeError::Unknown(error)
        } else {
            ChangeError::Unchanged(error)
        }
    })?
}

pub fn unregister(root: &Path, expected: &Entry) -> Result<(), ChangeError> {
    modify(root, Some(expected), true, |docs, _| docs.remove(expected))
}

pub fn edit(root: &Path, entry: &Entry, edit: Edit) -> Result<String, ChangeError> {
    let revoke = !matches!(edit, Edit::Duplicate(_) | Edit::Place(_));
    modify(root, Some(entry), revoke, |docs, root| {
        docs.edit(root, entry, edit)
    })
}

pub fn create(root: &Path, title: &str, source: New) -> Result<String, ChangeError> {
    modify(root, None, false, |docs, root| {
        docs.create(root, title, source)
    })
}
