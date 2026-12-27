//! A retained package is the original directory, not a reconstructed receipt.
//! Its location binds the approval to the exact metadata and payload inventory.
use super::*;

const HISTORY: &str = ".ty-plus-package-history";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::catalog) struct Current {
    pub(super) record: Value,
    pub(super) proof: Revision,
}

impl Current {
    pub(super) fn read(managed: &Path, id: &str) -> Result<Option<Self>, Failed> {
        if managed.canonicalize().map_err(storage)? != managed {
            return Err(mismatch());
        }
        let relative = Path::new("packages").join(id);
        if !exists(&managed.join(&relative))? {
            return Ok(None);
        }
        let record = read(managed, &relative.join("installed.json"))?;
        if record["contentId"] != id {
            return Err(mismatch());
        }
        let proof = Revision::inspect(managed, &record)?;
        Ok(Some(Self { record, proof }))
    }

    fn version(&self) -> u64 {
        self.record["revision"].as_u64().expect("verified revision")
    }
}

#[derive(Debug)]
pub struct Migration {
    managed: PathBuf,
    before: Current,
    item: Item,
    retained: Option<(PathBuf, Current)>,
}

impl Migration {
    pub(super) fn review(
        managed: &Path,
        before: &Current,
        item: &Item,
        cancel: &AtomicBool,
    ) -> Result<Reply, Failed> {
        if before.version() >= u64::from(item.revision) {
            return Err(Failed::Unchanged(
                "This revision is older than the installed package. Check Packages for retained versions.".into(),
            ));
        }
        // After rolling back, a retry must not publish a duplicate of the
        // retained release. Verify the entire local copy against the offer.
        let mut retained = None;
        for source in children(&managed.join(HISTORY))? {
            active(cancel)?;
            let Some(saved) = Current::read(&source, &item.content_id)? else {
                continue;
            };
            if saved.version() != u64::from(item.revision) {
                continue;
            }
            let receipt = saved.proof.archive.as_ref().ok_or_else(mismatch)?;
            let archive = &item.files[0];
            if source.file_name().and_then(|s| s.to_str()) != Some(saved.proof.key.as_str())
                || retained.is_some()
                || receipt.name != archive.name
                || receipt.size != archive.size
                || !receipt.sha256.eq_ignore_ascii_case(&archive.sha256)
            {
                return Err(mismatch());
            }
            retained = Some((source, saved));
        }
        Ok(Reply::Migration(Box::new(Self {
            managed: managed.to_owned(),
            before: before.clone(),
            item: item.clone(),
            retained,
        })))
    }

    pub fn details(&self) -> String {
        let archive = &self.item.files[0];
        let receipt = if self.before.proof.archive.is_some() {
            "Archive verified."
        } else {
            "No original archive receipt."
        };
        let source = if self.retained.is_some() {
            "Use the retained copy without downloading."
        } else {
            "Download and verify the new version."
        };
        let prefix = if self.managed.ends_with(".ty-plus-online/ty-plus") {
            ".ty-plus-online/ty-plus/"
        } else {
            ""
        };
        let count = self.before.record["files"]
            .as_array()
            .expect("verified inventory")
            .len();
        let unit = if count == 1 { "file" } else { "files" };
        format!(
            "{} · {} · Keep r{} ({count} {unit}) and install r{}?\n{receipt} {source} Restore from Packages. Library unchanged.\n{} · {} bytes\nSHA-256 {}\nDestination · {prefix}packages/{}/revisions/r{}",
            self.item.title, self.item.content_id, self.before.version(),
            self.item.revision, archive.name, archive.size, super::super::grouped_digest(&archive.sha256), self.item.content_id, self.item.revision
        )
    }

    pub fn confirm(self: Box<Self>) -> Job {
        Job(Operation::Migrate(self))
    }

    pub(in crate::catalog) fn apply(
        self,
        root: &Path,
        managed: &Path,
        worker: &impl Endpoint,
        cancel: &AtomicBool,
    ) -> Result<Reply, Failed> {
        if self.managed != managed {
            return Err(mismatch());
        }
        if let Some((source, saved)) = self.retained {
            switch(root, managed, Some(&self.before), &source, &saved, cancel)?;
            return Ok(Reply::Installed(self.item.title));
        }
        install(
            root,
            managed,
            &self.item,
            Some(&self.before),
            worker,
            cancel,
        )
    }
}

#[derive(Debug, Clone)]
pub(in crate::catalog) struct Restore {
    source: PathBuf,
    before: Option<Current>,
    saved: Current,
}

