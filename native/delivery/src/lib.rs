//! Native distribution policy. The caller supplies the official GitHub release response.
mod binary;
#[cfg(test)]
mod diagnostics;
#[cfg(test)]
mod fixtures;
#[cfg(test)]
#[path = "../../panel/src/probe/observation.rs"]
mod observation;
mod package;
#[cfg(test)]
mod package_tests;
mod release;
mod signature;
mod store;
#[path = "store/updater.rs"]
mod updater;
pub use release::{Candidate, Target};
pub use store::{Installation, Review, Store, Update};
pub use updater::apply_reserved;

use sha2::{Digest, Sha256};
use std::io;

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn invalid(reason: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("Check native update {reason}."),
    )
}
