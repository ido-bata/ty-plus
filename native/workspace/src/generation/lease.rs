use std::{fs::File, io};

/// Owns a nonblocking lock on the installation's update file.
#[derive(Debug)]
pub struct UpdateLease(pub(super) File);

impl UpdateLease {
    pub fn shared(file: File) -> io::Result<Self> {
        fs2::FileExt::try_lock_shared(&file)?;
        Ok(Self(file))
    }

    pub fn exclusive(file: File) -> io::Result<Self> {
        fs2::FileExt::try_lock_exclusive(&file)?;
        Ok(Self(file))
    }
}

impl Drop for UpdateLease {
    fn drop(&mut self) {
        // A concurrent Unix spawn can inherit the open file description until
        // exec closes its descriptor. Unlock while we still own this handle.
        let _ = fs2::FileExt::unlock(&self.0);
    }
}

#[cfg(all(test, unix))]
#[test]
fn exclusive_owner_releases_lease_before_the_last_descriptor_closes() {
    use std::fs::OpenOptions;

    let source = tempfile::NamedTempFile::new().unwrap();
    let open = || {
        OpenOptions::new()
            .read(true)
            .write(true)
            .open(source.path())
            .unwrap()
    };
    let file = open();
    let duplicate = file.try_clone().unwrap();
    let owner = UpdateLease::exclusive(file).unwrap();
    assert_eq!(
        UpdateLease::shared(open()).unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
    assert_eq!(
        UpdateLease::exclusive(open()).unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
    drop(owner);
    let successor = UpdateLease::exclusive(open()).unwrap();
    drop(duplicate);
    assert_eq!(
        UpdateLease::shared(open()).unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
    drop(successor);
}
