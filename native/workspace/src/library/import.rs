//! Import an explicitly selected local animation preset as a managed copy.
//! Neither the source nor its absolute path becomes an executable registration.
use super::{modify_while, ChangeError, Entry, New};
use crate::files::{self, invalid};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Seek},
    path::{Component, Path, PathBuf},
};

const FOLDER: &str = "assets/workspace/presets";

#[derive(Debug)]
pub struct AnimationImport {
    root: PathBuf,
    source: PathBuf,
    title: String,
    size: u64,
    digest: String,
}

fn fingerprint(input: &mut File) -> io::Result<(u64, String)> {
    let mut hash = Sha256::new();
    input.rewind()?;
    let size = io::copy(input, &mut hash)?;
    if size == 0 {
        return Err(io::Error::other("This animation preset is empty."));
    }
    Ok((size, format!("{:x}", hash.finalize())))
}

fn open_source(path: &Path) -> io::Result<File> {
    if !path.is_absolute()
        || !path
            .to_str()
            .is_some_and(|value| !value.contains(char::is_control))
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("ffx"))
        || path.components().any(|c| matches!(c, Component::ParentDir))
    {
        return Err(io::Error::other(
            "Choose a local .ffx file using its full path.",
        ));
    }
    #[cfg(windows)]
    if !matches!(path.components().next(), Some(Component::Prefix(p))
        if matches!(p.kind(), std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)))
    {
        return Err(io::Error::other("Choose a file on a local drive."));
    }
    // Check ancestors first so even metadata lookup cannot traverse a known link.
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::other("Choose a file in a folder."))?;
    for component in parent.ancestors().collect::<Vec<_>>().into_iter().rev() {
        files::metadata(component)?;
    }
    if !files::metadata(path)?.is_file() {
        return Err(io::Error::other("Choose an animation preset file."));
    }
    File::open(path)
}

impl AnimationImport {
    pub fn inspect(root: &Path, source: &Path) -> io::Result<Self> {
        let root = files::root(root)?;
        let title = source
            .file_stem()
            .and_then(|s| s.to_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| invalid("animation preset name"))?;
        let (size, digest) = fingerprint(&mut open_source(source)?)?;
        Ok(Self {
            root,
            source: source.to_owned(),
            title: title.to_owned(),
            size,
            digest,
        })
    }

    pub fn source(&self) -> &Path {
        &self.source
    }
    pub fn title(&self) -> &str {
        &self.title
    }
    pub fn size(&self) -> u64 {
        self.size
    }

    fn matches(&self, file: &mut File) -> io::Result<()> {
        let (size, digest) = fingerprint(file)?;
        if size != self.size || digest != self.digest {
            return Err(io::Error::other(
                "The preset or its workspace copy has changed.",
            ));
        }
        Ok(())
    }

    fn owner(
        &self,
        root: &Path,
        entries: Vec<Entry>,
        relative: &Path,
    ) -> io::Result<Option<Entry>> {
        let mut owners = entries.into_iter().filter(|entry| {
            entry.path.as_deref().is_some_and(|path| {
                files::managed(root, Path::new(path)).is_ok_and(|asset| asset == relative)
            })
        });
        let Some(owner) = owners.next() else {
            return Ok(None);
        };
        if owners.next().is_some() {
            return Err(io::Error::other(
                "Several registrations share this copy. Choose one in Library.",
            ));
        }
        if owner.kind != "preset" || owner.digest.as_ref() != Some(&self.digest) {
            return Err(invalid("existing registration and file contents"));
        }
        Ok(Some(owner))
    }

    /// Retrying an interrupted publication reuses the verified copy. The caller
    /// can check the exact registration again before showing its details.
    pub fn register(self, root: &Path, active: impl Fn() -> bool) -> Result<Entry, ChangeError> {
        if !active() {
            return Err(ChangeError::Expired);
        }
        if files::root(root)? != self.root {
            return Err(invalid("selection. Review this preset again").into());
        }
        let mut staged = tempfile::NamedTempFile::new_in(&self.root)?;
        // A replaced or growing source cannot consume more than the reviewed size.
        let mut source = open_source(&self.source)?.take(self.size);
        io::copy(&mut source, staged.as_file_mut())?;
        staged.as_file().sync_all()?;
        self.matches(staged.as_file_mut())?;
        let mut copied = false;
        let result = modify_while(&self.root, None, false, &active, |docs, root| {
            if !active() || root != self.root {
                return Err(invalid("selection. Review this preset again"));
            }
            let relative = Path::new(FOLDER).join(format!("{}.ffx", self.digest));
            let owner = self.owner(root, docs.entries(root)?, &relative)?;
            let destination = root.join(&relative);
            let mut folder = root.to_owned();
            for component in Path::new(FOLDER).components() {
                folder.push(component);
                match files::metadata(&folder) {
                    Ok(meta) if meta.is_dir() => (),
                    Err(err) if err.kind() == io::ErrorKind::NotFound => fs::create_dir(&folder)?,
                    _ => return Err(invalid("preset folder")),
                }
            }
            if !active() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            self.matches(&mut open_source(&self.source)?)?;
            match files::metadata(&destination) {
                Ok(meta) if meta.is_file() => (),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    if !active() {
                        return Err(io::ErrorKind::Interrupted.into());
                    }
                    staged
                        .persist_noclobber(&destination)
                        .map_err(|e| e.error)?;
                    copied = true;
                }
                _ => return Err(invalid("preset destination")),
            }
            self.matches(&mut File::open(files::file(root, &relative)?)?)?;
            if !active() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            if let Some(entry) = owner {
                return Ok(entry);
            }
            let id = docs.create(root, &self.title, New::Local(relative.clone()), &active)?;
            self.owner(root, docs.entries(root)?, &relative)?
                .filter(|entry| entry.id == id)
                .ok_or_else(|| invalid("imported preset contents"))
        });
        match result {
            Err(ChangeError::Expired) if copied => {
                Err(ChangeError::Partial(io::ErrorKind::Interrupted.into()))
            }
            Err(ChangeError::Unchanged(err)) if copied => Err(ChangeError::Partial(err)),
            result => result,
        }
    }
}
