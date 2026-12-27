//! Locate the plugin containing this code. The host executable and working
//! directory are never an installation authority.
use std::path::PathBuf;

#[cfg(target_os = "macos")]
pub fn image() -> Option<PathBuf> {
    use std::{
        ffi::{CStr, OsStr},
        os::unix::ffi::OsStrExt,
    };
    let mut info = std::mem::MaybeUninit::<libc::Dl_info>::uninit();
    // SAFETY: dladdr receives the address of a live function in this module.
    // Its image name is copied while the module is still loaded.
    let image = unsafe {
        if libc::dladdr(image as *const () as *const libc::c_void, info.as_mut_ptr()) == 0 {
            return None;
        }
        let name = info.assume_init().dli_fname;
        if name.is_null() {
            return None;
        }
        PathBuf::from(OsStr::from_bytes(CStr::from_ptr(name).to_bytes()))
    };
    (image.is_absolute() && image.parent()?.ends_with("MacOS")).then_some(image)
}

#[cfg(all(windows, target_arch = "x86_64"))]
pub fn image() -> Option<PathBuf> {
    use std::{
        ffi::{c_void, OsString},
        os::windows::ffi::OsStringExt,
    };
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetModuleHandleExW(flags: u32, address: *const u16, module: *mut *mut c_void) -> i32;
        fn GetModuleFileNameW(module: *mut c_void, path: *mut u16, capacity: u32) -> u32;
    }
    const FROM_ADDRESS: u32 = 4;
    const UNCHANGED_REFCOUNT: u32 = 2;
    let mut module = std::ptr::null_mut();
    let mut buffer = vec![0_u16; 32768];
    // SAFETY: FROM_ADDRESS treats the second parameter as a module address.
    // This function remains mapped while the OS copies the path into buffer.
    let length = unsafe {
        if GetModuleHandleExW(
            FROM_ADDRESS | UNCHANGED_REFCOUNT,
            image as *const () as *const u16,
            &mut module,
        ) == 0
            || module.is_null()
        {
            return None;
        }
        GetModuleFileNameW(module, buffer.as_mut_ptr(), buffer.len() as u32) as usize
    };
    if length == 0 || length >= buffer.len() {
        return None;
    }
    let path = PathBuf::from(OsString::from_wide(&buffer[..length]));
    (path.is_absolute() && path.ends_with("TyPlus.aex")).then_some(path)
}

/// Platform adapters use the same session lease, signature and readiness
/// checks. The shell registration still depends on the host panel SDK.
#[cfg(feature = "installed")]
pub fn open(active: impl Fn() -> bool) -> Result<PathBuf, ty_plus_tiles::Failed> {
    use ty_plus_tiles::{
        workspace::{Choice, Location},
        Failed,
    };
    let path =
        image().ok_or_else(|| Failed::Unchanged("Cannot locate the installed plugin.".into()))?;
    Location::Installed(path).open(Choice::Resume, active)
}
