//! Catalog package (`ty-plus.manifest.json`) model, ZIP inspection, and
//! installed-package bookkeeping.
//!
//! Contract sources (SSOT):
//! - `docs/adr/ADR-0009-creator-publishing-and-auth.md` (package declaration,
//!   size/entry limits, install `rootPath` rules)
//! - `docs/architecture/catalog/schema/ty-plus-manifest.schema.json`
//! - `docs/architecture/catalog/schema/download-descriptor.schema.json`
//!
//! The module is transport- and filesystem-free: callers supply archive
//! bytes and receive a validated [`PackageInspection`] plus the payload
//! entry list. Extraction, staging, and rollback live in the operation
//! worker.

use std::cmp::Ordering;
use std::collections::HashSet;
use std::io::{Read, Seek};

use serde::{Deserialize, Serialize};

/// File name of the package declaration inside the uploaded ZIP.
pub const PACKAGE_MANIFEST_FILE_NAME: &str = "ty-plus.manifest.json";

/// Maximum number of ZIP entries accepted in one package (ADR-0009).
pub const MAX_PACKAGE_ENTRIES: usize = 1_000;

/// Maximum total uncompressed payload size (ADR-0009: 200 MiB).
pub const MAX_PACKAGE_UNCOMPRESSED_BYTES: u64 = 200 * 1024 * 1024;

/// Maximum total compressed archive size (ADR-0009: 50 MiB).
pub const MAX_PACKAGE_COMPRESSED_BYTES: u64 = 50 * 1024 * 1024;

/// Maximum size of the embedded `ty-plus.manifest.json` document.
pub const MAX_PACKAGE_MANIFEST_BYTES: u64 = 1024 * 1024;

/// Host platform string this client installs packages for. Catalog
/// `platforms` entries name hosts (e.g. `after-effects`); a package that
/// does not list the running host is incompatible and must not install.
pub const SUPPORTED_HOST_PLATFORM: &str = "after-effects";

/// `ty-plus.manifest.json` package declaration (ADR-0009 contract 1).
///
/// `author` is intentionally absent: the publishing service derives it
/// from the authenticated `CreatorPrincipal`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TyPlusManifest {
    /// Manifest format version; only `1` is defined.
    pub manifest_version: u32,
    /// Stable slug identifying the published content.
    pub content_id: String,
    /// SemVer 2.0 version of this package revision.
    pub version: String,
    /// Content kind (`preset` / `script` / `plugin` / `footage`).
    #[serde(rename = "type")]
    pub kind: String,
    /// Display title.
    pub title: String,
    /// Description.
    pub description: String,
    /// Optional category.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// Optional tags.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    /// Host platforms this package supports.
    pub platforms: Vec<String>,
    /// Optional app version compatibility bounds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compatibility: Option<PackageCompatibility>,
    /// License declaration.
    pub license: PackageLicense,
    /// Install placement rules inside the ZIP.
    pub install: PackageInstall,
}

/// App version compatibility bounds from the manifest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageCompatibility {
    /// Minimum supported app version (SemVer).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_app_version: Option<String>,
    /// Maximum supported app version (SemVer).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_app_version: Option<String>,
}

/// License declaration from the manifest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageLicense {
    /// SPDX identifier or individual license id.
    pub id: String,
    /// Optional display name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Optional license text URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// Install placement rules from the manifest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackageInstall {
    /// Directory inside the ZIP whose contents form the install payload.
    /// Omitted means the ZIP root. Relative safe segments only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root_path: Option<String>,
}

/// Errors produced while inspecting or validating a catalog package.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PackageError {
    /// The archive could not be opened or read as a ZIP.
    Archive(String),
    /// The archive violates a safety rule (traversal, symlink, encrypted
    /// entry, entry/size limit, duplicate payload path).
    UnsafeArchive(String),
    /// `ty-plus.manifest.json` is missing, unreadable, or invalid.
    InvalidManifest(String),
    /// The manifest is valid but does not match the requested content.
    ManifestMismatch(String),
    /// The package does not support the running host platform or app
    /// version range.
    Incompatible(String),
    /// The ZIP contains no installable payload files.
    EmptyPayload,
}

