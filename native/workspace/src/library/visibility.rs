//! An already rendered tile must stop before asking AE for a selection.
//! Re-reading the files on the worker remains authoritative across processes.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};

type Key = (PathBuf, Option<u8>, String);
type Leases = BTreeMap<Key, Weak<AtomicBool>>;
static LEASES: Mutex<Leases> = Mutex::new(BTreeMap::new());

#[derive(Clone, Debug)]
pub(crate) struct Visibility(Arc<AtomicBool>);

impl PartialEq for Visibility {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}
impl Eq for Visibility {}

impl Visibility {
    pub(crate) fn bind(root: &Path, id: &str) -> Self {
        Self::bind_key((root.to_owned(), None, id.to_owned()))
    }

    pub(crate) fn placement(root: &Path, panel: u8, id: &str) -> Self {
        Self::bind_key((root.to_owned(), Some(panel), id.to_owned()))
    }

    // `usize::is_multiple_of` needs rustc 1.87; the pinned toolchain is 1.85.
    #[allow(unknown_lints, clippy::manual_is_multiple_of)]
    fn bind_key(key: Key) -> Self {
        let mut entries = LEASES.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(shared) = entries.get(&key).and_then(Weak::upgrade) {
            return Self(shared);
        }
        if entries.len() % 128 == 0 {
            entries.retain(|_, live| live.strong_count() > 0);
        }
        let shared = Arc::new(AtomicBool::new(true));
        entries.insert(key, Arc::downgrade(&shared));
        Self(shared)
    }

    pub(crate) fn current(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }

    pub(super) fn revoke(root: &Path, id: &str) {
        Self::revoke_key((root.to_owned(), None, id.to_owned()));
    }

    pub(crate) fn detach(root: &Path, panel: u8, id: &str) {
        Self::revoke_key((root.to_owned(), Some(panel), id.to_owned()));
    }

    fn revoke_key(key: Key) {
        let mut entries = LEASES.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(live) = entries.remove(&key).and_then(|v| v.upgrade()) {
            live.store(false, Ordering::Release);
        }
    }
}

// A selection change revokes existing views even if the old folder is reopened
// with identical bytes. No approval or generation is persisted in a backup.
static GENERATIONS: Mutex<BTreeMap<PathBuf, u64>> = Mutex::new(BTreeMap::new());

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Generation(u64);

impl Generation {
    pub fn read(root: &Path) -> Self {
        let values = GENERATIONS
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        Self(values.get(root).copied().unwrap_or_default())
    }

    pub(crate) fn bytes(self) -> [u8; 8] {
        self.0.to_le_bytes()
    }

    /// Call only after the new location is durable.
    pub fn leave(root: &Path) {
        let mut values = GENERATIONS
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let value = values.entry(root.to_owned()).or_default();
        *value = value.wrapping_add(1);
        let mut entries = LEASES.lock().unwrap_or_else(|error| error.into_inner());
        entries.retain(|(path, _, _), weak| {
            if path != root {
                return true;
            }
            if let Some(live) = weak.upgrade() {
                live.store(false, Ordering::Release);
            }
            false
        });
    }
}
