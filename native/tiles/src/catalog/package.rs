//! Verify both the selected archive and the extracted payload before publication.
use super::{
    active, check_inventory, directory, exists, mismatch, read, storage, test_copy, verify,
    Endpoint, Failed, Item, Method, Reply,
};
use serde_json::{json, Value};
use std::{collections::BTreeSet, path::Path, sync::atomic::AtomicBool};
use ty_plus_workspace::{presets::with_snapshot, publish_directory};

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
    if exists(&target)? {
        let record = read(managed, &relative.join("installed.json"))?;
        if record["revision"] != item.revision {
            return Err(Failed::Unchanged(
                "Review and remove the installed revision before installing another.".into(),
            ));
        }
        check(managed, &record)?;
    } else {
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
        let record = worker.call(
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
            test_copy(root)?;
            active(cancel)?;
            directory(managed, "packages")?;
            publish_directory(&copy.join(&relative), &target).map_err(storage)
        })
        .map_err(storage)??;
        check(managed, &record)?;
    }
    Ok(Reply::Installed(item.title.clone()))
}
