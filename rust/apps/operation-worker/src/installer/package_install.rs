//! Catalog package install / list / update-check / uninstall pipeline.
//!
//! Contract: ADR-0009 + `docs/architecture/catalog/{api-contract,schema}`.
//! A package is a ZIP whose root carries `ty-plus.manifest.json`; the
//! declared `install.rootPath` selects the payload directory. Downloads go
//! through the verified `DownloadClient` (sha256 + sizeBytes), archives are
//! inspected by `ty_plus_online::package::inspect_package` (traversal,
//! symlink, encrypted entries and size/entry limits rejected), and the
//! payload lands under `<managed_root>/packages/<contentId>/revisions/r<N>/`
//! with an atomic `installed.json` record. Any failure before the record
//! commit leaves the previous install untouched (fail-safe rollback).

use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use serde::Serialize;
use sha2::{Digest, Sha256};
use ty_plus_online::catalog::{CatalogError, DownloadDescriptorDto};
use ty_plus_online::download::{CancelFlag, DownloadError, DownloadReceipt, SignedDownload};
use ty_plus_online::package::{
    InstalledPackageFile, InstalledPackageRecord, PackageError, PackageInspection,
    PackageUpdateState, SUPPORTED_HOST_PLATFORM, decide_package_update, inspect_package,
    is_content_id, record_app_version_compatible, record_supports_host,
};
use ty_plus_protocol::StableErrorCode;
use ty_plus_storage::{MutationContext, RegisteredPath, Transaction};

/// Directory (managed-root relative) that owns all installed packages.
pub const PACKAGES_ROOT: &str = "packages";

/// Staging directory name inside the packages root. Never committed.
const STAGING_DIR: &str = ".staging";

/// Record file name inside each package directory.
const RECORD_FILE: &str = "installed.json";

/// Network + download surface the pipeline needs. `OnlineComposition`
/// implements this over the real catalog/download clients; tests inject
/// fakes so every branch is deterministic.
pub trait PackageBackend {
    /// Returns true when the connectivity probe currently reports online.
    fn is_online(&mut self) -> bool;

    /// Resolves the download descriptor for `content_id`.
    ///
    /// # Errors
    /// `CatalogError::Http` with status 404 means the content is revoked or
    /// unknown; every other variant is a remote/transport failure.
    fn download_descriptor(
        &mut self,
        content_id: &str,
    ) -> Result<DownloadDescriptorDto, CatalogError>;

    /// Fetches the published entry revision for update checks.
    ///
    /// # Errors
    /// Same contract as [`Self::download_descriptor`]; `Ok(None)` is not
    /// used — 404 surfaces as `CatalogError::Http`.
    fn entry_revision(&mut self, content_id: &str) -> Result<u32, CatalogError>;

    /// Streams `signed` into `sink`, verifying sha256/sizeBytes.
    ///
    /// # Errors
    /// `DownloadError` on transport, integrity, or cancellation failure.
    fn download_archive<W: Write>(
        &mut self,
        signed: &SignedDownload,
        sink: &mut W,
        cancel: &CancelFlag,
        on_progress: &dyn Fn(u64, u64),
    ) -> Result<DownloadReceipt, DownloadError>;
}

/// Failures produced by the package pipeline, mapped onto stable wire
/// codes by [`package_error_wire`].
#[derive(Debug)]
pub enum PackageOpError {
    /// Connectivity is offline or the remote configuration is absent.
    Offline,
    /// The content id does not resolve (404 — revoked, draft, or unknown).
    NotFound,
    /// Caller input failed validation.
    InvalidRequest(String),
    /// The package does not support this host platform or app version.
    Incompatible(String),
    /// Downloaded bytes or declared metadata failed integrity checks.
    Integrity(String),
    /// The downloaded asset passed integrity verification but is not a
    /// valid package archive — the published content violates the
    /// package contract (e.g. a loose file served where an ADR-0009
    /// archive was expected).
    InvalidPackage(String),
    /// The archive violates a safety rule (traversal, symlink, encrypted,
    /// limits, duplicate paths, missing/invalid manifest).
    UnsafeArchive(String),
    /// The remote service returned an unexpected response.
    Remote(String),
    /// Local filesystem or record-store failure.
    Storage(String),
    /// The operation was cancelled.
    Cancelled,
}

impl std::fmt::Display for PackageOpError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Offline => f.write_str("package operation requires connectivity"),
            Self::NotFound => f.write_str("catalog content not found"),
            Self::InvalidRequest(detail) => write!(f, "invalid package request: {detail}"),
            Self::Incompatible(detail) => write!(f, "package incompatible: {detail}"),
            Self::Integrity(detail) => write!(f, "package integrity failure: {detail}"),
            Self::InvalidPackage(detail) => write!(f, "invalid package content: {detail}"),
            Self::UnsafeArchive(detail) => write!(f, "package archive rejected: {detail}"),
            Self::Remote(detail) => write!(f, "catalog request failed: {detail}"),
            Self::Storage(detail) => write!(f, "package storage failed: {detail}"),
            Self::Cancelled => f.write_str("package operation cancelled"),
        }
    }
}

impl std::error::Error for PackageOpError {}

/// `user_safe_detail` must be non-empty, bounded, and free of control
/// characters (same contract as `update_install::safe_detail`).
fn safe_detail(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw.chars().filter(|c| !c.is_control()).take(400).collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() {
        fallback.to_owned()
    } else {
        cleaned.to_owned()
    }
}

