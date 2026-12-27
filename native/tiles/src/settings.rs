//! Operation settings belong to the active installation or an isolated test copy.
use crate::{selected_root, Failed};
use std::{
    collections::BTreeMap,
    fs::File,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

use ty_plus_workspace::library::Generation;

const LIMIT: u64 = 65_536;
const KINDS: [&str; 2] = ["motion", "easing"];
type Slot = Result<Option<Vec<u8>>, Failed>;

#[derive(Clone)]
pub struct Settings {
    generation: Generation,
    root: PathBuf,
    slots: BTreeMap<&'static str, Slot>,
}

fn failure(error: io::Error) -> Failed {
    Failed::Unchanged(format!("Cannot access saved settings. {error}"))
}

fn read_slot(path: &Path) -> Slot {
    match path.symlink_metadata() {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(failure(e)),
        Ok(info) if !info.is_file() => {
            return Err(Failed::Unchanged("Invalid settings file.".into()))
        }
        _ => {}
    }
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(failure)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(failure)?;
    if bytes.len() as u64 > LIMIT {
        return Err(Failed::Unchanged("Settings are too large.".into()));
    }
    Ok(Some(bytes))
}

impl Settings {
    pub fn read(root: &Path) -> Self {
        let generation = Generation::read(root);
        let slots = KINDS
            .into_iter()
            .map(|kind| {
                let result = selected_root(root)
                    .and_then(|root| read_slot(&root.join(format!(".ty-plus-{kind}.json"))));
                (kind, result)
            })
            .collect();
        Self {
            generation,
            root: root.to_owned(),
            slots,
        }
    }

    pub(crate) fn current(&self) -> bool {
        self.generation == Generation::read(&self.root)
    }

    pub fn get(&self, kind: &str) -> Result<Option<&[u8]>, Failed> {
        if !self.current() {
            return Err(Failed::Expired);
        }
        self.slots
            .get(kind)
            .ok_or(Failed::WrongCommand)?
            .as_ref()
            .map(|value| value.as_deref())
            .map_err(Clone::clone)
    }

    pub fn matches_slot(&self, other: &Self, kind: &str) -> Result<bool, Failed> {
        Ok(self.root == other.root && self.get(kind)? == other.get(kind)?)
    }

    /// Hold the same snapshot as replace. A preview of an old slot cannot
    /// race a save between the final read and the host dispatch.
    pub(crate) fn with_current<T>(
        &self,
        kind: &str,
        dispatch: impl FnOnce() -> Result<T, Failed>,
    ) -> Result<T, Failed> {
        let expected = self.get(kind)?.ok_or(Failed::Changed)?;
        let root = selected_root(&self.root)?;
        let mut sent = false;
        ty_plus_workspace::presets::with_snapshot(&root, || {
            let path = root.join(format!(".ty-plus-{kind}.json"));
            if !self.current() || read_slot(&path)?.as_deref() != Some(expected) {
                return Err(Failed::Unchanged(
                    "Saved settings changed. Reload and review them again.".into(),
                ));
            }
            sent = true;
            dispatch()
        })
        .map_err(|error| {
            if sent {
                Failed::Unknown(error.to_string())
            } else {
                failure(error)
            }
        })?
    }

    pub fn replace(
        self,
        kind: &str,
        bytes: &[u8],
        active: impl FnOnce() -> bool,
    ) -> Result<Self, Failed> {
        let expected = self.get(kind)?;
        let root = selected_root(&self.root)?;
        if bytes.is_empty() || bytes.len() as u64 > LIMIT {
            return Err(Failed::Unchanged("Invalid settings size.".into()));
        }
        let path = root.join(format!(".ty-plus-{kind}.json"));
        let mut staged = tempfile::NamedTempFile::new_in(&root).map_err(failure)?;
        staged.write_all(bytes).map_err(failure)?;
        staged.as_file().sync_all().map_err(failure)?;
        ty_plus_workspace::presets::with_snapshot(&root, || {
            if read_slot(&path)?.as_deref() != expected {
                return Err(Failed::Unchanged(
                    "Saved settings changed. Reload before saving.".into(),
                ));
            }
            if !active() || !self.current() {
                return Err(Failed::Expired);
            }
            selected_root(&root)?;
            staged.persist(&path).map_err(|e| failure(e.error))?;
            let saved = Self::read(&root);
            if saved.get(kind).ok().flatten() != Some(bytes) {
                return Err(Failed::Unknown(
                    "Could not verify the saved settings. Reload before applying.".into(),
                ));
            }
            Ok(saved)
        })
        .map_err(|e| Failed::Unknown(format!("Check the saved settings. {e}")))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_preserve_newer_writes_and_reject_dismissed_requests() {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
        std::fs::create_dir_all(&scratch).unwrap();
        let dir = tempfile::tempdir_in(scratch).unwrap();
        let root = dir.path();
        File::create(root.join(".ty-plus-test-copy")).unwrap();
        let initial = Settings::read(root);
        assert!(initial.get("../presets").is_err());
        let saved = initial
            .clone()
            .replace("motion", b"first", || true)
            .unwrap();
        assert_eq!(saved.get("motion").unwrap(), Some(&b"first"[..]));
        assert!(initial.replace("motion", b"stale", || true).is_err());
        assert!(saved.clone().replace("motion", b"next", || false).is_err());
        let both = saved.replace("easing", b"second", || true).unwrap();
        assert_eq!(both.get("motion").unwrap(), Some(&b"first"[..]));
        std::fs::remove_file(root.join(".ty-plus-test-copy")).unwrap();
        assert!(both.replace("easing", b"lost", || true).is_err());
    }
}
