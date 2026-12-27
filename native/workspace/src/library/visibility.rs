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

    fn bind_key(key: Key) -> Self {
        let mut entries = LEASES.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(shared) = entries.get(&key).and_then(Weak::upgrade) {
            return Self(shared);
        }
        if entries.len().is_multiple_of(128) {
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