impl std::fmt::Display for PackageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Archive(detail) => write!(f, "package archive error: {detail}"),
            Self::UnsafeArchive(detail) => {
                write!(f, "package archive rejected: {detail}")
            }
            Self::InvalidManifest(detail) => {
                write!(f, "package manifest invalid: {detail}")
            }
            Self::ManifestMismatch(detail) => {
                write!(f, "package manifest mismatch: {detail}")
            }
            Self::Incompatible(detail) => write!(f, "package incompatible: {detail}"),
            Self::EmptyPayload => write!(f, "package has no installable payload"),
        }
    }
}

impl std::error::Error for PackageError {}

/// One payload file inside the package (path relative to `install.rootPath`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackagePayloadEntry {
    /// Safe relative path using `/` separators.
    pub path: String,
    /// Uncompressed size in bytes.
    pub size: u64,
}

/// Result of inspecting a downloaded package archive.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageInspection {
    /// Validated package declaration.
    pub manifest: TyPlusManifest,
    /// Payload files relative to the install root (manifest excluded).
    pub payload: Vec<PackagePayloadEntry>,
    /// Total uncompressed bytes across payload files.
    pub payload_bytes: u64,
}

impl TyPlusManifest {
    /// Validates the declaration against `ty-plus-manifest.schema.json`.
    ///
    /// Serde already enforces shape (`deny_unknown_fields`, required
    /// fields); this applies the pattern/length/enum constraints the schema
    /// expresses but serde cannot.
    ///
    /// # Errors
    ///
    /// Returns `PackageError::InvalidManifest` on the first violated rule.
    pub fn validate(&self) -> Result<(), PackageError> {
        if self.manifest_version != 1 {
            return Err(invalid_manifest("manifestVersion must be 1"));
        }
        if !is_content_id_shape(&self.content_id) {
            return Err(invalid_manifest("contentId is not a valid slug"));
        }
        if parse_semver(&self.version).is_none() {
            return Err(invalid_manifest("version is not valid SemVer 2.0"));
        }
        if !matches!(
            self.kind.as_str(),
            "preset" | "script" | "plugin" | "footage"
        ) {
            return Err(invalid_manifest(
                "type must be preset|script|plugin|footage",
            ));
        }
        let title_len = self.title.chars().count();
        if title_len == 0 || title_len > 200 {
            return Err(invalid_manifest("title length out of range"));
        }
        let description_len = self.description.chars().count();
        if description_len == 0 || description_len > 2000 {
            return Err(invalid_manifest("description length out of range"));
        }
        if let Some(category) = &self.category {
            if category.chars().count() > 100 {
                return Err(invalid_manifest("category too long"));
            }
        }
        if let Some(tags) = &self.tags {
            if tags.len() > 20 {
                return Err(invalid_manifest("too many tags"));
            }
            let mut seen = HashSet::with_capacity(tags.len());
            for tag in tags {
                if tag.is_empty() || tag.chars().count() > 50 || !seen.insert(tag) {
                    return Err(invalid_manifest("tags invalid or duplicated"));
                }
            }
        }
        if self.platforms.is_empty() {
            return Err(invalid_manifest("platforms must not be empty"));
        }
        let mut seen_platforms = HashSet::with_capacity(self.platforms.len());
        for platform in &self.platforms {
            if platform.trim().is_empty() || !seen_platforms.insert(platform) {
                return Err(invalid_manifest("platforms invalid or duplicated"));
            }
        }
        // Compatibility bounds are advisory strings in the schema; an
        // unparseable bound fails closed in `app_version_compatible`, so no
        // extra validation is applied here.
        let _ = &self.compatibility;
        let license_id_len = self.license.id.chars().count();
        if license_id_len == 0 || license_id_len > 100 {
            return Err(invalid_manifest("license.id length out of range"));
        }
        if let Some(name) = &self.license.name {
            if name.chars().count() > 200 {
                return Err(invalid_manifest("license.name too long"));
            }
        }
        if let Some(root_path) = self.install.root_path.as_deref() {
            if !is_install_root_path_shape(root_path) {
                return Err(invalid_manifest(
                    "install.rootPath is not a safe relative path",
                ));
            }
        }
        Ok(())
    }

