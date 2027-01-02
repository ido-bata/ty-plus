//! Attachment to one committed distribution and data pair.
//! The updater owns the exclusive side of update.lock. Opening a panel must
//! never run installation recovery or make a pending trial writable.
use crate::{
    files::{file, invalid, metadata, root},
    subscription::{Channel, Subscription},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, Read},
    path::{Path, PathBuf},
};

const MAC: &str = "TyPlus.bundle/Contents/MacOS/TyPlus";
const WINDOWS: &str = "TyPlus.aex";
mod lease;
mod startup;
pub use lease::UpdateLease;
pub use startup::incomplete_start;

#[derive(Debug)]
pub struct Running {
    store: PathBuf,
    workspace: PathBuf,
    resources: PathBuf,
    state: Value,
    release: Value,
    default: Channel,
    _lease: UpdateLease,
}

fn read(folder: &Path, name: &str) -> io::Result<Value> {
    let mut bytes = Vec::new();
    File::open(file(folder, Path::new(name))?)?
        .take(1_048_577)
        .read_to_end(&mut bytes)?;
    if bytes.len() > 1_048_576 {
        return Err(invalid(name));
    }
    serde_json::from_slice(&bytes).map_err(|_| invalid(name))
}

fn verify_image(distribution: &Path, release: &Value) -> io::Result<()> {
    let relative = if release["platform"] == "macos" {
        MAC
    } else {
        WINDOWS
    };
    let image = file(distribution, Path::new(relative))?;
    let mut hash = Sha256::new();
    io::copy(&mut File::open(image)?, &mut hash)?;
    if release["plugin"] != format!("{:x}", hash.finalize()) {
        return Err(invalid("changed plugin image"));
    }
    Ok(())
}

fn channel(release: &str, product: &str) -> io::Result<Channel> {
    if release == product {
        return Ok(Channel::Stable);
    }
    let (name, n) = release
        .strip_prefix(product)
        .and_then(|suffix| suffix.strip_prefix('-'))
        .and_then(|suffix| suffix.split_once('.'))
        .ok_or_else(|| invalid("release version"))?;
    if !n
        .parse::<u64>()
        .is_ok_and(|v| v.to_string() == n && v < 1 << 53)
    {
        return Err(invalid("release sequence"));
    }
    match name {
        "beta" => Ok(Channel::Beta),
        "insider" => Ok(Channel::Insider),
        _ => Err(invalid("release channel")),
    }
}

impl Running {
    /// The caller supplies the **loaded plugin's** image, never the host executable,
    /// a workspace preference, a test marker or a path from a download.
    pub fn attach(image: &Path, product: &str) -> io::Result<Self> {
        Self::attach_inner(image, product, false).map(|(running, _)| running)
    }

