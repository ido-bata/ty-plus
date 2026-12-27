//! Verify both the selected archive and the extracted payload before publication.
use super::{
    active, check_inventory, directory, exists, mismatch, read, read_bound, selected_root, storage,
    verify, Endpoint, Failed, Item, Method, Reply,
};
use serde_json::{json, Value};
use std::{collections::BTreeSet, fs, path::Path, sync::atomic::AtomicBool};
use ty_plus_protocol::ApprovedPackageRemoval;
use ty_plus_workspace::{presets::with_snapshot, publish_directory};

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Removal {
    pub approval: ApprovedPackageRemoval,
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

impl Removal {
    // Capture evidence while building the list, before the user can approve.
    pub(super) fn review(managed: &Path, record: &Value) -> Result<Self, Failed> {
        let id = record["contentId"]
            .as_str()
            .filter(|id| super::slug(id))
            .ok_or_else(mismatch)?;
        let revision = record["revision"].as_u64().ok_or_else(mismatch)?;
        let relative = Path::new("packages").join(id);
        let (installed, installed_sha256) = read_bound(managed, &relative.join("installed.json"))?;
        let (transaction, transaction_sha256) =
            read_bound(managed, &relative.join("installed.rev.json"))?;
        let (receipt, receipt_sha256) = read_bound(managed, &relative.join("archive.json"))?;
        let name = receipt["name"].as_str().ok_or_else(mismatch)?;
        let size = receipt["size"].as_u64().ok_or_else(mismatch)?;
        let sha256 = receipt["sha256"].as_str().ok_or_else(mismatch)?;
        if installed != *record
            || !transaction["revision"]
                .as_str()
                .is_some_and(|s| s.rsplit('-').nth(1) == Some(installed_sha256.as_str()))
            || !transaction["timestamp"].is_string()
            || receipt["revision"] != revision
            || !receipt.as_object().is_some_and(|fields| fields.len() == 4)
            || name.is_empty()
            || name.contains(['/', '\\'])
            || size == 0
            || !super::is_digest(sha256)
        {
            return Err(mismatch());
        }
        verify_package(managed, id, revision, record, Some(&receipt))?;
        Ok(Self {
            approval: ApprovedPackageRemoval {
                content_id: id.into(),
                revision: revision.try_into().map_err(|_| mismatch())?,
                installed_sha256,
                transaction_sha256,
                receipt_sha256,
            },
            name: name.into(),
            size,
            sha256: sha256.into(),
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
    let mut allowed = BTreeSet::from([
        base.join("installed.json"),
        base.join("installed.rev.json"),
        base.join("archive.json"),
    ]);
    for file in files {
        let name = file["path"].as_str().ok_or_else(mismatch)?;
        let path = Path::new(name);
        if path.is_absolute() || name.contains([':', '\\']) {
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
    let legacy = if exists(&target)? {
        let record = read(managed, &relative.join("installed.json"))?;
        if record["revision"] != item.revision {
            return Err(Failed::Unchanged(
                "Review and remove the installed revision before installing another.".into(),
            ));
        }
        if exists(&target.join("archive.json"))? {
            check(managed, &record)?;
            return Ok(Reply::Installed(item.title.clone()));
        }
        // A CEP install carries the payload manifest, but no archive proof.
        // Verify the original first. Only a real, approved acquisition can
        // supply the missing receipt, and only for that same install.
        verify_package(managed, id, u64::from(item.revision), &record, None)?;
        Some(record)
    } else {
        None
    };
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
    with_snapshot(managed, || {
        selected_root(root)?;
        active(cancel)?;
        directory(managed, "packages")?;
        if let Some(original) = &legacy {
            // Acquisition timestamps necessarily differ. All catalog metadata
            // and every payload path, size and digest must still agree.
            record["installedAt"] = original["installedAt"].clone();
            if &record != original {
                return Err(mismatch());
            }
            verify_package(managed, id, u64::from(item.revision), original, None)?;
            active(cancel)?;
            fs::hard_link(
                copy.join(&relative).join("archive.json"),
                target.join("archive.json"),
            )
            .map_err(storage)
        } else {
            publish_directory(&copy.join(&relative), &target).map_err(storage)
        }
    })
    .map_err(storage)??;
    check(managed, &record)?;
    Ok(Reply::Installed(item.title.clone()))
}
