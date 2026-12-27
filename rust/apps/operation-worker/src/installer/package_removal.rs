//! An approved removal belongs to one install, including the transaction
//! sidecar. Only CEP's original request uses the unguarded-by-content adapter.
use crate::{PackageOpError, package_install::PACKAGES_ROOT};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs, io,
    path::{Path, PathBuf},
};
use ty_plus_online::package::{InstalledPackageRecord, is_content_id};
use ty_plus_protocol::ApprovedPackageRemoval;
use ty_plus_storage::{MutationContext, Revision};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Transaction {
    revision: Revision,
    timestamp: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Receipt {
    revision: u32,
    name: String,
    size: u64,
    sha256: String,
}

fn changed() -> PackageOpError {
    PackageOpError::Integrity("package changed; reload installed packages and review".into())
}

fn metadata(path: &Path) -> Result<Option<fs::Metadata>, PackageOpError> {
    let info = match path.symlink_metadata() {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result.map_err(|_| changed())?,
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if info.file_attributes() & 0x400 != 0 {
            return Err(changed());
        }
    }
    if !info.is_file() && !info.is_dir() {
        return Err(changed());
    }
    Ok(Some(info))
}

fn document(path: &Path, hash: &str) -> Result<Vec<u8>, PackageOpError> {
    if !metadata(path)?.is_some_and(|info| info.is_file() && info.len() <= 1_048_576) {
        return Err(changed());
    }
    let bytes = fs::read(path).map_err(|_| changed())?;
    if format!("{:x}", Sha256::digest(&bytes)) != hash {
        return Err(changed());
    }
    Ok(bytes)
}

fn manifest(
    base: &Path,
    approval: &ApprovedPackageRemoval,
) -> Result<InstalledPackageRecord, PackageOpError> {
    let bytes = document(&base.join("installed.json"), &approval.installed_sha256)?;
    let record: InstalledPackageRecord = serde_json::from_slice(&bytes).map_err(|_| changed())?;
    let transaction: Transaction = serde_json::from_slice(&document(
        &base.join("installed.rev.json"),
        &approval.transaction_sha256,
    )?)
    .map_err(|_| changed())?;
    let receipt: Receipt = serde_json::from_slice(&document(
        &base.join("archive.json"),
        &approval.receipt_sha256,
    )?)
    .map_err(|_| changed())?;
    if record.content_id != approval.content_id
        || record.revision != approval.revision
        || record.revision == 0
        || record.payload_dir != format!("revisions/r{}", record.revision)
        || record.files.is_empty()
        || !transaction.revision.matches_body(&bytes)
        || chrono::DateTime::parse_from_rfc3339(&transaction.timestamp).is_err()
        || receipt.revision != record.revision
        || receipt.name.is_empty()
        || receipt.name.contains(['/', '\\'])
        || receipt.size == 0
        || receipt.sha256.len() != 64
        || !receipt.sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        return Err(changed());
    }
    Ok(record)
}

/// Include every directory and sidecar. Reject links before descending or
/// opening payload files, and reject even an empty extra directory.
fn inventory(base: &Path, expected: &BTreeSet<PathBuf>) -> Result<Vec<PathBuf>, PackageOpError> {
    let mut remaining = expected.clone();
    let mut directories = vec![base.to_owned()];
    let mut index = 0;
    while index < directories.len() {
        let entries = fs::read_dir(&directories[index]).map_err(|_| changed())?;
        index += 1;
        for entry in entries {
            let path = entry.map_err(|_| changed())?.path();
            let info = metadata(&path)?.ok_or_else(changed)?;
            if info.is_dir() && expected.iter().any(|file| file.starts_with(&path)) {
                directories.push(path);
            } else if !info.is_file() || !remaining.remove(&path) {
                return Err(changed());
            }
        }
    }
    if !remaining.is_empty() {
        return Err(changed());
    }
    Ok(directories)
}

/// The only path authority is the operation lock held by this invocation.
/// Do not accept an independently resolved path from the caller.
pub(crate) fn remove(
    authority: &MutationContext<'_>,
    approval: &ApprovedPackageRemoval,
) -> Result<bool, PackageOpError> {
    if !is_content_id(&approval.content_id) {
        return Err(changed());
    }
    let root = authority
        .guard()
        .managed_root()
        .as_path()
        .join(PACKAGES_ROOT);
    let base = root.join(&approval.content_id);
    for path in [&root, &base] {
        match metadata(path)? {
            None => return Ok(false),
            Some(info) if info.is_dir() => {}
            _ => return Err(changed()),
        }
    }
    let record = manifest(&base, approval)?;
    let payload = base.join(&record.payload_dir);
    let mut files = BTreeSet::from([
        base.join("installed.json"),
        base.join("installed.rev.json"),
        base.join("archive.json"),
    ]);
    for file in &record.files {
        if file.path.contains([':', '\\'])
            || file
                .path
                .split('/')
                .any(|part| matches!(part, "" | "." | ".."))
            || !files.insert(payload.join(&file.path))
        {
            return Err(changed());
        }
    }
    inventory(&base, &files)?;
    for file in &record.files {
        let path = payload.join(&file.path);
        let mut reader = fs::File::open(&path).map_err(|_| changed())?;
        let mut hash = Sha256::new();
        if io::copy(&mut reader, &mut hash).map_err(|_| changed())? != file.size
            || format!("{:x}", hash.finalize()) != file.sha256
        {
            return Err(changed());
        }
    }
    // Digest checks can be slow. Re-read the approved evidence and inventory
    // before the first removal, while still holding the same exclusive lock.
    manifest(&base, approval)?;
    let directories = inventory(&base, &files)?;
    let failed = |_| PackageOpError::Storage("incomplete package removal; reload packages".into());
    // Never recursively sweep new entries. Remove the record last so a
    // partially removed package can still be found by the list operation.
    for file in &record.files {
        fs::remove_file(payload.join(&file.path)).map_err(failed)?;
    }
    for dir in directories.into_iter().skip(1).rev() {
        fs::remove_dir(dir).map_err(failed)?;
    }
    for name in ["archive.json", "installed.rev.json", "installed.json"] {
        fs::remove_file(base.join(name)).map_err(failed)?;
    }
    fs::remove_dir(base).map_err(failed)?;
    Ok(true)
}