    /// Returns true when the manifest supports the running host platform.
    #[must_use]
    pub fn supports_host_platform(&self) -> bool {
        self.platforms
            .iter()
            .any(|platform| platform == SUPPORTED_HOST_PLATFORM)
    }

    /// Evaluates `compatibility` bounds against an app version.
    ///
    /// Returns `None` when no bound applies or the bound is absent.
    /// An unparseable bound or app version fails closed (`Some(false)`)
    /// because a package whose constraints cannot be evaluated must not
    /// install silently.
    #[must_use]
    pub fn app_version_compatible(&self, app_version: &str) -> bool {
        let Some(compatibility) = &self.compatibility else {
            return true;
        };
        let Some(app) = parse_semver(app_version) else {
            return false;
        };
        if let Some(min) = &compatibility.min_app_version {
            match parse_semver(min) {
                Some(min) if app >= min => {}
                _ => return false,
            }
        }
        if let Some(max) = &compatibility.max_app_version {
            match parse_semver(max) {
                Some(max) if app <= max => {}
                _ => return false,
            }
        }
        true
    }
}

fn invalid_manifest(detail: &str) -> PackageError {
    PackageError::InvalidManifest(detail.to_owned())
}

/// Returns true when `value` matches the catalog `contentId` slug shape.
/// Used to validate caller-supplied ids before they touch the filesystem.
#[must_use]
pub fn is_content_id(value: &str) -> bool {
    is_content_id_shape(value)
}

/// Returns true for the `contentId` slug shape
/// (`[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?`).
fn is_content_id_shape(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > 64 {
        return false;
    }
    let alnum = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    if !alnum(bytes[0]) || !alnum(bytes[bytes.len() - 1]) {
        return false;
    }
    if bytes.len() >= 2 {
        return bytes[1..bytes.len() - 1]
            .iter()
            .all(|b| alnum(*b) || *b == b'-');
    }
    true
}

/// `install.rootPath` pattern from ADR-0009:
/// `^([A-Za-z0-9][A-Za-z0-9._-]*/)*[A-Za-z0-9][A-Za-z0-9._-]*$`.
fn is_install_root_path_shape(value: &str) -> bool {
    if value.is_empty() || value.starts_with('/') || value.ends_with('/') {
        return false;
    }
    value.split('/').all(|segment| {
        let bytes = segment.as_bytes();
        !bytes.is_empty()
            && bytes[0].is_ascii_alphanumeric()
            && bytes
                .iter()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    })
}

