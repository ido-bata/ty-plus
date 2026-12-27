//! Paths are relative to a caller-selected, exclusive workspace, never to the CWD.
use serde_json::Value;
use std::{
    fs, io,
    path::{Component, Path, PathBuf},
};

pub(crate) fn invalid(entry: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("Check workspace {entry}."),
    )
}

pub(crate) fn metadata(path: &Path) -> io::Result<fs::Metadata> {
    let meta = fs::symlink_metadata(path)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(invalid("reparse point"));
        }
    }
    if !meta.is_dir() && !meta.is_file() {
        return Err(invalid("link or special file"));
    }
    Ok(meta)
}

pub(crate) fn root(path: &Path) -> io::Result<PathBuf> {
    if !path.is_absolute() || !metadata(path)?.is_dir() {
        return Err(invalid("root"));
    }
    path.canonicalize()
}

pub fn file(root: &Path, relative: &Path) -> io::Result<PathBuf> {
    if !root.is_absolute() || !metadata(root)?.is_dir() {
        return Err(invalid("root"));
    }
    let mut path = root.to_owned();
    for component in relative.components() {
        let Component::Normal(name) = component else {
            return Err(invalid("relative path"));
        };
        path.push(name);
        metadata(&path)?;
    }
    if !path.is_file() {
        return Err(invalid("file"));
    }
    Ok(path)
}

pub(crate) fn document(root: &Path, name: &str) -> io::Result<Value> {
    serde_json::from_slice(&fs::read(file(root, Path::new(name))?)?).map_err(|_| invalid(name))
}

/// Permit only managed trees. Keep external authoring paths as metadata, never
/// open them to guess whether a similarly named file might be the right one.
pub(crate) fn managed<'a>(root: &Path, path: &'a Path) -> io::Result<&'a Path> {
    let relative = path.strip_prefix(root).unwrap_or(path);
    if !["downloads", "assets/workspace", "presets/assets"]
        .iter()
        .any(|base| relative.starts_with(base))
    {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Choose a copy inside the managed assets or downloads folder.",
        ));
    }
    if !relative
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
    {
        return Err(invalid("asset path"));
    }
    Ok(relative)
}

/// Publication must not replace even an empty directory created by a concurrent migration.
pub fn publish(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(any(target_vendor = "apple", target_os = "linux"))]
    {
        use rustix::fs::{renameat_with, RenameFlags, CWD};
        renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE)?;
        Ok(())
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;

        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
        }

        fn wide(path: &Path) -> io::Result<Vec<u16>> {
            let mut path: Vec<_> = path.as_os_str().encode_wide().collect();
            if path.contains(&0) {
                return Err(invalid("embedded NUL"));
            }
            path.push(0);
            Ok(path)
        }

        let from = wide(from)?;
        let to = wide(to)?;
        // SAFETY: both buffers stay live and NUL terminated for this synchronous call.
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }
    #[cfg(not(any(target_vendor = "apple", target_os = "linux", windows)))]
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "No exclusive directory rename",
    ))
}

#[cfg(all(test, any(target_vendor = "apple", target_os = "linux", windows)))]
mod tests {
    use super::*;

    #[test]
    fn publish_preserves_an_existing_empty_destination() {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
        fs::create_dir_all(&scratch).unwrap();
        let directory = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
        let source = directory.path().join("source");
        let held = directory.path().join("persistence.lock");
        let published = directory.path().join("published");
        fs::create_dir(&source).unwrap();
        fs::create_dir(&held).unwrap();
        fs::write(source.join("owner.json"), b"owner").unwrap();
        assert!(publish(&source, &held).is_err());
        assert!(fs::read_dir(&held).unwrap().next().is_none());
        assert_eq!(fs::read(source.join("owner.json")).unwrap(), b"owner");

        publish(&source, &published).unwrap();
        assert!(!source.exists());
        assert_eq!(fs::read(published.join("owner.json")).unwrap(), b"owner");
    }
}
