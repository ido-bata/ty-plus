//! Workspace selection runs on the storage worker. No automatic CEP discovery.
use crate::{test_copy, Failed};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
pub use ty_plus_workspace::{
    board::{Board, Change, Grid, Widget},
    layout::Rect,
    subscription::{Channel, Subscription},
};
use ty_plus_workspace::{migration, pack};

pub enum Choice {
    Resume,
    StartEmpty,
    Open(PathBuf),
    New(PathBuf),
    ImportPack {
        source: PathBuf,
        destination: PathBuf,
    },
    Import {
        source: PathBuf,
        destination: PathBuf,
    },
}

/// The isolated harness neither reads nor changes the operator's location.
#[derive(Clone)]
pub enum Location {
    Isolated(PathBuf),
    Preferences(PathBuf),
}

fn unchanged(e: impl std::fmt::Display) -> Failed {
    Failed::Unchanged(format!("Cannot open workspace. {e}"))
}

fn empty_parent(parent: &Path) -> Result<(), Failed> {
    if !parent.is_absolute()
        || !parent.symlink_metadata().is_ok_and(|m| m.is_dir())
        || fs::read_dir(parent).map_err(unchanged)?.next().is_some()
    {
        return Err(unchanged("Choose an empty destination folder."));
    }
    Ok(())
}

fn mark_created(root: PathBuf) -> Result<PathBuf, Failed> {
    let marker = root.join(".ty-plus-test-copy");
    match File::create_new(marker) {
        Ok(file) => file.sync_all().map_err(unchanged)?,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
        Err(e) => return Err(unchanged(e)),
    }
    test_copy(&root)
}

fn read_location(file: &Path) -> Result<Option<PathBuf>, Failed> {
    match file.symlink_metadata() {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Ok(meta) if meta.is_file() && meta.len() <= 16384 => (),
        _ => return Err(unchanged("Invalid workspace preference.")),
    }
    let mut record = String::new();
    File::open(file)
        .and_then(|f| f.take(16385).read_to_string(&mut record))
        .map_err(unchanged)?;
    let path = record
        .strip_prefix("v1\n")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute() && record.len() <= 16384)
        .ok_or_else(|| unchanged("Unrecognized workspace preference."))?;
    Ok(Some(path))
}

impl Location {
    /// Read only the already selected copy's settings before catalog validation.
    /// A damaged settings file cannot authorize opening another directory.
    pub fn settings_root(&self) -> Result<PathBuf, Failed> {
        let folder = match self {
            Self::Isolated(path) => return test_copy(path),
            Self::Preferences(folder) => folder,
        };
        if !folder.is_absolute() || folder.symlink_metadata().is_ok_and(|m| !m.is_dir()) {
            return Err(unchanged("Invalid preferences folder."));
        }
        let path = read_location(&folder.join("location"))?.ok_or(Failed::NoTarget)?;
        let root = test_copy(&path)?;
        if root != path {
            return Err(unchanged("Workspace moved."));
        }
        Ok(root)
    }

    pub fn export(
        &self,
        root: &Path,
        destination: &Path,
        active: impl Fn() -> bool,
    ) -> Result<PathBuf, Failed> {
        let Self::Preferences(folder) = self else {
            return Err(unchanged("Test workspace is fixed."));
        };
        if !active() {
            return Err(Failed::Expired);
        }
        empty_parent(destination)?;
        let parent = destination.canonicalize().map_err(unchanged)?;
        let root = test_copy(root)?;
        if folder.starts_with(&parent)
            || parent.starts_with(folder)
            || read_location(&folder.join("location"))?.as_ref() != Some(&root)
        {
            return Err(unchanged(
                "Check the active workspace and choose a separate destination.",
            ));
        }
        pack::export(&root, &parent, active)
            .map_err(|error| Failed::Unchanged(format!("Cannot export pack. {error}")))
    }

