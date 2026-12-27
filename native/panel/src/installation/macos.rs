use std::path::PathBuf;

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
