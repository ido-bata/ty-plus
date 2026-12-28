//! Locate the plugin containing this code. The host executable and working
//! directory are never an installation authority.
#[cfg(feature = "installed")]
use std::path::PathBuf;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(all(windows, target_arch = "x86_64"))]
mod windows;

#[cfg(target_os = "macos")]
pub use macos::image;
#[cfg(all(windows, target_arch = "x86_64"))]
pub use windows::image;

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
