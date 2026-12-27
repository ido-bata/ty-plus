//! Publish the current file and the fallback in an order that keeps the restore
//! source available. A completed rename cannot be cancelled by the next one.
use super::*;
use tempfile::NamedTempFile;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Saved {
    Unchanged,
    Settings,
    Restored,
    Repaired,
}

#[derive(Debug)]
pub struct Receipt {
    pub status: Saved,
    current: Bytes,
    previous: Bytes,
}

impl Receipt {
    pub fn matches(&self, snapshot: &Snapshot) -> bool {
        self.current == snapshot.source && self.previous == snapshot.backup
    }
}

#[derive(Debug)]
pub enum Failure {
    Unchanged(io::Error),
    DamagedCopyOnly,
    BackupIncomplete,
    Unknown(io::Error),
}

enum Progress {
    None,
    DamagedCopyOnly,
    BackupIncomplete,
    Verify,
}

fn stage(folder: &Path, prefix: &str, data: &[u8]) -> io::Result<NamedTempFile> {
    if data.len() > LIMIT {
        return Err(files::invalid("settings size"));
    }
    let mut file = tempfile::Builder::new()
        .prefix(prefix)
        .suffix(".json")
        .tempfile_in(folder)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    Ok(file)
}

fn writable(root: &Path, key: &str) -> io::Result<()> {
    match files::metadata(&root.join(key)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Ok(meta) if meta.is_file() && !meta.permissions().readonly() => Ok(()),
        _ => Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Check settings permissions.",
        )),
    }
}

impl Edit {
    pub fn is_restore(&self) -> bool {
        self.restore
    }

    fn prepare(&self, raw: &Bytes, backup: &Bytes) -> io::Result<(Saved, Bytes)> {
        if self.restore && &self.base.backup != backup {
            return Err(stale());
        }
        let Some(next) = self.next else {
            if &self.base.source != raw || self.base.current.is_some() {
                return Err(stale());
            }
            return Ok((
                Saved::Repaired,
                Some(backup.as_deref().unwrap_or(EMPTY).into()),
            ));
        };
        let base = self.base.current.ok_or_else(invalid)?;
        let (mut doc, now) = parse(raw)?;
        if self.base.source.is_some() && raw.is_none() || self.restore && now != base {
            return Err(stale());
        }
        merge(&base.fields(), &now.fields(), &next.fields(), &mut doc)?;
        if now == decode(&doc)? {
            return Ok((Saved::Unchanged, raw.clone()));
        }
        if backup.is_some() {
            parse(backup)
                .map_err(|_| files::invalid("settings/app.previous.json before saving"))?;
        }
        let status = if self.restore {
            Saved::Restored
        } else {
            Saved::Settings
        };
        Ok((status, Some(serde_json::to_vec(&doc)?.into())))
    }

    pub fn apply(self, root: &Path, active: impl Fn() -> bool) -> Result<Receipt, Failure> {
        self.publish(root, active, fs::rename)
    }

    pub(super) fn publish(
        self,
        root: &Path,
        active: impl Fn() -> bool,
        replace_backup: impl FnOnce(PathBuf, PathBuf) -> io::Result<()>,
    ) -> Result<Receipt, Failure> {
        let active = || {
            active() && self.base.generation == crate::library::Generation::read(&self.base.root)
        };
        if files::root(root).map_err(Failure::Unchanged)? != self.base.root || !active() {
            return Err(Failure::Unchanged(stale()));
        }
        let mut progress = Progress::None;
        let result = lock::snapshot(root, || {
            if files::root(root)? != self.base.root {
                return Err(stale());
            }
            let raw = read(root, APP)?;
            let backup = read(root, BACKUP)?;
            let (status, current) = self.prepare(&raw, &backup)?;
            if status == Saved::Unchanged {
                return Ok(Receipt {
                    status,
                    current,
                    previous: backup,
                });
            }
            let folder = root.join("settings");
            match files::metadata(&folder) {
                Ok(meta) if meta.is_dir() => (),
                Err(e) if e.kind() == io::ErrorKind::NotFound => fs::create_dir(&folder)?,
                _ => return Err(invalid()),
            }
            writable(root, APP)?;
            let output = stage(
                &folder,
                "app.json.tmp-",
                current.as_deref().ok_or_else(invalid)?,
            )?;
            if !active() || read(root, APP)? != raw || read(root, BACKUP)? != backup {
                return Err(stale());
            }
            let damaged = status == Saved::Repaired;
            let prefix = if damaged {
                "app-damaged-"
            } else {
                writable(root, BACKUP)?;
                "app-previous-"
            };
            let before = raw.as_deref().unwrap_or(EMPTY);
            let fallback = stage(&folder, prefix, before)?;
            if !active() || read(root, APP)? != raw || read(root, BACKUP)? != backup {
                return Err(stale());
            }
            let previous = if damaged {
                // Keep the only copy of unparseable bytes before replacing them.
                fallback.keep().map_err(|e| e.error)?;
                progress = Progress::DamagedCopyOnly;
                output.persist(root.join(APP)).map_err(|e| e.error)?;
                backup
            } else {
                // Until the current file is replaced the requested restore source
                // must still be app.previous.json, even after a process restart.
                output.persist(root.join(APP)).map_err(|e| e.error)?;
                progress = Progress::Verify;
                let (_, retained) = fallback.keep().map_err(|e| e.error)?;
                progress = Progress::BackupIncomplete;
                if read(root, BACKUP)? != backup {
                    return Err(stale());
                }
                replace_backup(retained, root.join(BACKUP))?;
                Some(before.into())
            };
            progress = Progress::Verify;
            if read(root, APP)? != current || read(root, BACKUP)? != previous {
                return Err(stale());
            }
            Ok(Receipt {
                status,
                current,
                previous,
            })
        });
        result.map_err(|error| match progress {
            Progress::None => Failure::Unchanged(error),
            Progress::DamagedCopyOnly => Failure::DamagedCopyOnly,
            Progress::BackupIncomplete => Failure::BackupIncomplete,
            Progress::Verify => Failure::Unknown(error),
        })
    }
}