/// Inspects a package archive held in memory.
///
/// Validates every entry before trusting the archive: entry count, total
/// compressed/uncompressed sizes, encrypted entries, symlinks, and unsafe
/// paths are all rejected (ADR-0009 fail-closed rules). The manifest must
/// sit at the ZIP root as `ty-plus.manifest.json`.
///
/// # Errors
///
/// Returns [`PackageError`] on any safety or contract violation.
pub fn inspect_package<R>(reader: R) -> Result<PackageInspection, PackageError>
where
    R: Read + Seek,
{
    let mut archive =
        zip::ZipArchive::new(reader).map_err(|e| PackageError::Archive(e.to_string()))?;
    if archive.len() > MAX_PACKAGE_ENTRIES {
        return Err(PackageError::UnsafeArchive(format!(
            "archive has {} entries (limit {MAX_PACKAGE_ENTRIES})",
            archive.len()
        )));
    }

    let mut compressed_total = 0_u64;
    let mut uncompressed_total = 0_u64;
    let mut manifest_bytes: Option<Vec<u8>> = None;
    let mut files: Vec<(String, u64)> = Vec::new();
    let mut seen_paths: HashSet<String> = HashSet::new();

    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|e| PackageError::Archive(e.to_string()))?;
        let name = entry.name().to_owned();
        if name.contains('\\') || name.contains('\0') || name.contains(':') {
            return Err(PackageError::UnsafeArchive(format!(
                "archive entry {index} has an unsafe name"
            )));
        }
        let Some(relative) = entry.enclosed_name() else {
            return Err(PackageError::UnsafeArchive(format!(
                "archive entry {index} escapes the archive root"
            )));
        };
        if entry.encrypted() {
            return Err(PackageError::UnsafeArchive(format!(
                "archive entry {index} is encrypted"
            )));
        }
        if entry.is_symlink() {
            return Err(PackageError::UnsafeArchive(format!(
                "archive entry {index} is a symbolic link"
            )));
        }
        if !entry.is_dir() && !entry.is_file() {
            return Err(PackageError::UnsafeArchive(format!(
                "archive entry {index} is not a plain file or directory"
            )));
        }

        compressed_total = compressed_total
            .checked_add(entry.compressed_size())
            .ok_or_else(|| PackageError::UnsafeArchive("compressed size overflow".into()))?;
        if compressed_total > MAX_PACKAGE_COMPRESSED_BYTES {
            return Err(PackageError::UnsafeArchive(
                "archive exceeds compressed size limit".into(),
            ));
        }
        uncompressed_total = uncompressed_total
            .checked_add(entry.size())
            .ok_or_else(|| PackageError::UnsafeArchive("uncompressed size overflow".into()))?;
        if uncompressed_total > MAX_PACKAGE_UNCOMPRESSED_BYTES {
            return Err(PackageError::UnsafeArchive(
                "archive exceeds uncompressed size limit".into(),
            ));
        }

        let path = relative
            .components()
            .map(|component| component.as_os_str().to_string_lossy().into_owned())
            .collect::<Vec<_>>()
            .join("/");
        if path.is_empty() {
            continue;
        }
        if !seen_paths.insert(path.clone()) {
            return Err(PackageError::UnsafeArchive(format!(
                "archive contains duplicate path {path}"
            )));
        }

        if entry.is_dir() {
            continue;
        }

        if path == PACKAGE_MANIFEST_FILE_NAME {
            if entry.size() > MAX_PACKAGE_MANIFEST_BYTES {
                return Err(PackageError::InvalidManifest(
                    "manifest exceeds size limit".into(),
                ));
            }
            let mut bytes = Vec::with_capacity(entry.size() as usize);
            entry
                .read_to_end(&mut bytes)
                .map_err(|e| PackageError::Archive(format!("manifest read failed: {e}")))?;
            manifest_bytes = Some(bytes);
            continue;
        }

        files.push((path, entry.size()));
    }

    let manifest_bytes = manifest_bytes.ok_or_else(|| {
        PackageError::InvalidManifest(format!("{PACKAGE_MANIFEST_FILE_NAME} is missing"))
    })?;
    let manifest: TyPlusManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| PackageError::InvalidManifest(format!("JSON parse error: {e}")))?;
    manifest.validate()?;

    let root_path = manifest.install.root_path.as_deref().unwrap_or("");
    let prefix = if root_path.is_empty() {
        String::new()
    } else {
        format!("{root_path}/")
    };

    let mut payload: Vec<PackagePayloadEntry> = Vec::new();
    let mut payload_bytes = 0_u64;
    for (path, size) in files {
        let Some(relative) = path.strip_prefix(&prefix) else {
            continue;
        };
        if relative.is_empty() {
            continue;
        }
        if !is_safe_payload_path(relative) {
            return Err(PackageError::UnsafeArchive(format!(
                "payload path is unsafe: {relative}"
            )));
        }
        payload_bytes = payload_bytes
            .checked_add(size)
            .ok_or_else(|| PackageError::UnsafeArchive("payload size overflow".into()))?;
        payload.push(PackagePayloadEntry {
            path: relative.to_owned(),
            size,
        });
    }
    if payload.is_empty() {
        return Err(PackageError::EmptyPayload);
    }

    Ok(PackageInspection {
        manifest,
        payload,
        payload_bytes,
    })
}

/// A payload-relative path is safe when every `/`-separated segment is a
/// normal name: non-empty, not `.`/`..`, and free of control characters and
/// the Windows-illegal `\\` / `:` separators. Non-ASCII names are allowed —
/// packages may legitimately ship localized asset names.
fn is_safe_payload_path(path: &str) -> bool {
    !path.is_empty()
        && path.split('/').all(|segment| {
            !segment.is_empty()
                && segment != "."
                && segment != ".."
                && segment
                    .bytes()
                    .all(|b| !b.is_ascii_control() && b != b'\\' && b != b':')
        })
}