    pub fn open(&self, choice: Choice, active: impl Fn() -> bool) -> Result<PathBuf, Failed> {
        if !active() {
            return Err(Failed::Expired);
        }
        let Self::Preferences(folder) = self else {
            return match (self, choice) {
                (Self::Isolated(path), Choice::Resume) => test_copy(path),
                _ => Err(unchanged("Test workspace is fixed.")),
            };
        };
        if !folder.is_absolute() || folder.symlink_metadata().is_ok_and(|m| !m.is_dir()) {
            return Err(unchanged("Invalid preferences folder."));
        }
        let file = folder.join("location");
        let current = read_location(&file)?;
        let mut private_parent = None;
        let root = match choice {
            Choice::Resume => {
                let root = self.settings_root()?;
                migration::validate(&root).map_err(unchanged)?;
                return Ok(root);
            }
            Choice::StartEmpty => {
                let parent = folder
                    .parent()
                    .ok_or_else(|| unchanged("No workspace parent."))?;
                fs::create_dir_all(parent).map_err(unchanged)?;
                let parent = parent.canonicalize().map_err(unchanged)?;
                let private = tempfile::Builder::new()
                    .prefix("ty-plus-workspace-")
                    .tempdir_in(parent)
                    .map_err(unchanged)?;
                let root = mark_created(migration::create(private.path()).map_err(unchanged)?)?;
                private_parent = Some(private);
                root
            }
            Choice::New(parent) => {
                empty_parent(&parent)?;
                mark_created(migration::create(&parent).map_err(unchanged)?)?
            }
            Choice::ImportPack {
                source,
                destination,
            } => {
                empty_parent(&destination)?;
                if !source.is_absolute() || !source.symlink_metadata().is_ok_and(|m| m.is_dir()) {
                    return Err(unchanged("Choose the full path of a library pack."));
                }
                let source = source.canonicalize().map_err(unchanged)?;
                let parent = destination.canonicalize().map_err(unchanged)?;
                if folder.starts_with(&source)
                    || folder.starts_with(&parent)
                    || parent.starts_with(folder)
                    || current
                        .as_ref()
                        .is_some_and(|path| parent.starts_with(path))
                {
                    return Err(unchanged("Choose a separate destination outside the active workspace and preferences."));
                }
                mark_created(pack::import_pack(&source, &parent, &active).map_err(unchanged)?)?
            }
            Choice::Import {
                source,
                destination,
            } => {
                empty_parent(&destination)?;
                if !source.is_absolute() || !source.symlink_metadata().is_ok_and(|m| m.is_dir()) {
                    return Err(unchanged("Choose the original folder using its full path."));
                }
                let source = source.canonicalize().map_err(unchanged)?;
                if folder.starts_with(&source) {
                    return Err(unchanged("Preferences cannot be inside the source."));
                }
                mark_created(migration::migrate(&source, &destination).map_err(unchanged)?)?
            }
            Choice::Open(copy) => test_copy(&copy)?,
        };
        // A copy can pass migration checks but have unreadable settings history.
        // Verify both files before publishing it as the selected workspace.
        crate::preferences::Snapshot::read(&root).map_err(unchanged)?;
        migration::validate(&root).map_err(unchanged)?;
        if folder.starts_with(&root) || root.starts_with(folder) {
            return Err(unchanged("Choose a separate workspace."));
        }
        let path = root
            .to_str()
            .filter(|s| s.len() <= 16381)
            .ok_or_else(|| unchanged("Unsupported workspace path."))?;
        if !active() {
            return Err(Failed::Expired);
        }
        fs::create_dir_all(folder).map_err(unchanged)?;
        let mut staged = tempfile::NamedTempFile::new_in(folder).map_err(unchanged)?;
        write!(staged, "v1\n{path}").map_err(unchanged)?;
        staged.as_file().sync_all().map_err(unchanged)?;
        if read_location(&file)? != current || !active() {
            return Err(Failed::Expired);
        }
        staged.persist(file).map_err(|e| unchanged(e.error))?;
        if let Some(private) = private_parent {
            let _ = private.keep();
        }
        Ok(root)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_create_and_import_keep_the_source_and_restore_the_last_good_copy() {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
        fs::create_dir_all(&scratch).unwrap();
        let run = tempfile::tempdir_in(scratch).unwrap();
        let folder = run.path();
        let new = folder.join("new");
        fs::create_dir(&new).unwrap();
        let loc = Location::Preferences(folder.join("preferences"));
        let open = std::cell::Cell::new(true);
        let visible = || open.get();
        assert!(loc.open(Choice::Resume, visible).is_err());
        let copy = loc.open(Choice::New(new.clone()), visible).unwrap();
        assert!(loc.open(Choice::New(new), visible).is_err());
        assert_eq!(loc.open(Choice::Resume, visible).unwrap(), copy);
        open.set(false);
        assert_eq!(
            loc.open(Choice::Open(copy.clone()), visible),
            Err(Failed::Expired)
        );
        open.set(true);
        let src = folder.join("source");
        let dst = folder.join("output");
        fs::create_dir(&src).unwrap();
        fs::create_dir(&dst).unwrap();
        let source = migration::create(&src).unwrap();
        let settings = source.join("settings/app.json");
        fs::write(&settings, b"{\"language\":\"ja\"}").unwrap();
        assert!(loc.open(Choice::Open(source.clone()), visible).is_err());
        assert_eq!(loc.open(Choice::Resume, visible).unwrap(), copy);
        let imported = loc
            .open(
                Choice::Import {
                    source: source.clone(),
                    destination: dst,
                },
                visible,
            )
            .unwrap();
        assert_eq!(loc.open(Choice::Resume, visible).unwrap(), imported);
        assert!(!source.join(".ty-plus-test-copy").exists());
        fs::write(imported.join("settings/app.json"), b"{").unwrap();
        assert!(loc.open(Choice::Resume, visible).is_err());
        assert_eq!(fs::read(&settings).unwrap(), b"{\"language\":\"ja\"}");
        let isolated = Location::Isolated(copy.clone());
        assert_eq!(isolated.open(Choice::Resume, visible).unwrap(), copy);
        assert!(isolated.open(Choice::Open(imported), visible).is_err());
        let file = folder.join("preferences/location");
        fs::write(&file, b"v9\nfuture").unwrap();
        assert!(loc.open(Choice::Open(copy), visible).is_err());
        assert_eq!(fs::read(file).unwrap(), b"v9\nfuture");
    }
}