/// Maps a pipeline failure onto `(code, retryable, user_safe_detail)` so the
/// panel can distinguish offline, revoked (404), incompatible, corrupted,
/// and traversal-rejected packages explicitly.
pub fn package_error_wire(error: &PackageOpError) -> (StableErrorCode, bool, String) {
    match error {
        PackageOpError::Offline => (
            StableErrorCode::NetworkUnavailable,
            true,
            "network unavailable".to_owned(),
        ),
        PackageOpError::NotFound => (
            StableErrorCode::NotFound,
            false,
            "catalog content not found".to_owned(),
        ),
        PackageOpError::InvalidRequest(detail) => (
            StableErrorCode::InvalidRequest,
            false,
            safe_detail(detail, "invalid package request"),
        ),
        PackageOpError::Incompatible(detail) => (
            StableErrorCode::IncompatibleProtocol,
            false,
            safe_detail(detail, "package is incompatible with this host"),
        ),
        PackageOpError::Integrity(detail) => (
            StableErrorCode::IntegrityMismatch,
            false,
            safe_detail(detail, "package failed integrity verification"),
        ),
        PackageOpError::InvalidPackage(detail) => (
            StableErrorCode::InvalidPackage,
            false,
            safe_detail(detail, "published asset is not a valid package"),
        ),
        PackageOpError::UnsafeArchive(detail) => (
            StableErrorCode::PathOutsideAllowedScope,
            false,
            safe_detail(detail, "package archive rejected"),
        ),
        PackageOpError::Remote(detail) => (
            StableErrorCode::RemoteRejected,
            true,
            safe_detail(detail, "catalog request failed"),
        ),
        PackageOpError::Storage(detail) => {
            if detail.contains("permission") {
                (
                    StableErrorCode::PermissionDenied,
                    false,
                    safe_detail(detail, "package storage permission denied"),
                )
            } else {
                (
                    StableErrorCode::InternalError,
                    false,
                    safe_detail(detail, "package storage failed"),
                )
            }
        }
        PackageOpError::Cancelled => (
            StableErrorCode::Cancelled,
            false,
            "package operation cancelled".to_owned(),
        ),
    }
}

fn map_catalog_error(error: CatalogError) -> PackageOpError {
    match error {
        CatalogError::Http { status: 404, .. } => PackageOpError::NotFound,
        CatalogError::Http { detail, .. } => PackageOpError::Remote(detail),
        CatalogError::InvalidInput(detail) => PackageOpError::InvalidRequest(detail),
        CatalogError::Transport(_) => PackageOpError::Offline,
        CatalogError::InvalidResponse(detail) => PackageOpError::Remote(detail),
    }
}

fn map_download_error(error: DownloadError) -> PackageOpError {
    match error {
        DownloadError::Cancelled => PackageOpError::Cancelled,
        DownloadError::HashMismatch { .. } | DownloadError::LengthMismatch { .. } => {
            PackageOpError::Integrity(error.to_string())
        }
        DownloadError::InvalidSignedUrl(detail) => PackageOpError::Remote(detail),
        DownloadError::RedirectEscape { .. } => PackageOpError::UnsafeArchive(error.to_string()),
        DownloadError::Http { .. } | DownloadError::Transport(_) => PackageOpError::Offline,
        DownloadError::Write(detail) => PackageOpError::Storage(detail),
    }
}

fn map_package_error(error: PackageError) -> PackageOpError {
    match error {
        PackageError::InvalidManifest(detail) | PackageError::ManifestMismatch(detail) => {
            PackageOpError::Integrity(detail)
        }
        PackageError::Incompatible(detail) => PackageOpError::Incompatible(detail),
        PackageError::Archive(detail) => PackageOpError::InvalidPackage(detail),
        PackageError::UnsafeArchive(detail) => PackageOpError::UnsafeArchive(detail),
        PackageError::EmptyPayload => PackageOpError::Integrity("empty payload".into()),
    }
}

fn io_error(context: &str) -> impl Fn(std::io::Error) -> PackageOpError + '_ {
    move |error| PackageOpError::Storage(format!("{context}: {error}"))
}

/// Returns `<managed_root>/packages`.
#[must_use]
pub fn packages_root(managed_root: &Path) -> PathBuf {
    managed_root.join(PACKAGES_ROOT)
}

fn package_dir(packages_root: &Path, content_id: &str) -> PathBuf {
    packages_root.join(content_id)
}

fn staging_dir(packages_root: &Path, content_id: &str, operation_id: &str) -> PathBuf {
    // operation_id is a request id (validated identifier charset upstream);
    // sanitize defensively anyway so a hostile id cannot escape staging.
    let safe: String = operation_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect();
    packages_root
        .join(STAGING_DIR)
        .join(format!("{content_id}-{safe}"))
}

/// Cancellation, progress, and pre-commit hooks shared by the install
/// pipeline. Grouped so `install_package` / `install_inner` stay within the
/// argument-count lint.
pub(crate) struct InstallHooks<'a> {
    /// Cooperative cancellation flag polled at chunk boundaries.
    pub cancel: &'a CancelFlag,
    /// Download progress callback `(completed_bytes, total_bytes)`.
    pub on_progress: &'a dyn Fn(u64, u64),
    /// Runs after payload verification, before the record commit.
    pub before_commit: &'a dyn Fn() -> Result<(), PackageOpError>,
}