/// Locally recorded state of one installed catalog package.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InstalledPackageRecord {
    /// Catalog content id this install tracks.
    pub content_id: String,
    /// Catalog revision that was installed.
    pub revision: u32,
    /// Package version declared by the manifest.
    pub version: String,
    /// Package kind (`preset` / `script` / `plugin` / `footage`).
    #[serde(rename = "type")]
    pub kind: String,
    /// Display title at install time.
    pub title: String,
    /// Optional description at install time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// License id declared by the manifest.
    pub license_id: String,
    /// Host platforms declared by the manifest.
    pub platforms: Vec<String>,
    /// App compatibility bounds declared by the manifest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compatibility: Option<PackageCompatibility>,
    /// Payload files with per-file integrity digests.
    pub files: Vec<InstalledPackageFile>,
    /// Payload directory relative to the package root (e.g.
    /// `revisions/r3`). Recorded so uninstall/update never guess layout.
    pub payload_dir: String,
    /// ISO 8601 timestamp of the install.
    pub installed_at: String,
}

/// One installed payload file with its verified digest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPackageFile {
    /// Path relative to the package payload root.
    pub path: String,
    /// Size in bytes.
    pub size: u64,
    /// SHA-256 hex digest verified during install.
    pub sha256: String,
}

/// Update-check outcome for one installed package.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageUpdateState {
    /// Installed revision matches the published revision.
    UpToDate,
    /// A newer published revision exists.
    UpdateAvailable,
    /// The package no longer supports this host (platform or app bounds).
    Incompatible,
    /// The content id no longer resolves (404 — revoked or removed).
    Revoked,
    /// Connectivity is offline; no remote check was possible.
    Offline,
    /// The remote check failed for a non-404 reason.
    Error,
}

/// Decides the update state for one installed package.
///
/// `latest_revision` is the published revision when reachable (`None`
/// means the catalog answered 404). `compatible` reflects platform and
/// app-version bounds evaluated against the *installed* record. `online`
/// reports the connectivity state observed before the check.
#[must_use]
pub fn decide_package_update(
    installed_revision: u32,
    compatible: bool,
    latest_revision: Option<u32>,
    online: bool,
) -> PackageUpdateState {
    if !online {
        return PackageUpdateState::Offline;
    }
    let Some(latest) = latest_revision else {
        return PackageUpdateState::Revoked;
    };
    if !compatible {
        return PackageUpdateState::Incompatible;
    }
    if latest > installed_revision {
        PackageUpdateState::UpdateAvailable
    } else {
        PackageUpdateState::UpToDate
    }
}

/// Returns true when an installed record still supports the host platform.
#[must_use]
pub fn record_supports_host(record: &InstalledPackageRecord) -> bool {
    record
        .platforms
        .iter()
        .any(|platform| platform == SUPPORTED_HOST_PLATFORM)
}

/// Returns true when an installed record's app bounds admit `app_version`.
/// An unparseable bound or app version fails closed.
#[must_use]
pub fn record_app_version_compatible(record: &InstalledPackageRecord, app_version: &str) -> bool {
    let Some(compatibility) = &record.compatibility else {
        return true;
    };
    let manifest_like = TyPlusManifest {
        manifest_version: 1,
        content_id: record.content_id.clone(),
        version: record.version.clone(),
        kind: record.kind.clone(),
        title: record.title.clone(),
        description: record.description.clone().unwrap_or_default(),
        category: None,
        tags: None,
        platforms: record.platforms.clone(),
        compatibility: Some(compatibility.clone()),
        license: PackageLicense {
            id: record.license_id.clone(),
            name: None,
            url: None,
        },
        install: PackageInstall { root_path: None },
    };
    manifest_like.app_version_compatible(app_version)
}

/* ------------------------------------------------------------------ */
/* SemVer 2.0 parsing and precedence (semver.org rules)                */
/* ------------------------------------------------------------------ */

/// A parsed SemVer 2.0 version. Build metadata is parsed for validity but
/// ignored for precedence, per the specification.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemVer {
    /// Major version.
    pub major: u64,
    /// Minor version.
    pub minor: u64,
    /// Patch version.
    pub patch: u64,
    /// Pre-release identifiers in order (empty for a release).
    pub prerelease: Vec<PrereleaseId>,
}

