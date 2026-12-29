//! Verify both the selected archive and the extracted payload before publication.
use super::{
    active, check_inventory, directory, exists, mismatch, read, read_bound, selected_root, storage,
    verify, Endpoint, Failed, Item, Job, Method, Operation, Package, Reply,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};
use ty_plus_protocol::ApprovedPackageRemoval;
use ty_plus_workspace::{presets::with_snapshot, publish_directory};

mod history;
pub use history::Migration;
pub(super) use history::{restore, retained, Restore};
mod registration;
pub(super) use registration::{register, registered};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Archive {
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Revision {
    key: String,
    pub(super) archive: Option<Archive>,
    pub(super) removal: Option<ApprovedPackageRemoval>,
}

impl Revision {
    // Capture the exact record and sidecars as well as all extracted files.
    // The absence of a CEP sidecar must also remain unchanged until approval.
    pub(super) fn inspect(managed: &Path, record: &Value) -> Result<Self, Failed> {
        let id = record["contentId"]
            .as_str()
            .filter(|id| super::slug(id))
            .ok_or_else(mismatch)?;
        let revision = record["revision"]
            .as_u64()
            .filter(|v| *v > 0 && *v <= u32::MAX as u64)
            .ok_or_else(mismatch)?;
        let relative = Path::new("packages").join(id);
        let (installed, installed_sha256) = read_bound(managed, &relative.join("installed.json"))?;
        if installed != *record {
            return Err(mismatch());
        }
        let stamp = relative.join("installed.rev.json");
        let transaction_sha256 = if exists(&managed.join(&stamp))? {
            let (transaction, transaction_sha256) = read_bound(managed, &stamp)?;
            if transaction["revision"]
                .as_str()
                .is_none_or(|s| s.rsplit('-').nth(1) != Some(installed_sha256.as_str()))
                || !transaction["timestamp"].is_string()
            {
                return Err(mismatch());
            }
            Some(transaction_sha256)
        } else {
            None
        };
        let receipt_path = relative.join("archive.json");
        let evidence = if exists(&managed.join(&receipt_path))? {
            Some(read_bound(managed, &receipt_path)?)
        } else {
            None
        };
        verify_package(
            managed,
            id,
            revision,
            record,
            evidence.as_ref().map(|(receipt, _)| receipt),
        )?;
        let key = format!(
            "{:x}",
            Sha256::digest(
                json!([
                    installed_sha256,
                    transaction_sha256,
                    evidence.as_ref().map(|(_, digest)| digest)
                ])
                .to_string()
            )
        );
        let Some((receipt, receipt_sha256)) = evidence else {
            return Ok(Self {
                key,
                archive: None,
                removal: None,
            });
        };
        let name = receipt["name"].as_str().ok_or_else(mismatch)?;
        let size = receipt["size"].as_u64().ok_or_else(mismatch)?;
        let sha256 = receipt["sha256"].as_str().ok_or_else(mismatch)?;
        if receipt["revision"] != revision
            || receipt.as_object().is_none_or(|fields| fields.len() != 4)
            || name.is_empty()
            || name.contains(['/', '\\'])
            || size == 0
            || !super::is_digest(sha256)
        {
            return Err(mismatch());
        }
        Ok(Self {
            key,
            archive: Some(Archive {
                name: name.into(),
                size,
                sha256: sha256.into(),
            }),
            removal: transaction_sha256.map(|transaction_sha256| ApprovedPackageRemoval {
                content_id: id.into(),
                revision: revision as u32,
                installed_sha256,
                transaction_sha256,
                receipt_sha256,
            }),
        })
    }
}

pub(super) fn verify_package(
    managed: &Path,
    id: &str,
    revision: u64,
    record: &Value,
    expected: Option<&Value>,
) -> Result<(), Failed> {
    let relative = Path::new("packages").join(id);
    let payload = format!("revisions/r{revision}");
    if record["contentId"] != id
        || record["revision"] != revision
        || record["payloadDir"] != payload
        || read(managed, &relative.join("installed.json"))? != *record
    {
        return Err(mismatch());
    }
    if let Some(evidence) = expected {
        if read(managed, &relative.join("archive.json"))? != *evidence {
            return Err(mismatch());
        }
    }
    let files = record["files"]
        .as_array()
        .filter(|files| !files.is_empty())
        .ok_or_else(mismatch)?;
    let base = managed.join(&relative);
    let mut allowed =
        BTreeSet::from([base.join("installed.json"), base.join("installed.rev.json")]);
    if expected.is_some() {
        allowed.insert(base.join("archive.json"));
    }
    for file in files {
        let name = file["path"].as_str().ok_or_else(mismatch)?;
        let path = Path::new(name);
        if path.is_absolute()
            || name.contains([':', '\\'])
            || name.split('/').any(|part| matches!(part, "" | "." | ".."))
        {
            return Err(mismatch());
        }
        let path = verify(
            managed,
            &relative.join(&payload).join(path),
            file["size"].as_u64().ok_or_else(mismatch)?,
            file["sha256"].as_str().ok_or_else(mismatch)?,
        )?;
        if !allowed.insert(path) {
            return Err(mismatch());
        }
    }
    check_inventory(&base, &allowed)
}

pub(super) fn install(
    root: &Path,
    managed: &Path,
    item: &Item,
    approved: Option<&history::Current>,
    worker: &impl Endpoint,
    cancel: &AtomicBool,
) -> Result<Reply, Failed> {
    let archive = &item.files[0];
    let id = &item.content_id;
    let evidence = json!({"revision":item.revision,"name":archive.name,"size":archive.size,"sha256":archive.sha256.to_ascii_lowercase()});
    let relative = Path::new("packages").join(id);
    let target = managed.join(&relative);
    let check = |base: &Path, record: &Value| {
        verify_package(base, id, u64::from(item.revision), record, Some(&evidence))
    };
    let current = history::Current::read(managed, id)?;
    let original = current.as_ref();
    if let Some(approval) = approved {
        if original != Some(approval) {
            return Err(mismatch());
        }
    } else if let Some(current) = current.as_ref() {
        if current.record["revision"] != item.revision {
            return Migration::review(managed, current, item, cancel);
        }
        if current.proof.archive.is_some() {
            check(managed, &current.record)?;
            return Ok(Reply::Installed(item.title.clone()));
        }
    }
    active(cancel)?;
    let stage = tempfile::tempdir_in(root).map_err(storage)?;
    let copy = directory(stage.path(), "ty-plus")?;
    let host = worker.host_version();
    let unknown_version = || {
        Failed::Unchanged(
            "Cannot check this package against the current After Effects version.".into(),
        )
    };
    if item.compatibility.is_some() && host.is_none() {
        return Err(unknown_version());
    }
    let mut record = worker.call(
        stage.path(),
        Method::OnlinePackageInstall,
        json!({"contentId":id,"appVersion":host}),
        cancel,
    )?;
    if !record["compatibility"].is_null() && host.is_none() {
        return Err(unknown_version());
    }
    check(&copy, &record)?;
    let proof = Revision::inspect(&copy, &record)?;
    if proof.removal.is_none() {
        return Err(mismatch());
    }
    if let Some(original) = original.filter(|old| old.record["revision"] == item.revision) {
        // A same-version acquisition may supply its real receipt, never a
        // replacement payload or a made-up transaction for a previous install.
        record["installedAt"] = original.record["installedAt"].clone();
        if record != original.record {
            return Err(mismatch());
        }
        let mut written = false;
        with_snapshot(managed, || {
            if history::Current::read(managed, id)?.as_ref() != Some(original) {
                return Err(mismatch());
            }
            selected_root(root)?;
            active(cancel)?;
            directory(managed, "packages")?;
            fs::hard_link(
                copy.join(&relative).join("archive.json"),
                target.join("archive.json"),
            )
            .map_err(storage)?;
            written = true;
            Ok(())
        })
        .map_err(|error| {
            if written {
                Failed::Unknown("Reload Packages to check the receipt.".into())
            } else {
                storage(error)
            }
        })??;
        check(managed, &record)?;
    } else {
        history::switch(
            root,
            managed,
            original,
            &copy,
            &history::Current { record, proof },
            cancel,
        )?;
    }
    Ok(Reply::Installed(item.title.clone()))
}
