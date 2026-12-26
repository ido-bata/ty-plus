use std::ffi::OsStr;
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::null_mut;

type Handle = *mut std::ffi::c_void;

const INVALID_HANDLE_VALUE: Handle = -1isize as Handle;
const GENERIC_READ: u32 = 0x8000_0000;
const GENERIC_WRITE: u32 = 0x4000_0000;
const FILE_ADD_FILE: u32 = 0x0000_0002;
const FILE_SHARE_READ: u32 = 0x0000_0001;
const FILE_SHARE_WRITE: u32 = 0x0000_0002;
const FILE_SHARE_DELETE: u32 = 0x0000_0004;
const OPEN_ALWAYS: u32 = 4;
const OPEN_EXISTING: u32 = 3;
const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
const SHARED: u32 = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;
const FILE_ATTRIBUTE_NORMAL: u32 = 0x0000_0080;

unsafe extern "system" {
    fn CreateFileW(
        name: *const u16,
        access: u32,
        share_mode: u32,
        security: *mut std::ffi::c_void,
        creation: u32,
        attributes: u32,
        template: Handle,
    ) -> Handle;
    fn CloseHandle(handle: Handle) -> i32;
}

pub(crate) struct RawLease {
    handle: Handle,
}

impl Drop for RawLease {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.handle);
        }
    }
}

pub(crate) fn acquire(path: &Path, shared: bool) -> io::Result<RawLease> {
    if shared {
        // UPIA installs in Program Files. An ordinary AE process can read
        // an existing sentinel but cannot open it for writing.
        match read_existing(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            result => return result,
        }
        return match open(
            path,
            GENERIC_READ,
            SHARED,
            OPEN_ALWAYS,
            FILE_ATTRIBUTE_NORMAL,
        ) {
            Err(error) if error.kind() == io::ErrorKind::PermissionDenied => {
                shared_without_create(path)
            }
            result => result,
        };
    }
    let file = open(
        path,
        GENERIC_READ | GENERIC_WRITE,
        0,
        OPEN_ALWAYS,
        FILE_ATTRIBUTE_NORMAL,
    )?;
    if path.file_name() == Some(OsStr::new(".ty-plus-operation-worker-install-lease")) {
        // The sentinel now excludes new readers. Probe for readers that
        // started before its first creation, without holding the directory
        // exclusively during the update. The swap lease is independent.
        // Request only the directory's add-file right and allow other
        // readers (including directory watchers) to keep their handles.
        drop(directory_guard(path, FILE_ADD_FILE, SHARED)?);
    }
    Ok(file)
}

fn read_existing(path: &Path) -> io::Result<RawLease> {
    open(
        path,
        GENERIC_READ,
        SHARED,
        OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,
    )
}

fn shared_without_create(path: &Path) -> io::Result<RawLease> {
    let directory = directory_guard(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE)?;
    // Recheck under the guard. Only absence permits the directory lease.
    // An exclusive holder, denied access or any other error fails closed.
    match read_existing(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(directory),
        result => result,
    }
}

fn directory_guard(path: &Path, access: u32, sharing: u32) -> io::Result<RawLease> {
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    open(
        parent,
        access,
        sharing,
        OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS,
    )
}

fn open(
    path: &Path,
    access: u32,
    share_mode: u32,
    creation: u32,
    flags: u32,
) -> io::Result<RawLease> {
    let mut wide: Vec<u16> = OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let handle = unsafe {
        CreateFileW(
            wide.as_mut_ptr(),
            access,
            share_mode,
            null_mut(),
            creation,
            flags,
            null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    Ok(RawLease { handle })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn directory_reader_does_not_block_installer() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(".tmp")
            .join("observed-install-lease");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(".ty-plus-operation-worker-install-lease");
        let observer = open(
            &dir,
            GENERIC_READ,
            SHARED,
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
        )
        .unwrap();
        let exclusive = acquire(&path, false).unwrap();
        assert!(acquire(&path, true).is_err());
        drop(exclusive);
        drop(observer);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn protected_first_start_blocks_first_installer_until_drop() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(".tmp")
            .join("first-install-lease");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(".ty-plus-operation-worker-install-lease");
        let reader = shared_without_create(&path).unwrap();
        assert!(!path.exists());
        assert!(acquire(&path, false).is_err());
        drop(reader);
        let exclusive = acquire(&path, false).unwrap();
        assert!(shared_without_create(&path).is_err());
        drop(exclusive);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn read_only_installation_preserves_shared_and_exclusive_leases() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(".tmp")
            .join("readonly-install-lease");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(".ty-plus-operation-worker-install-lease");
        std::fs::write(&path, b"unchanged").unwrap();
        let writable = std::fs::metadata(&path).unwrap().permissions();
        let mut readonly = writable.clone();
        readonly.set_readonly(true);
        std::fs::set_permissions(&path, readonly).unwrap();
        let held = acquire(&path, true);
        std::fs::set_permissions(&path, writable).unwrap();
        let first = held.unwrap();
        let second = acquire(&path, true).unwrap();
        assert!(acquire(&path, false).is_err());
        drop(first);
        assert!(acquire(&path, false).is_err());
        drop(second);
        let exclusive = acquire(&path, false).unwrap();
        assert!(acquire(&path, true).is_err());
        drop(exclusive);
        assert_eq!(std::fs::read(&path).unwrap(), b"unchanged");
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}