/// One pre-release identifier: numeric or alphanumeric.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PrereleaseId {
    /// Numeric identifier (no leading zeros allowed by the spec).
    Numeric(u64),
    /// Alphanumeric identifier.
    Alphanumeric(String),
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| compare_prerelease(&self.prerelease, &other.prerelease))
    }
}

fn compare_prerelease(left: &[PrereleaseId], right: &[PrereleaseId]) -> Ordering {
    match (left.is_empty(), right.is_empty()) {
        (true, true) => Ordering::Equal,
        // A release has higher precedence than any of its pre-releases.
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            for (l, r) in left.iter().zip(right.iter()) {
                let ordering = match (l, r) {
                    (PrereleaseId::Numeric(a), PrereleaseId::Numeric(b)) => a.cmp(b),
                    (PrereleaseId::Numeric(_), PrereleaseId::Alphanumeric(_)) => Ordering::Less,
                    (PrereleaseId::Alphanumeric(_), PrereleaseId::Numeric(_)) => Ordering::Greater,
                    (PrereleaseId::Alphanumeric(a), PrereleaseId::Alphanumeric(b)) => a.cmp(b),
                };
                if ordering != Ordering::Equal {
                    return ordering;
                }
            }
            left.len().cmp(&right.len())
        }
    }
}

/// Parses a strict SemVer 2.0 version string.
///
/// Returns `None` for anything outside the spec grammar (leading zeros in
/// numeric core or numeric pre-release identifiers are rejected).
#[must_use]
pub fn parse_semver(input: &str) -> Option<SemVer> {
    let (without_build, _build) = match input.split_once('+') {
        Some((core, build)) => {
            if build.is_empty() || !build.split('.').all(is_build_identifier) {
                return None;
            }
            (core, build)
        }
        None => (input, ""),
    };
    let (core, prerelease) = match without_build.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (without_build, None),
    };
    let mut core_parts = core.split('.');
    let major = parse_core_number(core_parts.next()?)?;
    let minor = parse_core_number(core_parts.next()?)?;
    let patch = parse_core_number(core_parts.next()?)?;
    if core_parts.next().is_some() {
        return None;
    }
    let prerelease = match prerelease {
        Some(pre) => {
            if pre.is_empty() {
                return None;
            }
            let mut ids = Vec::new();
            for identifier in pre.split('.') {
                if identifier.is_empty() || identifier.len() > 64 {
                    return None;
                }
                if !identifier
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                {
                    return None;
                }
                if identifier.bytes().all(|b| b.is_ascii_digit()) {
                    if identifier.len() > 1 && identifier.starts_with('0') {
                        return None;
                    }
                    ids.push(PrereleaseId::Numeric(identifier.parse().ok()?));
                } else {
                    ids.push(PrereleaseId::Alphanumeric(identifier.to_owned()));
                }
            }
            ids
        }
        None => Vec::new(),
    };
    Some(SemVer {
        major,
        minor,
        patch,
        prerelease,
    })
}

fn parse_core_number(part: &str) -> Option<u64> {
    if part.is_empty()
        || (part.len() > 1 && part.starts_with('0'))
        || !part.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    part.parse().ok()
}

