//! Installed product inputs. All contact is explicit and runs on the storage
//! thread. The panel has no installation, rollback or process shutdown command.
use crate::{
    selected_root,
    worker::releases,
    workspace::{running, Channel, Running},
    Failed,
};
use std::{io, path::Path};
pub use ty_plus_delivery::Review;
use ty_plus_delivery::{Candidate, Target};

pub enum Action<'a> {
    Check(Channel),
    Reserve(Box<Review<'a>>),
}

pub struct Report<'a> {
    pub offer: Option<Box<Review<'a>>>,
    pub message: String,
}

fn target() -> Result<Target, Failed> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Ok(Target::MacArm64),
        ("macos", "x86_64") => Ok(Target::MacX64),
        ("windows", "x86_64") => Ok(Target::WindowsX64),
        _ => Err(Failed::Unchanged(
            "Updates are unavailable on this system.".into(),
        )),
    }
}

fn failure(error: io::Error) -> Failed {
    if error.kind() == io::ErrorKind::Interrupted {
        Failed::Unknown(error.to_string())
    } else {
        Failed::Unchanged(format!("Cannot prepare an update. {error}"))
    }
}

impl<'a> Action<'a> {
    pub fn run(self, root: &Path, active: impl Fn() -> bool) -> Result<Report<'a>, Failed> {
        if !cfg!(feature = "installed") || !active() {
            return Err(Failed::Expired);
        }
        selected_root(root)?;
        let current = running()?;
        self.dispatch(current, target()?, &active, |asset| {
            releases::fetch(current, asset, &active)
        })
    }

    fn dispatch(
        self,
        current: &'a Running,
        target: Target,
        active: &dyn Fn() -> bool,
        fetch: impl Fn(Option<&Candidate>) -> io::Result<Vec<u8>>,
    ) -> Result<Report<'a>, Failed> {
        if !active() {
            return Err(Failed::Expired);
        }
        let load = || -> io::Result<serde_json::Value> {
            let bytes = fetch(None)?;
            serde_json::from_slice(&bytes).map_err(|_| io::Error::other("Invalid release listing."))
        };
        match self {
            Self::Check(expected) => {
                if current.subscription().map_err(failure)? != expected {
                    return Err(Failed::Changed);
                }
                let offer = Review::check(current, target, load)
                    .map_err(failure)?
                    .map(Box::new);
                if !active() {
                    return Err(Failed::Expired);
                }
                if current.subscription().map_err(failure)? != expected {
                    return Err(Failed::Changed);
                }
                let message = if offer.is_some() {
                    "Review the proposed update before downloading."
                } else {
                    "No newer native release on this channel."
                };
                Ok(Report {
                    offer,
                    message: message.into(),
                })
            }
            Self::Reserve(review) => {
                if review.candidate().target() != target {
                    return Err(Failed::Changed);
                }
                let version = review.candidate().version().to_string();
                review
                    .reserve(current, active, load, |candidate| fetch(Some(candidate)))
                    .map_err(failure)?;
                Ok(Report{offer:None,message:format!("Version {version} reserved. Save your work and close AE before running the updater. Installation and signature checks are pending.")})
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sha2::{Digest, Sha256};
    use std::{cell::RefCell, fs, process::Command};

    #[test]
    fn product_input_rechecks_the_approval_and_waits_for_the_separate_fetch_process() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let slot = root.join("slot-current");
        let distribution = slot.join("distribution");
        fs::create_dir_all(&distribution).unwrap();
        let workspace = ty_plus_workspace::migration::create(&slot).unwrap();
        let image = distribution.join("TyPlus.aex");
        fs::write(&image, b"fixture plugin").unwrap();
        let manifest = json!({
            "format":"ty-plus.native/1","releaseVersion":"0.15.0","platform":"windows",
            "profile":"release","e2e":false,
            "plugin":format!("{:x}",Sha256::digest(b"fixture plugin")),"worker":"ab".repeat(32)
        });
        fs::write(distribution.join("native.json"), manifest.to_string()).unwrap();
        let activation = json!({
            "source":{"platform":"windows","root":null,"version":"0.0.0"},
            "active":"slot-current","previous":null,"trial":null
        })
        .to_string();
        fs::write(root.join("activation.json"), &activation).unwrap();
        fs::write(root.join("update.lock"), []).unwrap();
        let installed = Running::attach(&image, "0.15.0").unwrap();
        let active = || installed.workspace().is_ok_and(|path| path == workspace);
        let calls = RefCell::new(Vec::new());
        let request = |asset: Option<&Candidate>| {
            calls.borrow_mut().push(asset.is_some());
            let mut child = Command::new("bun");
            child
                .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/release-response.ts"))
                .current_dir(&root);
            releases::controlled(child, asset, &active)
        };
        let target = Target::WindowsX64;
        assert!(Action::Check(Channel::Beta)
            .dispatch(&installed, target, &active, request)
            .is_err());
        assert!(calls.borrow().is_empty());
        let first = Action::Check(Channel::Stable)
            .dispatch(&installed, target, &active, request)
            .unwrap();
        assert_eq!(calls.borrow().as_slice(), [false]);
        assert!(!root.join("pending-update").exists());
        let offer = first.offer.unwrap();
        assert_eq!(offer.candidate().version().to_string(), "0.16.0");
        let done = Action::Reserve(offer)
            .dispatch(&installed, target, &active, request)
            .unwrap();
        assert!(done.offer.is_none());
        assert_eq!(calls.borrow().as_slice(), [false, false, true]);
        assert_eq!(
            fs::read(root.join("pending-update/archive.zip")).unwrap(),
            b"fixture delivery"
        );
        assert_eq!(
            fs::read_to_string(root.join("activation.json")).unwrap(),
            activation
        );
        assert_eq!(installed.workspace().unwrap(), workspace);
    }
}
