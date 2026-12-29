//! Keep Library references independent of package activation and removal.
//! Copy the complete verified payload so relative companion files stay together.
use super::*;
use ty_plus_workspace::library::{register_package_asset, ChangeError};

fn verify_copy(folder: &Path, record: &Value) -> Result<(), Failed> {
    let mut allowed = BTreeSet::new();
    for file in record["files"].as_array().ok_or_else(mismatch)? {
        let path = Path::new(file["path"].as_str().ok_or_else(mismatch)?);
        allowed.insert(verify(
            folder,
            path,
            file["size"].as_u64().ok_or_else(mismatch)?,
            file["sha256"].as_str().ok_or_else(mismatch)?,
        )?);
    }
    check_inventory(folder, &allowed)
}

fn identity(package: &Package, file: &str) -> Result<(PathBuf, String), Failed> {
    if !package.files().contains(&file) {
        return Err(mismatch());
    }
    let sha = package.record["files"]
        .as_array()
        .ok_or_else(mismatch)?
        .iter()
        .find(|row| row["path"] == file)
        .and_then(|row| row["sha256"].as_str())
        .ok_or_else(mismatch)?
        .to_ascii_lowercase();
    let path = Path::new("packages")
        .join(package.id())
        .join("revisions")
        .join(format!("r{}", package.revision()));
    Ok((path, sha))
}

/// A rollback or uninstall must not retarget an already verified Library copy.
pub(in crate::catalog) fn registered(
    root: &Path,
    id: &str,
    package: &Package,
    file: &str,
) -> Result<crate::library::Entry, Failed> {
    let managed = if root.ends_with("ty-plus") {
        root.to_owned()
    } else {
        root.join(".ty-plus-online/ty-plus")
    };
    if package.managed != managed {
        return Err(mismatch());
    }
    let (base, sha) = identity(package, file)?;
    let relative = Path::new("assets/workspace").join(base);
    let expected = relative.join(file);
    let entry = crate::library::entries(root)?
        .into_iter()
        .find(|e| {
            e.id == id
                && e.digest.as_deref() == Some(sha.as_str())
                && e.path.as_deref().is_some_and(|name| {
                    let path = Path::new(name);
                    path.strip_prefix(root).unwrap_or(path) == expected
                })
        })
        .ok_or(Failed::Changed)?;
    ty_plus_workspace::checked_file(root, &expected).map_err(storage)?;
    verify_copy(&root.join(relative), &package.record)?;
    Ok(entry)
}

pub(in crate::catalog) fn register(
    root: &Path,
    managed: &Path,
    package: &Package,
    file: &str,
    cancel: &AtomicBool,
) -> Result<Reply, Failed> {
    if package.managed != managed {
        return Err(mismatch());
    }
    let expected = package.verified.as_ref().ok_or_else(mismatch)?;
    let record = &package.record;
    let valid = || {
        if &Revision::inspect(managed, record)? != expected {
            return Err(mismatch());
        }
        selected_root(root)?;
        active(cancel)
    };
    valid()?;
    let files = record["files"].as_array().ok_or_else(mismatch)?;
    let (base, sha) = identity(package, file)?;
    let revision = format!("r{}", package.revision());
    let dest = root.join("assets/workspace").join(&base);
    let mut published = false;
    let copy = || {
        Failed::Unknown("Check the package copy in Library before retrying registration.".into())
    };
    with_snapshot(managed, || {
        let mut parent = root.to_owned();
        for component in ["assets", "workspace", "packages", package.id(), "revisions"] {
            parent = directory(&parent, component)?;
        }
        if !exists(&dest)? {
            let stage = tempfile::tempdir_in(&parent).map_err(storage)?;
            for entry in files {
                active(cancel)?;
                let relative = Path::new(entry["path"].as_str().ok_or_else(mismatch)?);
                let source = ty_plus_workspace::checked_file(managed, &base.join(relative))
                    .map_err(storage)?;
                let target = stage.path().join(relative);
                fs::create_dir_all(target.parent().ok_or_else(mismatch)?).map_err(storage)?;
                let mut output = fs::File::create_new(target).map_err(storage)?;
                std::io::copy(&mut fs::File::open(source).map_err(storage)?, &mut output)
                    .map_err(storage)?;
                output.sync_all().map_err(storage)?;
            }
            verify_copy(stage.path(), record)?;
            valid()?;
            publish_directory(stage.path(), &dest).map_err(storage)?;
            published = true;
        }
        Ok::<_, Failed>(())
    })
    .map_err(|err| if published { copy() } else { storage(err) })??;
    let label = format!("{} · {} · {revision}", package.title(), file);
    let result = register_package_asset(root, &dest.join(file), &label, &sha, || {
        verify_copy(&dest, record).is_ok() && valid().is_ok()
    });
    match result {
        Ok(id) => Ok(Reply::Registered(id)),
        Err(ChangeError::Unchanged(error)) if !published => Err(storage(error)),
        Err(ChangeError::Unchanged(_)) => Err(Failed::Partial(
            "Package copy saved. Review the active package to retry Library registration.".into(),
        )),
        Err(_) => Err(copy()),
    }
}