impl Restore {
    pub(in crate::catalog) fn describe(&self, package: &Package) -> String {
        let previous = self.before.as_ref().map_or_else(
            || "No active revision.".to_owned(),
            |before| format!("The current r{} will be kept.", before.version()),
        );
        format!(
            "Restore {} ({}, r{}) from local storage? {previous} This does not run any files.",
            package.title(),
            package.id(),
            self.saved.version(),
        )
    }
}

fn children(folder: &Path) -> Result<Vec<PathBuf>, Failed> {
    if !exists(folder)? {
        return Ok(Vec::new());
    }
    if folder.canonicalize().map_err(storage)? != folder {
        return Err(mismatch());
    }
    let mut result = Vec::new();
    for entry in fs::read_dir(folder).map_err(storage)? {
        let entry = entry.map_err(storage)?;
        if !entry.file_type().map_err(storage)?.is_dir() {
            return Err(mismatch());
        }
        result.push(entry.path());
    }
    result.sort();
    Ok(result)
}

/// Include backup-only states. A process may have exited between the two
/// directory renames, before there was an active record for the worker to list.
pub(in crate::catalog) fn retained(
    managed: &Path,
    packages: &mut Vec<Package>,
    cancel: &AtomicBool,
) -> Result<(), Failed> {
    for source in children(&managed.join(HISTORY))? {
        active(cancel)?;
        let key = source
            .file_name()
            .and_then(|name| name.to_str())
            .filter(|s| super::super::is_digest(s))
            .ok_or_else(mismatch)?;
        for path in children(&source.join("packages"))? {
            let id = path
                .file_name()
                .and_then(|name| name.to_str())
                .filter(|s| super::super::slug(s))
                .ok_or_else(mismatch)?;
            let saved = Current::read(&source, id)?.ok_or_else(mismatch)?;
            if saved.proof.key != key {
                return Err(mismatch());
            }
            let before = Current::read(managed, id)?;
            let active = packages.iter().find(|p| p.id() == id && !p.is_retained());
            if active.map(|row| &row.record) != before.as_ref().map(|old| &old.record) {
                return Err(mismatch());
            }
            packages.push(Package {
                record: saved.record.clone(),
                managed: managed.to_owned(),
                verified: None,
                restore: Some(Restore {
                    source: source.clone(),
                    before,
                    saved,
                }),
            });
        }
    }
    Ok(())
}

pub(in crate::catalog) fn restore(
    root: &Path,
    managed: &Path,
    package: &Package,
    cancel: &AtomicBool,
) -> Result<Reply, Failed> {
    let restore = package.restore.as_ref().ok_or_else(mismatch)?;
    if package.managed != managed {
        return Err(mismatch());
    }
    switch(
        root,
        managed,
        restore.before.as_ref(),
        &restore.source,
        &restore.saved,
        cancel,
    )?;
    Ok(Reply::Installed(package.title().to_owned()))
}

fn uncertain() -> Failed {
    Failed::Unknown(
        "Reload Packages. Review the active and retained revisions before trying again.".into(),
    )
}

/// The managed workspace lock excludes both the package worker and the other
/// panels. Never delete a directory or replace a concurrent publication.
pub(super) fn switch(
    root: &Path,
    managed: &Path,
    before: Option<&Current>,
    source: &Path,
    next: &Current,
    cancel: &AtomicBool,
) -> Result<(), Failed> {
    let id = next.record["contentId"].as_str().ok_or_else(mismatch)?;
    let mut changed = false;
    with_snapshot(managed, || {
        if Current::read(source, id)?.as_ref() != Some(next)
            || Current::read(managed, id)?.as_ref() != before
        {
            return Err(mismatch());
        }
        selected_root(root)?;
        active(cancel)?;
        let target = directory(managed, "packages")?.join(id);
        let mut backup = None;
        if let Some(old) = before {
            let history = directory(managed, HISTORY)?;
            let archive = directory(&history, &old.proof.key)?;
            let kept = directory(&archive, "packages")?.join(id);
            active(cancel)?;
            publish_directory(&target, &kept).map_err(storage)?;
            changed = true;
            backup = Some((archive, kept, old));
        }
        if let Err(error) = publish_directory(&source.join("packages").join(id), &target) {
            if let Some((archive, kept, old)) = backup {
                if Current::read(&archive, id).ok().flatten().as_ref() != Some(old)
                    || publish_directory(&kept, &target).is_err()
                {
                    return Err(uncertain());
                }
                changed = false;
            }
            return Err(storage(error));
        }
        changed = true;
        if Current::read(managed, id)
            .map_err(|_| uncertain())?
            .as_ref()
            != Some(next)
        {
            return Err(uncertain());
        }
        Ok(())
    })
    .map_err(|e| if changed { uncertain() } else { storage(e) })?
}