/// Installs `content_id` from the public catalog.
///
/// Steps: connectivity gate → descriptor → verified download into staging →
/// archive inspection → compatibility gate → payload extraction with
/// per-file sha256 → atomic record commit → stale revision cleanup. Any
/// failure removes the staging directory and leaves the previous install
/// untouched.
///
/// # Errors
/// [`PackageOpError`] on offline, revoked (404), incompatible, unsafe
/// archive, integrity, storage, or cancellation failure.
pub fn install_package<B: PackageBackend>(
    managed_root: &Path,
    backend: &mut B,
    content_id: &str,
    app_version: Option<&str>,
    operation_id: &str,
    authority: &MutationContext<'_>,
    hooks: &InstallHooks<'_>,
) -> Result<InstalledPackageRecord, PackageOpError> {
    if !is_content_id(content_id) {
        return Err(PackageOpError::InvalidRequest(format!(
            "invalid content id: {content_id}"
        )));
    }
    if !backend.is_online() {
        return Err(PackageOpError::Offline);
    }

    let root = packages_root(managed_root);
    let staging = staging_dir(&root, content_id, operation_id);
    let result = install_inner(
        &root,
        &staging,
        backend,
        content_id,
        app_version,
        authority,
        hooks,
    );
    // Staging is never part of a committed install; remove it on every path.
    if staging.exists() {
        let _ = fs::remove_dir_all(&staging);
    }
    // Reclaim the shared `.staging` parent when this was the only in-flight
    // operation; a concurrent install keeps it (remove_dir fails non-empty).
    if let Some(parent) = staging.parent() {
        let _ = fs::remove_dir(parent);
    }
    result
}

fn install_inner<B: PackageBackend>(
    root: &Path,
    staging: &Path,
    backend: &mut B,
    content_id: &str,
    app_version: Option<&str>,
    authority: &MutationContext<'_>,
    hooks: &InstallHooks<'_>,
) -> Result<InstalledPackageRecord, PackageOpError> {
    let descriptor = backend
        .download_descriptor(content_id)
        .map_err(map_catalog_error)?;
    let signed = SignedDownload {
        url: descriptor.url.clone(),
        sha256: descriptor.sha256.clone(),
        expected_size: Some(descriptor.size_bytes),
    };
    signed
        .validate()
        .map_err(|error| PackageOpError::Integrity(error.to_string()))?;

    fs::create_dir_all(staging).map_err(io_error("create staging dir"))?;
    let archive_path = staging.join("package.zip");
    let receipt = {
        let mut file = fs::File::create(&archive_path).map_err(io_error("create archive file"))?;
        backend
            .download_archive(&signed, &mut file, hooks.cancel, hooks.on_progress)
            .map_err(map_download_error)?
    };
    if hooks.cancel.is_cancelled() {
        return Err(PackageOpError::Cancelled);
    }

    let inspection = {
        let file = fs::File::open(&archive_path).map_err(io_error("open archive"))?;
        inspect_package(file).map_err(map_package_error)?
    };
    if inspection.manifest.content_id != content_id {
        return Err(PackageOpError::Integrity(format!(
            "manifest contentId {} does not match requested {content_id}",
            inspection.manifest.content_id
        )));
    }
    if !inspection.manifest.supports_host_platform() {
        return Err(PackageOpError::Incompatible(format!(
            "package does not support {SUPPORTED_HOST_PLATFORM}"
        )));
    }
    if let Some(app_version) = app_version {
        if !inspection.manifest.app_version_compatible(app_version) {
            return Err(PackageOpError::Incompatible(format!(
                "app version {app_version} outside compatibility bounds"
            )));
        }
    }

    let payload_dir = staging.join("payload");
    let files = extract_payload(&archive_path, &inspection, &payload_dir, hooks.cancel)?;

    // Commit: move the verified payload into the revision directory, then
    // publish the record atomically. The record names the payload dir, so a
    // crash before commit leaves the previous record + payload consistent.
    let target = package_dir(root, content_id);
    let revision_dir_name = format!("revisions/r{}", descriptor.revision);
    let revisions_dir = target.join("revisions");
    let revision_dir = revisions_dir.join(format!("r{}", descriptor.revision));
    fs::create_dir_all(&revisions_dir).map_err(io_error("create revisions dir"))?;
    // The native client uses an empty staging root. Standard IPC clients
    // keep the original disk format and do not request this evidence.
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--package-receipt")) {
        write_archive_receipt(&target, &descriptor, &receipt)?;
    }
    if revision_dir.exists() {
        fs::remove_dir_all(&revision_dir).map_err(io_error("replace revision dir"))?;
    }
    fs::rename(&payload_dir, &revision_dir).map_err(io_error("commit payload"))?;

    let record = InstalledPackageRecord {
        content_id: content_id.to_owned(),
        revision: descriptor.revision,
        version: inspection.manifest.version.clone(),
        kind: inspection.manifest.kind.clone(),
        title: inspection.manifest.title.clone(),
        description: Some(inspection.manifest.description.clone()).filter(|d| !d.is_empty()),
        license_id: inspection.manifest.license.id.clone(),
        platforms: inspection.manifest.platforms.clone(),
        compatibility: inspection.manifest.compatibility.clone(),
        files,
        payload_dir: revision_dir_name,
        installed_at: chrono::Utc::now().to_rfc3339(),
    };
    (hooks.before_commit)()?;
    write_record(authority, &target, &record)?;

    // Best-effort cleanup of superseded revision payloads. The committed
    // record is authoritative; leftover dirs are reclaimed here and by
    // uninstall.
    if let Ok(entries) = fs::read_dir(&revisions_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path != revision_dir {
                let _ = fs::remove_dir_all(&path);
            }
        }
    }
    let _ = fs::remove_file(archive_path);

    Ok(record)
}