    fn attach_inner(image: &Path, product: &str, panel: bool) -> io::Result<(Self, bool)> {
        let (relative, platform) = if image.ends_with(MAC) {
            (MAC, "macos")
        } else if image.ends_with(WINDOWS) {
            (WINDOWS, "windows")
        } else {
            return Err(invalid("plugin image"));
        };
        let distribution = image
            .ancestors()
            .nth(Path::new(relative).components().count())
            .filter(|p| p.ends_with("distribution"))
            .ok_or_else(|| invalid("distribution"))?;
        let slot = distribution.parent().ok_or_else(|| invalid("generation"))?;
        let store = root(slot.parent().ok_or_else(|| invalid("store"))?)?;
        let lease = UpdateLease::shared(File::open(file(&store, Path::new("update.lock"))?)?)?;
        let state = read(&store, "activation.json")?;
        let active = state["active"]
            .as_str()
            .filter(|s| {
                s.starts_with("slot-")
                    && s.len() > 5
                    && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
            .ok_or_else(|| invalid("active generation"))?;
        if state["source"]["platform"] != platform
            || state.get("trial") != Some(&Value::Null)
            || state.get("prior").is_some()
            || state.get("previous").is_none()
            || root(slot)? != store.join(active)
            || root(distribution)? != store.join(active).join("distribution")
        {
            return Err(invalid("active distribution"));
        }
        let first = state["verifyStartup"] == true && startup::begin(&store.join(active), panel)?;
        let release = read(distribution, "native.json")?;
        if release.as_object().is_none_or(|fields| fields.len() != 7)
            || release["format"] != "ty-plus.native/1"
            || release["platform"] != platform
            || release["profile"] != "release"
            || release["e2e"] != false
            || !release["worker"]
                .as_str()
                .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err(invalid("installed image"));
        }
        verify_image(distribution, &release)?;
        let default = channel(
            release["releaseVersion"]
                .as_str()
                .ok_or_else(|| invalid("version"))?,
            product,
        )?;
        let workspace = store.join(active).join("ty-plus");
        let mut resources = store.join(active).join("distribution");
        if platform == "macos" {
            resources.push("TyPlus.bundle/Contents/Resources");
        }
        let running = Self {
            store,
            workspace,
            resources,
            state,
            release,
            default,
            _lease: lease,
        };
        running.workspace()?;
        Ok((running, first))
    }

    /// Keep the lease alive for the entire user session, including background work.
    pub fn workspace(&self) -> io::Result<&Path> {
        let slot = self
            .workspace
            .parent()
            .ok_or_else(|| invalid("generation"))?;
        if read(&self.store, "activation.json")? != self.state
            || root(slot)? != slot
            || root(&self.workspace)? != self.workspace
            || read(&slot.join("distribution"), "native.json")? != self.release
            || root(&self.resources)? != self.resources
        {
            return Err(invalid("changed generation"));
        }
        match metadata(&self.workspace.join(".ty-plus-test-copy")) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(&self.workspace),
            _ => Err(invalid("test workspace in installed product")),
        }
    }

    pub fn resources(&self) -> &Path {
        &self.resources
    }

    pub fn worker_digest(&self) -> &str {
        self.release["worker"].as_str().expect("verified worker")
    }

    /// Hash the loaded distribution again immediately before supplying a worker.
    pub fn verify_worker(&self, resources: &Path, digest: &str) -> io::Result<()> {
        let slot = self
            .workspace()?
            .parent()
            .ok_or_else(|| invalid("generation"))?;
        if resources != self.resources || !self.worker_digest().eq_ignore_ascii_case(digest) {
            return Err(invalid("worker generation"));
        }
        verify_image(&slot.join("distribution"), &self.release)
    }

    pub fn version(&self) -> &str {
        self.release["releaseVersion"]
            .as_str()
            .expect("verified version")
    }

    pub fn default_channel(&self) -> Channel {
        self.default
    }

    pub fn subscription(&self) -> io::Result<Channel> {
        Ok(Subscription::read(self.workspace()?)?
            .current
            .unwrap_or(self.default))
    }

    /// Check settings before the first network call and again after it returns.
    /// The delivery policy supplies the candidate. It remains private until approval.
    pub fn check<T>(
        &self,
        select: impl FnOnce(Channel, &str) -> io::Result<Option<T>>,
    ) -> io::Result<Option<Offer<'_, T>>> {
        let channel = self.subscription()?;
        let candidate = select(channel, self.version())?;
        if self.subscription()? != channel {
            return Err(invalid("changed subscription"));
        }
        Ok(candidate.map(|candidate| Offer {
            running: self,
            channel,
            candidate,
        }))
    }
}

/// Non-cloneable, tied to the loaded plugin and consumed on approval.
pub struct Offer<'a, T> {
    running: &'a Running,
    channel: Channel,
    candidate: T,
}

impl<T> Offer<'_, T> {
    pub fn candidate(&self) -> &T {
        &self.candidate
    }

    pub fn approve<U>(
        self,
        current: &Running,
        stage: impl FnOnce(T) -> io::Result<U>,
    ) -> io::Result<U> {
        let valid = || {
            if !std::ptr::eq(current, self.running) || current.subscription()? != self.channel {
                return Err(invalid("expired update"));
            }
            Ok(())
        };
        valid()?;
        let staged = stage(self.candidate)?;
        valid()?;
        Ok(staged)
    }
}

#[cfg(test)]
mod tests;

#[cfg(windows)]
pub mod authenticode;
