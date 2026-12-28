//! The updater is run explicitly after closing AE. It never requests host
//! shutdown, uses the newest download as a trust root or restarts AE.
use crate::{signature, Installation, Store, Target};
#[cfg(any(target_os = "macos", windows))]
use std::process::{Command, Stdio};
use std::{io, path::Path};

#[cfg(target_os = "macos")]
fn stopped() -> bool {
    let Ok(result) = Command::new("/bin/ps")
        .args(["-axo", "comm="])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    else {
        return false;
    };
    result.status.success() && process_list_is_quiet(&result.stdout)
}

#[cfg(any(target_os = "macos", test))]
fn process_list_is_quiet(bytes: &[u8]) -> bool {
    let Ok(lines) = std::str::from_utf8(bytes) else {
        return false;
    };
    !lines.trim().is_empty()
        && lines.lines().all(|line| {
            let name = line
                .trim()
                .rsplit('/')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            !name.starts_with("adobe after effects")
                && !name.starts_with("aerender")
                && !matches!(
                    name.as_str(),
                    "after effects" | "afterfx" | "afterfx.com" | "operation-worker"
                )
        })
}

#[cfg(windows)]
fn stopped() -> bool {
    use std::os::windows::process::CommandExt;
    let Some(root) = std::env::var_os("SystemRoot") else {
        return false;
    };
    let command = Path::new(&root).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let query = r#"
        $ErrorActionPreference = 'Stop'
        $writers = Get-Process | Where-Object {
            $_.ProcessName -match '^(AfterFX|aerender.*|operation-worker)$'
        }
        if ($writers) { exit 1 }
        exit 0
    "#;
    command.is_absolute()
        && Command::new(command)
            .args(["-NoProfile", "-NonInteractive", "-Command", query])
            .creation_flags(0x0800_0000)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
}

#[cfg(not(any(target_os = "macos", windows)))]
fn stopped() -> bool {
    false
}

/// Only the installed, OS-verified updater supplies the publisher pin.
/// The same authority must own the current panel, worker and the candidate.
pub fn apply_reserved(
    root: &Path,
    legacy: Option<(&Path, &str)>,
) -> io::Result<Option<Installation>> {
    let target = Target::current()?;
    if !stopped() {
        return Err(io::Error::new(
            io::ErrorKind::WouldBlock,
            "Save your work and close AE and all workspace writers before updating.",
        ));
    }
    ty_plus_workspace::checked_file(root, Path::new("activation.json"))?;
    let updater = std::env::current_exe()?;
    let publisher = signature::verify(target, &updater, root)?;
    let mut store = match legacy {
        Some((source, version)) => Store::open(root, source, version, target)?,
        None => Store::fresh(root, target)?,
    };
    store.apply_pending(&publisher, stopped)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_process_inventory_and_running_hosts_cannot_authorize_switching() {
        for process in [
            "Adobe After Effects 2027",
            "After Effects",
            "aerendercore",
            "operation-worker",
        ] {
            let list = format!("/bin/launchd\n/path with spaces/{process}\n/usr/bin/something");
            assert!(!process_list_is_quiet(list.as_bytes()));
        }
        assert!(!process_list_is_quiet(b""));
        assert!(!process_list_is_quiet(&[255]));
        assert!(process_list_is_quiet(
            b"/bin/launchd\n/Applications/ty-plus-updater"
        ));
    }
}