/// Separate from the payload and installed.json. Never persist a signed URL.
fn write_archive_receipt(
    target: &Path,
    descriptor: &DownloadDescriptorDto,
    receipt: &DownloadReceipt,
) -> Result<(), PackageOpError> {
    if receipt.bytes_written != descriptor.size_bytes
        || !receipt.sha256.eq_ignore_ascii_case(&descriptor.sha256)
    {
        return Err(PackageOpError::Integrity("archive receipt mismatch".into()));
    }
    let evidence = serde_json::json!({
        "revision": descriptor.revision,
        "name": descriptor.file_name,
        "size": receipt.bytes_written,
        "sha256": receipt.sha256.to_ascii_lowercase(),
    });
    let mut output = fs::File::create_new(target.join("archive.json"))
        .map_err(io_error("create archive receipt"))?;
    output
        .write_all(evidence.to_string().as_bytes())
        .and_then(|()| output.sync_all())
        .map_err(io_error("save archive receipt"))
}

/// Extracts the payload declared by `inspection` into `dest_dir`, verifying
/// each file's size and computing its SHA-256 for the install record.
fn extract_payload(
    archive_path: &Path,
    inspection: &PackageInspection,
    dest_dir: &Path,
    cancel: &CancelFlag,
) -> Result<Vec<InstalledPackageFile>, PackageOpError> {
    let file = fs::File::open(archive_path).map_err(io_error("open archive"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| PackageOpError::UnsafeArchive(e.to_string()))?;

    let root_path = inspection
        .manifest
        .install
        .root_path
        .as_deref()
        .unwrap_or("");
    let prefix = if root_path.is_empty() {
        String::new()
    } else {
        format!("{root_path}/")
    };
    let wanted: HashSet<&str> = inspection
        .payload
        .iter()
        .map(|entry| entry.path.as_str())
        .collect();

    let mut files = Vec::with_capacity(wanted.len());
    for index in 0..archive.len() {
        if cancel.is_cancelled() {
            return Err(PackageOpError::Cancelled);
        }
        let mut entry = archive
            .by_index(index)
            .map_err(|e| PackageOpError::UnsafeArchive(e.to_string()))?;
        if entry.is_dir() || !entry.is_file() {
            continue;
        }
        let Some(relative) = entry.enclosed_name() else {
            continue;
        };
        let archive_path = relative
            .components()
            .map(|component| component.as_os_str().to_string_lossy().into_owned())
            .collect::<Vec<_>>()
            .join("/");
        let Some(payload_relative) = archive_path.strip_prefix(&prefix) else {
            continue;
        };
        if payload_relative.is_empty() || !wanted.contains(payload_relative) {
            continue;
        }

        // Defense in depth: the payload path was validated during
        // inspection; re-check before touching the filesystem.
        let target = dest_dir.join(payload_relative);
        if !target.starts_with(dest_dir) {
            return Err(PackageOpError::UnsafeArchive(format!(
                "payload path escapes destination: {payload_relative}"
            )));
        }
        for component in Path::new(payload_relative).components() {
            if !matches!(component, Component::Normal(_)) {
                return Err(PackageOpError::UnsafeArchive(format!(
                    "payload path has unsafe component: {payload_relative}"
                )));
            }
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(io_error("create payload dir"))?;
        }
        let mut out = fs::File::create(&target).map_err(io_error("create payload file"))?;
        let mut hasher = Sha256::new();
        let mut written = 0_u64;
        let mut buffer = vec![0_u8; 64 * 1024];
        loop {
            let n = entry
                .read(&mut buffer)
                .map_err(|e| PackageOpError::UnsafeArchive(e.to_string()))?;
            if n == 0 {
                break;
            }
            out.write_all(&buffer[..n])
                .map_err(io_error("write payload file"))?;
            hasher.update(&buffer[..n]);
            written += n as u64;
        }
        if written != entry.size() {
            return Err(PackageOpError::Integrity(format!(
                "payload size mismatch for {payload_relative}"
            )));
        }
        files.push(InstalledPackageFile {
            path: payload_relative.to_owned(),
            size: written,
            sha256: hex_encode(&hasher.finalize()),
        });
    }
    if files.len() != wanted.len() {
        return Err(PackageOpError::Integrity(
            "archive payload did not match inspection".into(),
        ));
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// Atomically publishes `record` at `<package_dir>/installed.json` through
/// the managed-root transaction boundary.
fn write_record(
    authority: &MutationContext<'_>,
    package_dir: &Path,
    record: &InstalledPackageRecord,
) -> Result<(), PackageOpError> {
    fs::create_dir_all(package_dir).map_err(io_error("create package dir"))?;
    let relative = RegisteredPath::new(
        Path::new(PACKAGES_ROOT)
            .join(record.content_id.as_str())
            .join(RECORD_FILE),
    )
    .map_err(|error| PackageOpError::InvalidRequest(error.to_string()))?;
    let bytes = serde_json::to_vec_pretty(record)
        .map_err(|error| PackageOpError::Storage(error.to_string()))?;
    let mut transaction = Transaction::prepare(
        authority.guard(),
        relative,
        authority.invocation_id().clone(),
    )
    .map_err(|error| PackageOpError::Storage(error.to_string()))?;
    transaction
        .write_all(&bytes)
        .map_err(|error| PackageOpError::Storage(error.to_string()))?;
    transaction
        .flush()
        .map_err(|error| PackageOpError::Storage(error.to_string()))?;
    transaction
        .commit()
        .map_err(|error| PackageOpError::Storage(error.to_string()))?;
    Ok(())
}

/// Lists every locally installed package record.
///
/// # Errors
/// `PackageOpError::Storage` when the packages root cannot be read or a
/// record file is corrupt (fail-closed: a corrupt record is surfaced, not
/// silently dropped).
pub fn list_installed(managed_root: &Path) -> Result<Vec<InstalledPackageRecord>, PackageOpError> {
    let root = packages_root(managed_root);
    let mut records = Vec::new();
    let entries = match fs::read_dir(&root) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(records),
        Err(error) => return Err(PackageOpError::Storage(error.to_string())),
    };
    for entry in entries {
        let entry = entry.map_err(|error| PackageOpError::Storage(error.to_string()))?;
        let file_type = entry
            .file_type()
            .map_err(|error| PackageOpError::Storage(error.to_string()))?;
        if !file_type.is_dir() {
            continue;
        }
        let record_path = entry.path().join(RECORD_FILE);
        let bytes = match fs::read(&record_path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(PackageOpError::Storage(error.to_string())),
        };
        let record: InstalledPackageRecord = serde_json::from_slice(&bytes)
            .map_err(|error| PackageOpError::Storage(format!("corrupt install record: {error}")))?;
        records.push(record);
    }
    records.sort_by(|a, b| a.content_id.cmp(&b.content_id));
    Ok(records)
}

/// Wire item for `online.package.check-updates`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageStatusItem {
    /// Catalog content id.
    pub content_id: String,
    /// Update-check outcome.
    pub state: PackageUpdateState,
    /// Currently installed catalog revision.
    pub installed_revision: u32,
    /// Currently installed package version.
    pub installed_version: String,
    /// Latest published revision when the check reached the catalog.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_revision: Option<u32>,
}

/// Checks every installed package against the catalog.
///
/// Offline short-circuits every item to [`PackageUpdateState::Offline`]
/// without touching the network per item. A 404 marks the item
/// [`PackageUpdateState::Revoked`]; other remote failures mark it
/// [`PackageUpdateState::Error`]. Platform/app compatibility is evaluated
/// from the stored record (fail-closed on unparseable bounds).
///
/// # Errors
/// `PackageOpError::Storage` when local records cannot be read.
pub fn check_updates<B: PackageBackend>(
    managed_root: &Path,
    backend: &mut B,
    app_version: Option<&str>,
) -> Result<Vec<PackageStatusItem>, PackageOpError> {
    let records = list_installed(managed_root)?;
    let online = backend.is_online();
    let mut items = Vec::with_capacity(records.len());
    for record in records {
        let compatible = record_supports_host(&record)
            && app_version.is_none_or(|version| record_app_version_compatible(&record, version));
        let (state, latest_revision) = if !online {
            (PackageUpdateState::Offline, None)
        } else {
            match backend.entry_revision(&record.content_id) {
                Ok(revision) => (
                    decide_package_update(record.revision, compatible, Some(revision), true),
                    Some(revision),
                ),
                Err(CatalogError::Http { status: 404, .. }) => (PackageUpdateState::Revoked, None),
                Err(_) => (PackageUpdateState::Error, None),
            }
        };
        items.push(PackageStatusItem {
            content_id: record.content_id,
            state,
            installed_revision: record.revision,
            installed_version: record.version,
            latest_revision,
        });
    }
    Ok(items)
}

/// Removes an installed package: payload revisions and the install record.
///
/// Returns `true` when a package directory existed and was removed.
/// Uninstall is idempotent — a missing package reports `false`, not an
/// error. The content id is validated before it touches the filesystem.
///
/// # Errors
/// `PackageOpError::InvalidRequest` on a malformed id,
/// `PackageOpError::Storage` on filesystem failure.
pub fn uninstall_package(managed_root: &Path, content_id: &str) -> Result<bool, PackageOpError> {
    if !is_content_id(content_id) {
        return Err(PackageOpError::InvalidRequest(format!(
            "invalid content id: {content_id}"
        )));
    }
    let dir = package_dir(&packages_root(managed_root), content_id);
    match fs::remove_dir_all(&dir) {
        Ok(()) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(PackageOpError::Storage(format!(
            "uninstall {content_id}: {error}"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};

    use ty_plus_online::catalog::CatalogError;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!(
                "ty-plus-package-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir_all(&dir).unwrap();
            // `ManagedRoot` rejects symlinked ancestors; canonicalize so the
            // fixture root (e.g. /var → /private/var on macOS) validates.
            Self(fs::canonicalize(&dir).unwrap())
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        hex_encode(&Sha256::digest(bytes))
    }

    fn manifest_json(content_id: &str, version: &str) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "manifestVersion": 1,
            "contentId": content_id,
            "version": version,
            "type": "plugin",
            "title": "Test Package",
            "description": "Test package description.",
            "platforms": ["after-effects"],
            "license": { "id": "MIT" },
            "install": {}
        }))
        .unwrap()
    }

    fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut buffer);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            for (name, data) in entries {
                writer.start_file(*name, options).unwrap();
                std::io::Write::write_all(&mut writer, data).unwrap();
            }
            writer.finish().unwrap();
        }
        buffer.into_inner()
    }

    struct FakeBackend {
        online: bool,
        descriptor: Result<DownloadDescriptorDto, CatalogError>,
        revisions: Mutex<std::collections::HashMap<String, Result<u32, CatalogError>>>,
        archive: Vec<u8>,
        downloads: AtomicUsize,
    }

    impl FakeBackend {
        fn new(archive: Vec<u8>) -> Self {
            Self {
                online: true,
                descriptor: Ok(DownloadDescriptorDto {
                    url: "https://assets.example.com/pkg.zip".into(),
                    sha256: String::new(),
                    size_bytes: 0,
                    file_name: "pkg.zip".into(),
                    revision: 1,
                    expires_at: None,
                }),
                revisions: Mutex::new(std::collections::HashMap::new()),
                archive,
                downloads: AtomicUsize::new(0),
            }
        }
        fn with_descriptor(mut self, descriptor: DownloadDescriptorDto) -> Self {
            self.descriptor = Ok(descriptor);
            self
        }
        fn offline(mut self) -> Self {
            self.online = false;
            self
        }
        fn descriptor_error(mut self, error: CatalogError) -> Self {
            self.descriptor = Err(error);
            self
        }
        fn revision(&self, content_id: &str, result: Result<u32, CatalogError>) {
            self.revisions
                .lock()
                .unwrap()
                .insert(content_id.to_owned(), result);
        }
    }

    impl PackageBackend for FakeBackend {
        fn is_online(&mut self) -> bool {
            self.online
        }
        fn download_descriptor(
            &mut self,
            _content_id: &str,
        ) -> Result<DownloadDescriptorDto, CatalogError> {
            self.descriptor.clone()
        }
        fn entry_revision(&mut self, content_id: &str) -> Result<u32, CatalogError> {
            self.revisions
                .lock()
                .unwrap()
                .get(content_id)
                .cloned()
                .unwrap_or(Ok(1))
        }
        fn download_archive<W: Write>(
            &mut self,
            _signed: &SignedDownload,
            sink: &mut W,
            _cancel: &CancelFlag,
            on_progress: &dyn Fn(u64, u64),
        ) -> Result<DownloadReceipt, DownloadError> {
            self.downloads.fetch_add(1, AtomicOrdering::SeqCst);
            sink.write_all(&self.archive)
                .map_err(|e| DownloadError::Write(e.to_string()))?;
            on_progress(self.archive.len() as u64, self.archive.len() as u64);
            Ok(DownloadReceipt {
                bytes_written: self.archive.len() as u64,
                sha256: sha256_hex(&self.archive),
                final_url: "https://assets.example.com/pkg.zip".into(),
            })
        }
    }

    fn authority<'a>(
        lock: &'a ty_plus_storage::OperationLockGuard,
        id: &'a ty_plus_storage::InvocationId,
    ) -> MutationContext<'a> {
        MutationContext::new(lock, id)
    }

    fn noop_commit() -> Result<(), PackageOpError> {
        Ok(())
    }

    fn test_authority(
        root: &Path,
    ) -> (
        ty_plus_storage::ManagedRoot,
        ty_plus_storage::OperationLockGuard,
        ty_plus_storage::InvocationId,
    ) {
        let managed = ty_plus_storage::ManagedRoot::new(root).unwrap();
        let lock = ty_plus_storage::OperationLock::acquire(
            &managed,
            std::time::Instant::now() + std::time::Duration::from_secs(5),
        )
        .unwrap();
        let id = ty_plus_storage::InvocationId::new("test-invocation");
        (managed, lock, id)
    }

    fn descriptor_for(archive: &[u8], revision: u32) -> DownloadDescriptorDto {
        DownloadDescriptorDto {
            url: "https://assets.example.com/pkg.zip".into(),
            sha256: sha256_hex(archive),
            size_bytes: archive.len() as u64,
            file_name: "pkg.zip".into(),
            revision,
            expires_at: None,
        }
    }

    fn valid_archive(content_id: &str, version: &str) -> Vec<u8> {
        build_zip(&[
            ("ty-plus.manifest.json", &manifest_json(content_id, version)),
            ("grain.jsx", b"// grain"),
            ("lib/util.jsx", b"// util"),
        ])
    }

    #[test]
    fn install_commits_payload_and_record() {
        let temp = TempDir::new();
        let archive = valid_archive("grain-overlay", "1.2.0");
        let mut backend =
            FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 3));
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let progress_calls = std::cell::Cell::new(0usize);
        let progress = |_done: u64, _total: u64| {
            progress_calls.set(progress_calls.get() + 1);
        };

        let record = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &progress,
                before_commit: &|| Ok(()),
            },
        )
        .unwrap();

        assert_eq!(record.content_id, "grain-overlay");
        assert_eq!(record.revision, 3);
        assert_eq!(record.version, "1.2.0");
        assert_eq!(record.payload_dir, "revisions/r3");
        assert_eq!(record.files.len(), 2);
        let payload = temp.0.join("packages/grain-overlay/revisions/r3/grain.jsx");
        assert_eq!(fs::read_to_string(&payload).unwrap(), "// grain");
        let record_path = temp.0.join("packages/grain-overlay/installed.json");
        assert!(record_path.exists());
        assert!(!record_path.with_file_name("archive.json").exists());
        assert!(progress_calls.get() > 0);
        // Staging is cleaned up.
        assert!(!temp.0.join("packages/.staging").exists());
    }

    #[test]
    fn native_archive_receipt_checks_size_and_digest_and_excludes_urls() {
        let temp = TempDir::new();
        let descriptor = descriptor_for(b"abc", 2);
        let mut receipt = DownloadReceipt {
            bytes_written: 2,
            sha256: descriptor.sha256.clone(),
            final_url: "https://example.invalid/private".into(),
        };
        assert!(write_archive_receipt(&temp.0, &descriptor, &receipt).is_err());
        receipt.bytes_written = 3;
        receipt.sha256 = sha256_hex(b"bad");
        assert!(write_archive_receipt(&temp.0, &descriptor, &receipt).is_err());
        receipt.sha256 = descriptor.sha256.clone();
        write_archive_receipt(&temp.0, &descriptor, &receipt).unwrap();
        assert!(write_archive_receipt(&temp.0, &descriptor, &receipt).is_err());
        let data = fs::read(temp.0.join("archive.json")).unwrap();
        let evidence: serde_json::Value = serde_json::from_slice(&data).unwrap();
        assert_eq!(
            evidence,
            serde_json::json!({
                "revision": 2, "name": "pkg.zip", "size": 3, "sha256": descriptor.sha256,
            })
        );
    }

    #[test]
    fn approved_removal_accepts_the_installers_actual_transaction_and_archive() {
        let temp = TempDir::new();
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let archive = valid_archive("grain-overlay", "1.2.0");
        let descriptor = descriptor_for(&archive, 3);
        let receipt = DownloadReceipt {
            bytes_written: descriptor.size_bytes,
            sha256: descriptor.sha256.clone(),
            final_url: descriptor.url.clone(),
        };
        let dir = managed.as_path().join("packages/grain-overlay");
        let mut backend = FakeBackend::new(archive).with_descriptor(descriptor.clone());
        let record = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &CancelFlag::new(),
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        )
        .unwrap();
        write_archive_receipt(&dir, &descriptor, &receipt).unwrap();
        let hash = |name: &str| sha256_hex(&fs::read(dir.join(name)).unwrap());
        let approval = ty_plus_protocol::ApprovedPackageRemoval {
            content_id: record.content_id,
            revision: record.revision,
            installed_sha256: hash("installed.json"),
            transaction_sha256: hash("installed.rev.json"),
            receipt_sha256: hash("archive.json"),
        };
        assert!(crate::package_removal::remove(&auth, &approval).unwrap());
        assert!(!dir.exists());
        assert!(!crate::package_removal::remove(&auth, &approval).unwrap());
    }

    #[test]
    fn install_rejects_offline_before_any_download() {
        let temp = TempDir::new();
        let archive = valid_archive("grain-overlay", "1.2.0");
        let mut backend = FakeBackend::new(archive.clone())
            .with_descriptor(descriptor_for(&archive, 1))
            .offline();
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let result = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        );
        assert!(matches!(result, Err(PackageOpError::Offline)));
        assert_eq!(backend.downloads.load(AtomicOrdering::SeqCst), 0);
    }

    #[test]
    fn install_maps_404_to_not_found() {
        let temp = TempDir::new();
        let archive = valid_archive("grain-overlay", "1.2.0");
        let mut backend = FakeBackend::new(archive).descriptor_error(CatalogError::Http {
            status: 404,
            code: Some("content_not_found".into()),
            detail: "not found".into(),
        });
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let result = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        );
        assert!(matches!(result, Err(PackageOpError::NotFound)));
    }

    #[test]
    fn install_rejects_manifest_content_id_mismatch() {
        let temp = TempDir::new();
        let archive = valid_archive("other-package", "1.0.0");
        let mut backend =
            FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 1));
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let result = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        );
        assert!(matches!(result, Err(PackageOpError::Integrity(_))));
        assert!(!temp.0.join("packages/grain-overlay").exists());
    }

    #[test]
    fn install_rejects_unsafe_archive_and_rolls_back() {
        let temp = TempDir::new();
        // Manifest declares rootPath "payload" but an entry escapes it.
        let manifest = manifest_json("grain-overlay", "1.0.0");
        let mut manifest_value: serde_json::Value = serde_json::from_slice(&manifest).unwrap();
        manifest_value["install"] = serde_json::json!({ "rootPath": "payload" });
        let archive = build_zip(&[
            (
                "ty-plus.manifest.json",
                serde_json::to_string(&manifest_value).unwrap().as_bytes(),
            ),
            ("payload/../escape.jsx", b"evil"),
        ]);
        let mut backend =
            FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 1));
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let result = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        );
        assert!(matches!(result, Err(PackageOpError::UnsafeArchive(_))));
        assert!(!temp.0.join("packages/grain-overlay").exists());
        assert!(!temp.0.join("escape.jsx").exists());
    }

    #[test]
    fn install_rejects_non_archive_asset_as_invalid_package_not_remote() {
        let temp = TempDir::new();
        // The descriptor's sha256/size verify — the published asset is
        // simply not a ZIP (e.g. a loose catalog file routed to the
        // package pipeline). This is a content contract violation, not a
        // remote rejection: the wire code must be `invalid_package`.
        let asset = b"// loose extendScript, not a package archive".to_vec();
        let mut backend =
            FakeBackend::new(asset.clone()).with_descriptor(descriptor_for(&asset, 1));
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let result = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        );
        let Err(error) = result else {
            panic!("non-archive asset must fail install");
        };
        assert!(matches!(error, PackageOpError::InvalidPackage(_)));
        let (code, retryable, _) = package_error_wire(&error);
        assert_eq!(code, StableErrorCode::InvalidPackage);
        assert!(!retryable);
        assert_ne!(code, StableErrorCode::RemoteRejected);
        assert!(!temp.0.join("packages/grain-overlay").exists());
    }

    #[test]
    fn install_rejects_incompatible_platform() {
        let temp = TempDir::new();
        let manifest = serde_json::json!({
            "manifestVersion": 1,
            "contentId": "grain-overlay",
            "version": "1.0.0",
            "type": "plugin",
            "title": "T",
            "description": "D",
            "platforms": ["premiere-pro"],
            "license": { "id": "MIT" },
            "install": {}
        });
        let archive = build_zip(&[
            (
                "ty-plus.manifest.json",
                serde_json::to_string(&manifest).unwrap().as_bytes(),
            ),
            ("a.jsx", b"a"),
        ]);
        let mut backend =
            FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 1));
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();
        let result = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        );
        assert!(matches!(result, Err(PackageOpError::Incompatible(_))));
    }

    #[test]
    fn update_replaces_payload_and_record() {
        let temp = TempDir::new();
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();

        let archive_v1 = valid_archive("grain-overlay", "1.0.0");
        let mut backend =
            FakeBackend::new(archive_v1.clone()).with_descriptor(descriptor_for(&archive_v1, 1));
        backend.revision("grain-overlay", Ok(1));
        install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        )
        .unwrap();

        let archive_v2 = build_zip(&[
            (
                "ty-plus.manifest.json",
                &manifest_json("grain-overlay", "1.1.0"),
            ),
            ("grain.jsx", b"// grain v2"),
        ]);
        let mut backend =
            FakeBackend::new(archive_v2.clone()).with_descriptor(descriptor_for(&archive_v2, 2));
        backend.revision("grain-overlay", Ok(2));
        let record = install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-2",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        )
        .unwrap();
        assert_eq!(record.revision, 2);
        assert_eq!(record.version, "1.1.0");
        assert_eq!(
            fs::read_to_string(temp.0.join("packages/grain-overlay/revisions/r2/grain.jsx"))
                .unwrap(),
            "// grain v2"
        );
        // Superseded revision payload is cleaned up.
        assert!(!temp.0.join("packages/grain-overlay/revisions/r1").exists());

        let items = check_updates(managed.as_path(), &mut backend, None).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].state, PackageUpdateState::UpToDate);
        assert_eq!(items[0].latest_revision, Some(2));
    }

    #[test]
    fn check_updates_reports_update_available_offline_revoked() {
        let temp = TempDir::new();
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();

        let archive = valid_archive("grain-overlay", "1.0.0");
        let mut backend =
            FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 1));
        install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        )
        .unwrap();

        // Update available.
        let mut backend = FakeBackend::new(Vec::new()).offline();
        backend.online = true;
        backend.revision("grain-overlay", Ok(5));
        let items = check_updates(managed.as_path(), &mut backend, None).unwrap();
        assert_eq!(items[0].state, PackageUpdateState::UpdateAvailable);
        assert_eq!(items[0].latest_revision, Some(5));

        // Revoked (404).
        backend.revision(
            "grain-overlay",
            Err(CatalogError::Http {
                status: 404,
                code: Some("content_not_found".into()),
                detail: "gone".into(),
            }),
        );
        let items = check_updates(managed.as_path(), &mut backend, None).unwrap();
        assert_eq!(items[0].state, PackageUpdateState::Revoked);

        // Offline.
        backend.online = false;
        let items = check_updates(managed.as_path(), &mut backend, None).unwrap();
        assert_eq!(items[0].state, PackageUpdateState::Offline);
    }

    #[test]
    fn uninstall_removes_package_and_is_idempotent() {
        let temp = TempDir::new();
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();

        let archive = valid_archive("grain-overlay", "1.0.0");
        let mut backend =
            FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 1));
        install_package(
            managed.as_path(),
            &mut backend,
            "grain-overlay",
            None,
            "req-1",
            &auth,
            &InstallHooks {
                cancel: &cancel,
                on_progress: &|_, _| {},
                before_commit: &noop_commit,
            },
        )
        .unwrap();
        assert!(temp.0.join("packages/grain-overlay").exists());

        assert!(uninstall_package(managed.as_path(), "grain-overlay").unwrap());
        assert!(!temp.0.join("packages/grain-overlay").exists());
        assert!(list_installed(managed.as_path()).unwrap().is_empty());
        // Second uninstall reports false, not an error.
        assert!(!uninstall_package(managed.as_path(), "grain-overlay").unwrap());
        // Malformed ids never touch the filesystem.
        assert!(matches!(
            uninstall_package(managed.as_path(), "../escape"),
            Err(PackageOpError::InvalidRequest(_))
        ));
    }

    #[test]
    fn list_installed_returns_records_sorted() {
        let temp = TempDir::new();
        let (managed, lock, id) = test_authority(&temp.0);
        let auth = authority(&lock, &id);
        let cancel = CancelFlag::new();

        for (content_id, version) in [("beta-pkg", "1.0.0"), ("alpha-pkg", "2.0.0")] {
            let archive = valid_archive(content_id, version);
            let mut backend =
                FakeBackend::new(archive.clone()).with_descriptor(descriptor_for(&archive, 1));
            install_package(
                managed.as_path(),
                &mut backend,
                content_id,
                None,
                "req",
                &auth,
                &InstallHooks {
                    cancel: &cancel,
                    on_progress: &|_, _| {},
                    before_commit: &noop_commit,
                },
            )
            .unwrap();
        }
        let records = list_installed(managed.as_path()).unwrap();
        assert_eq!(records.len(), 2);
        assert_eq!(records[0].content_id, "alpha-pkg");
        assert_eq!(records[1].content_id, "beta-pkg");
    }

    #[test]
    fn error_wire_mapping_covers_states() {
        assert_eq!(
            package_error_wire(&PackageOpError::Offline).0,
            StableErrorCode::NetworkUnavailable
        );
        assert_eq!(
            package_error_wire(&PackageOpError::NotFound).0,
            StableErrorCode::NotFound
        );
        assert_eq!(
            package_error_wire(&PackageOpError::Incompatible("x".into())).0,
            StableErrorCode::IncompatibleProtocol
        );
        assert_eq!(
            package_error_wire(&PackageOpError::Integrity("x".into())).0,
            StableErrorCode::IntegrityMismatch
        );
        assert_eq!(
            package_error_wire(&PackageOpError::UnsafeArchive("x".into())).0,
            StableErrorCode::PathOutsideAllowedScope
        );
        assert_eq!(
            package_error_wire(&PackageOpError::InvalidPackage("x".into())).0,
            StableErrorCode::InvalidPackage
        );
        assert!(!package_error_wire(&PackageOpError::InvalidPackage("x".into())).1);
        assert!(package_error_wire(&PackageOpError::Offline).1);
    }
}