fn is_build_identifier(identifier: &str) -> bool {
    !identifier.is_empty()
        && identifier.len() <= 64
        && identifier
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn manifest_json() -> serde_json::Value {
        serde_json::json!({
            "manifestVersion": 1,
            "contentId": "grain-overlay",
            "version": "1.2.0",
            "type": "plugin",
            "title": "Grain Overlay",
            "description": "Subtle film-grain overlay generator.",
            "platforms": ["after-effects"],
            "license": { "id": "MIT" },
            "install": { "rootPath": "payload" }
        })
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

    #[test]
    fn valid_manifest_fixture_parses() {
        let manifest: TyPlusManifest = serde_json::from_str(include_str!(
            "../../../../docs/architecture/catalog/fixtures/package/manifest.valid.json"
        ))
        .expect("fixture must deserialize");
        manifest.validate().expect("fixture must validate");
        assert_eq!(manifest.content_id, "grain-overlay");
        assert_eq!(manifest.install.root_path.as_deref(), Some("payload"));
    }

    #[test]
    fn invalid_install_root_path_fixture_rejected() {
        let manifest: TyPlusManifest = serde_json::from_str(include_str!(
            "../../../../docs/architecture/catalog/fixtures/package/manifest.invalid-install-path.json"
        ))
        .expect("fixture must deserialize");
        assert!(matches!(
            manifest.validate(),
            Err(PackageError::InvalidManifest(_))
        ));
    }

    #[test]
    fn invalid_version_fixture_rejected() {
        let manifest: TyPlusManifest = serde_json::from_str(include_str!(
            "../../../../docs/architecture/catalog/fixtures/package/manifest.invalid-version.json"
        ))
        .expect("fixture must deserialize");
        assert!(matches!(
            manifest.validate(),
            Err(PackageError::InvalidManifest(_))
        ));
    }

    #[test]
    fn inspect_package_extracts_manifest_and_payload() {
        let manifest = serde_json::to_vec(&manifest_json()).unwrap();
        let archive = build_zip(&[
            (PACKAGE_MANIFEST_FILE_NAME, &manifest),
            ("payload/grain.jsx", b"// grain"),
            ("payload/lib/util.jsx", b"// util"),
            ("README.txt", b"ignored"),
        ]);
        let inspection = inspect_package(Cursor::new(archive)).unwrap();
        assert_eq!(inspection.manifest.content_id, "grain-overlay");
        let paths: Vec<&str> = inspection
            .payload
            .iter()
            .map(|entry| entry.path.as_str())
            .collect();
        assert_eq!(paths, ["grain.jsx", "lib/util.jsx"]);
        assert_eq!(inspection.payload_bytes, 15);
    }

    #[test]
    fn inspect_package_without_root_path_uses_zip_root() {
        let mut manifest = manifest_json();
        manifest["install"] = serde_json::json!({});
        let archive = build_zip(&[
            (
                PACKAGE_MANIFEST_FILE_NAME,
                serde_json::to_string(&manifest).unwrap().as_bytes(),
            ),
            ("preset.ffx", b"preset"),
        ]);
        let inspection = inspect_package(Cursor::new(archive)).unwrap();
        assert_eq!(inspection.payload.len(), 1);
        assert_eq!(inspection.payload[0].path, "preset.ffx");
    }

    #[test]
    fn inspect_package_rejects_traversal_entry() {
        let manifest = serde_json::to_vec(&manifest_json()).unwrap();
        let archive = build_zip(&[
            (PACKAGE_MANIFEST_FILE_NAME, &manifest),
            ("payload/../escape.jsx", b"evil"),
        ]);
        let result = inspect_package(Cursor::new(archive));
        assert!(matches!(result, Err(PackageError::UnsafeArchive(_))));
    }

    #[test]
    fn inspect_package_rejects_absolute_entry() {
        let manifest = serde_json::to_vec(&manifest_json()).unwrap();
        let archive = build_zip(&[
            (PACKAGE_MANIFEST_FILE_NAME, &manifest),
            ("/abs/path.jsx", b"evil"),
        ]);
        let result = inspect_package(Cursor::new(archive));
        assert!(matches!(result, Err(PackageError::UnsafeArchive(_))));
    }

    #[test]
    fn inspect_package_rejects_backslash_entry() {
        let manifest = serde_json::to_vec(&manifest_json()).unwrap();
        let archive = build_zip(&[
            (PACKAGE_MANIFEST_FILE_NAME, &manifest),
            ("payload\\evil.jsx", b"evil"),
        ]);
        let result = inspect_package(Cursor::new(archive));
        assert!(matches!(result, Err(PackageError::UnsafeArchive(_))));
    }

    #[test]
    fn inspect_package_rejects_missing_manifest() {
        let archive = build_zip(&[("payload/a.jsx", b"a")]);
        let result = inspect_package(Cursor::new(archive));
        assert!(matches!(result, Err(PackageError::InvalidManifest(_))));
    }

    #[test]
    fn inspect_package_rejects_empty_payload() {
        let manifest = serde_json::to_vec(&manifest_json()).unwrap();
        let archive = build_zip(&[(PACKAGE_MANIFEST_FILE_NAME, &manifest)]);
        let result = inspect_package(Cursor::new(archive));
        assert_eq!(result, Err(PackageError::EmptyPayload));
    }

    #[test]
    fn inspect_package_rejects_duplicate_paths() {
        // `payload/./a.jsx` and `payload/a.jsx` are distinct raw names (the
        // ZIP writer accepts both) but normalize to the same enclosed path.
        let manifest = serde_json::to_vec(&manifest_json()).unwrap();
        let archive = build_zip(&[
            (PACKAGE_MANIFEST_FILE_NAME, &manifest),
            ("payload/a.jsx", b"1"),
            ("payload/./a.jsx", b"2"),
        ]);
        let result = inspect_package(Cursor::new(archive));
        assert!(matches!(result, Err(PackageError::UnsafeArchive(_))));
    }

    #[test]
    fn semver_parses_and_orders() {
        let v = |s: &str| parse_semver(s).unwrap();
        assert!(v("1.2.0") > v("1.2.0-rc.1"));
        assert!(v("1.2.0-rc.1") < v("1.2.0"));
        assert!(v("1.10.0") > v("1.9.9"));
        assert!(v("1.0.0-alpha") < v("1.0.0-alpha.1"));
        assert!(v("1.0.0-alpha.1") < v("1.0.0-alpha.beta"));
        assert!(v("1.0.0-beta.2") < v("1.0.0-beta.11"));
        assert!(v("1.0.0-rc.1") < v("1.0.0"));
        assert!(parse_semver("01.2.0").is_none());
        assert!(parse_semver("1.2").is_none());
        assert!(parse_semver("1.2.3-01").is_none());
        assert!(parse_semver("1.2.3+").is_none());
        assert!(parse_semver("1.2.3+build.01").is_some());
        assert!(v("1.2.3+build") == v("1.2.3+other"));
    }

    #[test]
    fn app_version_compatibility_fails_closed() {
        let mut manifest = manifest_json();
        manifest["compatibility"] = serde_json::json!({
            "minAppVersion": "22.0.0",
            "maxAppVersion": "23.9.9"
        });
        let manifest: TyPlusManifest = serde_json::from_value(manifest).unwrap();
        manifest.validate().unwrap();
        assert!(manifest.app_version_compatible("22.5.1"));
        assert!(!manifest.app_version_compatible("21.9.9"));
        assert!(!manifest.app_version_compatible("24.0.0"));
        assert!(!manifest.app_version_compatible("not-a-version"));
    }

    #[test]
    fn update_decision_states() {
        assert_eq!(
            decide_package_update(1, true, Some(1), true),
            PackageUpdateState::UpToDate
        );
        assert_eq!(
            decide_package_update(1, true, Some(2), true),
            PackageUpdateState::UpdateAvailable
        );
        assert_eq!(
            decide_package_update(2, true, Some(1), true),
            PackageUpdateState::UpToDate
        );
        assert_eq!(
            decide_package_update(1, true, None, true),
            PackageUpdateState::Revoked
        );
        assert_eq!(
            decide_package_update(1, false, Some(2), true),
            PackageUpdateState::Incompatible
        );
        assert_eq!(
            decide_package_update(1, true, Some(2), false),
            PackageUpdateState::Offline
        );
    }

    #[test]
    fn record_roundtrip_and_host_check() {
        let record = InstalledPackageRecord {
            content_id: "grain-overlay".into(),
            revision: 3,
            version: "1.2.0".into(),
            kind: "plugin".into(),
            title: "Grain Overlay".into(),
            description: None,
            license_id: "MIT".into(),
            platforms: vec!["after-effects".into()],
            compatibility: None,
            files: vec![InstalledPackageFile {
                path: "grain.jsx".into(),
                size: 7,
                sha256: "a".repeat(64),
            }],
            payload_dir: "revisions/r3".into(),
            installed_at: "2026-12-19T00:00:00Z".into(),
        };
        let json = serde_json::to_string(&record).unwrap();
        let parsed: InstalledPackageRecord = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, record);
        assert!(record_supports_host(&record));
        assert!(record_app_version_compatible(&record, "25.0"));
    }
}
