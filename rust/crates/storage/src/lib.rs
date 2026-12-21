//! User-visible managed storage, persistent caches, and operation history.
//!
//! Storage roots are session inputs. This crate never discovers an After Effects
//! installation or support directory from the registry, environment, or a fixed
//! operating-system path.

#[path = "ops/operation_history.rs"]
pub mod operation_history;
#[path = "ops/operation_lock.rs"]
pub mod operation_lock;
#[path = "ops/retention.rs"]
pub mod retention;
#[path = "ops/scoped.rs"]
pub mod scoped_ops;
#[path = "ops/transaction.rs"]
pub mod transaction;
#[path = "roots/manifest.rs"]
mod manifest;
#[path = "roots/path.rs"]
pub mod path;
#[path = "roots/relocation.rs"]
pub mod relocation;
#[path = "roots/root.rs"]
mod root;
#[path = "store/json_commit.rs"]
mod json_commit;
#[path = "store/json.rs"]
pub mod json_store;
#[path = "store/persistence_io.rs"]
pub mod persistence_io;
#[path = "store/persistent_cache.rs"]
pub mod persistent_cache;
#[path = "store/settings_files.rs"]
pub mod settings_files;
#[path = "store/snapshot.rs"]
pub mod snapshot;
#[path = "workspace/panel_persistence.rs"]
pub mod panel_persistence;
#[path = "workspace/widget_state.rs"]
pub mod widget_state;
#[path = "workspace/layout.rs"]
pub mod workspace_layout;
#[path = "workspace/records.rs"]
pub mod workspace_records;
pub mod migration;
pub mod tool_handoff;

pub mod clipboard;
pub mod i18n_preference;

pub use json_commit::{JsonFile, JsonRevision, WriteError};
pub use json_store::{JsonFileStore, JsonStoreError};
pub use manifest::{
    ApplicationFolderManifest, DisposableScratchScope, ManagedStatePolicy, ManifestItem,
    RegisteredStorageKey, RegisteredStorageKind, ResetOperationError, ResetOutcome,
    ResetTargetError, MANAGED_RESET_PATHS, SEARCH_CACHE_RELATIVE_PATH,
};
pub use operation_lock::{LockError, MutationContext, OperationLock, OperationLockGuard};
pub use path::{
    ManagedRelativePath, ManagedRelativePathError, RegisteredDirectory, RegisteredPath,
};
pub use persistence_io::{
    PersistenceIoHandler, PersistenceReadJsonRequest, PersistenceReadJsonResponse,
    PersistenceReadTextRequest, PersistenceReadTextResponse, PersistenceRemoveJsonRequest,
    PersistenceWriteJsonRequest,
};
pub use retention::{DiagnosticBundleStore, RetentionStoreError, WorkerLogStore};
pub use root::{
    HostSessionRoots, ManagedRoot, ManagedRootSelection, ManagedRootSource, ResolvedStorageRoots,
    RootValidationError, SessionAppRoot, SessionSupportRoot, SharedBrowseRoot,
};
pub use transaction::{
    CommitReceipt, InvocationId, RecoveryError, RecoveryReport, Revision, Transaction,
    TransactionError, TransactionState,
};

/// Stable identifier for this crate's architectural responsibility.
pub const RESPONSIBILITY: &str = "managed storage and persistent local state";

/// Marker for storage-owned operations while their request contracts are added.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct StorageBoundary;

impl StorageBoundary {
    /// Creates an unconfigured storage boundary.
    #[must_use]
    pub const fn new() -> Self {
        Self
    }
}

#[cfg(test)]
mod tests {
    use super::{StorageBoundary, RESPONSIBILITY};

    #[test]
    fn boundary_owns_persistent_local_state() {
        assert_eq!(StorageBoundary::new(), StorageBoundary);
        assert_eq!(RESPONSIBILITY, "managed storage and persistent local state");
    }
}
