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
    Confirm(Box<Review<'a>>),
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
    match error.kind() {
        io::ErrorKind::Interrupted => Failed::Unknown(error.to_string()),
        io::ErrorKind::AlreadyExists => Failed::Unchanged(error.to_string()),
        _ => Failed::Unchanged(format!("Cannot prepare an update. {error}")),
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
                let message = match offer.as_deref() {
                    Some(Review::Download(_)) => "Review the proposed update before downloading.",
                    Some(Review::Quarantine(_)) => "The reservation is damaged or out of date. No download or installation started.",
                    None => "No newer native release on this channel.",
                };
                Ok(Report {
                    offer,
                    message: message.into(),
                })
            }
            Self::Confirm(review) => match *review {
                Review::Download(offer) if offer.candidate().target() == target => {
                    let version = offer.candidate().version().to_string();
                    offer
                        .reserve(current, active, load, |candidate| fetch(Some(candidate)))
                        .map_err(failure)?;
                    Ok(Report {
                        offer: None,
                        message: format!("Version {version} reserved. Save your work and close AE before running the updater. Installation and signature checks are pending."),
                    })
                }
                Review::Quarantine(invalid) if invalid.target() == target => {
                    invalid.confirm(current, active).map_err(failure)?;
                    Ok(Report {
                        offer: None,
                        message: "Reservation set aside. Use Check now to review a new download."
                            .into(),
                    })
                }
                _ => Err(Failed::Changed),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::installed::fixture;
    use std::{cell::RefCell, fs, process::Command};

    #[test]
    fn product_input_rechecks_the_approval_and_waits_for_the_separate_fetch_process() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let (_, installed) = fixture(&root, None);
        let workspace = root.join("slot-current/ty-plus");
        let activation = fs::read_to_string(root.join("activation.json")).unwrap();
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
        let Review::Download(download) = offer.as_ref() else {
            panic!("expected download");
        };
        assert_eq!(download.candidate().version().to_string(), "0.16.0");
        let done = Action::Confirm(offer)
            .dispatch(&installed, target, &active, request)
            .unwrap();
        assert!(done.offer.is_none());
        assert_eq!(calls.borrow().as_slice(), [false, false, true]);
        assert_eq!(
            fs::read(root.join("pending-update/archive.zip")).unwrap(),
            b"fixture delivery"
        );
        let check =
            || Action::Check(Channel::Stable).dispatch(&installed, target, &active, request);
        assert!(matches!(
            check(),
            Err(Failed::Unchanged(message)) if message.contains("already reserved")
        ));
        let path = root.join("pending-update/reservation.json");
        fs::write(&path, b"{").unwrap();
        let damaged = check().unwrap();
        assert!(damaged.message.contains("damaged"));
        assert!(matches!(
            damaged.offer.as_deref(),
            Some(Review::Quarantine(_))
        ));
        drop(damaged);
        assert_eq!(fs::read(&path).unwrap(), b"{");
        let repair = check().unwrap().offer.unwrap();
        let cleared = Action::Confirm(repair)
            .dispatch(&installed, target, &active, request)
            .unwrap();
        assert!(cleared.offer.is_none());
        assert!(cleared.message.contains("Check now"));
        assert_eq!(calls.borrow().as_slice(), [false, false, true]);
        assert!(!root.join("pending-update").exists());
        let fresh = check().unwrap().offer.unwrap();
        assert!(matches!(fresh.as_ref(), Review::Download(_)));
        assert!(!root.join("pending-update").exists());
        let reserved = Action::Confirm(fresh)
            .dispatch(&installed, target, &active, request)
            .unwrap();
        assert!(reserved.message.contains("reserved"));
        assert_eq!(
            calls.borrow().as_slice(),
            [false, false, true, false, false, true]
        );
        assert!(path.is_file());
        assert_eq!(
            fs::read_to_string(root.join("activation.json")).unwrap(),
            activation
        );
        assert_eq!(installed.workspace().unwrap(), workspace);
    }
}
