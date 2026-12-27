//! Reserve a single approved archive while AE holds its shared lease. Only an
//! exclusive Store can claim it, after the launcher has verified writer shutdown.
use super::{
    digest, invalid, metadata, package, read, signature, Candidate, Installation, Store, Target,
};
use serde_json::{json, Value};
use std::{
    fs::File,
    io::{self, Read, Write},
    path::Path,
};
use ty_plus_workspace::{
    checked_file,
    generation::{Offer, Running},
    presets::with_snapshot,
    publish_directory,
    subscription::Subscription,
};

const PENDING: &str = "pending-update";
const RECEIPT: &str = "reservation.json";
const ARCHIVE: &str = "archive.zip";
const LIMIT: u64 = 256 << 20;

/// Session-bound and consumed on approval. A visible offer is not a write grant.
pub struct Review<'a> {
    offer: Offer<'a, Candidate>,
    binding: Value,
}

fn context(workspace: &Path, version: &str, channel: &str, target: Target) -> io::Result<Value> {
    if Subscription::read(workspace)?
        .current
        .is_some_and(|choice| choice.key() != channel)
    {
        return Err(invalid("changed subscription"));
    }
    let slot = workspace
        .parent()
        .ok_or_else(|| invalid("installed generation"))?;
    let manifest = read(&checked_file(slot, Path::new("distribution/native.json"))?)?;
    if manifest["releaseVersion"] != version || manifest["platform"] != target.platform() {
        return Err(invalid("installed version or platform"));
    }
    Ok(json!({
        "format":"ty-plus.reservation/1",
        "current":version,
        "workspace":digest(workspace.as_os_str().as_encoded_bytes()),
        "generation":digest(&serde_json::to_vec(&manifest)?),
        "channel":channel,
        "target":match target {
            Target::MacArm64=>"macos-arm64",
            Target::MacX64=>"macos-x64",
            Target::WindowsX64=>"windows-x64"
        },
    }))
}

fn binding(running: &Running, target: Target) -> io::Result<Value> {
    context(
        running.workspace()?,
        running.version(),
        running.subscription()?.key(),
        target,
    )
}

fn receipt(binding: &Value, candidate: &Candidate) -> Value {
    json!({
        "source":binding,
        "version":candidate.version().to_string(),
        "url":candidate.url(),
        "sha256":candidate.sha256(),
    })
}

fn pending(root: &Path) -> io::Result<bool> {
    match metadata(&root.join(PENDING)) {
        Ok(info) if info.is_dir() => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        _ => Err(invalid("reservation folder")),
    }
}

fn archive(folder: &Path, candidate: &Candidate) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(checked_file(folder, Path::new(ARCHIVE))?)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)?;
    if bytes.is_empty() || bytes.len() as u64 > LIMIT || digest(&bytes) != candidate.sha256() {
        return Err(invalid("archive digest or size"));
    }
    Ok(bytes)
}

fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = File::create_new(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn store_root(running: &Running) -> io::Result<&Path> {
    running
        .workspace()?
        .parent()
        .and_then(Path::parent)
        .ok_or_else(|| invalid("store root"))
}

impl<'a> Review<'a> {
    pub fn check(
        running: &'a Running,
        target: Target,
        releases: impl FnOnce() -> io::Result<Value>,
    ) -> io::Result<Option<Self>> {
        let before = binding(running, target)?;
        if pending(store_root(running)?)? {
            return Err(invalid(
                "already reserved; close AE and run the updater first",
            ));
        }
        let offer = running.check(|channel, version| {
            Candidate::latest(&releases()?, channel.key(), version, target)
        })?;
        if before != binding(running, target)? {
            return Err(invalid("changed installation"));
        }
        Ok(offer.map(|offer| Self {
            offer,
            binding: before,
        }))
    }

    pub fn candidate(&self) -> &Candidate {
        self.offer.candidate()
    }

    pub fn channel(&self) -> &str {
        self.binding["channel"]
            .as_str()
            .expect("checked subscription")
    }

    /// Re-read the public listing after approval. A substituted asset, another
    /// version or a different subscription requires a new user decision.
    pub fn reserve(
        self,
        current: &Running,
        active: impl Fn() -> bool,
        releases: impl FnOnce() -> io::Result<Value>,
        download: impl FnOnce(&Candidate) -> io::Result<Vec<u8>>,
    ) -> io::Result<()> {
        let target = self.candidate().target();
        let root = store_root(current)?;
        let expected = receipt(&self.binding, self.candidate());
        let valid = || {
            if !active() || binding(current, target)? != self.binding || pending(root)? {
                return Err(invalid("expired or duplicate reservation"));
            }
            Ok(())
        };
        valid()?;
        let stage = self.offer.approve(current, |approved| {
            let latest = Candidate::latest(
                &releases()?,
                current.subscription()?.key(),
                current.version(),
                target,
            )?
            .ok_or_else(|| invalid("withdrawn release"))?;
            valid()?;
            if receipt(&self.binding, &latest) != expected {
                return Err(invalid("changed release; check again"));
            }
            let bytes = download(&approved)?;
            valid()?;
            if bytes.is_empty() || bytes.len() as u64 > LIMIT || digest(&bytes) != approved.sha256()
            {
                return Err(invalid("download digest or size"));
            }
            let stage = tempfile::Builder::new()
                .prefix("preparing-")
                .tempdir_in(root)?;
            write(&stage.path().join(ARCHIVE), &bytes)?;
            drop(bytes);
            drop(archive(stage.path(), &approved)?);
            write(&stage.path().join(RECEIPT), &serde_json::to_vec(&expected)?)?;
            if read(&stage.path().join(RECEIPT))? != expected {
                return Err(invalid("reservation readback"));
            }
            Ok(stage)
        })?;
        let mut published = false;
        let result = with_snapshot(current.workspace()?, || {
            valid()?;
            publish_directory(stage.path(), &root.join(PENDING))?;
            published = true;
            Ok(())
        });
        match result {
            Err(_) if published => Err(io::Error::new(
                io::ErrorKind::Interrupted,
                "Update reserved. Verify its status before retrying.",
            )),
            other => other?,
        }
    }
}

impl Store {
    /// The launcher supplies the trusted installed publisher and an independent
    /// shutdown check. Never infer that AE has exited from a missing process ID.
    pub fn resume_reserved(
        &mut self,
        publisher: &str,
        stopped: impl Fn() -> bool,
        releases: impl FnOnce() -> io::Result<Value>,
        check: impl FnOnce(&Installation) -> io::Result<()>,
    ) -> io::Result<Option<Installation>> {
        let target = self.target;
        self.resume_with(publisher, stopped, releases, signature::verify, |trial| {
            super::launch::request(trial, target, publisher, super::launch::Request::Trial)?;
            check(trial)
        })
    }

    /// The standalone updater calls this after the operator has closed AE.
    /// Contact the release feed only through the current verified worker.
    pub fn apply_pending(
        &mut self,
        publisher: &str,
        stopped: impl Fn() -> bool,
    ) -> io::Result<Option<Installation>> {
        if !pending(&self.root)? {
            return Ok(None);
        }
        let current = self.current()?;
        let target = self.target;
        self.resume_reserved(
            publisher,
            stopped,
            || super::launch::request(&current, target, publisher, super::launch::Request::Feed),
            |_| Ok(()),
        )
    }

    pub(super) fn resume_with(
        &mut self,
        publisher: &str,
        stopped: impl Fn() -> bool,
        releases: impl FnOnce() -> io::Result<Value>,
        inspect: package::Verify,
        check: impl FnOnce(&Installation) -> io::Result<()>,
    ) -> io::Result<Option<Installation>> {
        if !pending(&self.root)? {
            return Ok(None);
        }
        let quiet = || {
            if !stopped() {
                return Err(io::Error::new(
                    io::ErrorKind::WouldBlock,
                    "Close AE and all workspace writers first.",
                ));
            }
            Ok(())
        };
        quiet().inspect_err(|_| {
            let _ = self.report("busy");
        })?;
        let folder = self.root.join(PENDING);
        let saved = checked_file(&folder, Path::new(RECEIPT))
            .and_then(|path| read(&path))
            .inspect_err(|_| {
                let _ = self.report("invalid");
            })?;
        let installed = self.current()?;
        let idle = || {
            with_snapshot(&installed.workspace, || ()).map_err(|_| {
                let _ = self.report("busy");
                io::Error::new(
                    io::ErrorKind::WouldBlock,
                    "Close all workspace writers first.",
                )
            })
        };
        idle()?;
        let source = context(
            &installed.workspace,
            &installed.version,
            &self.subscription()?,
            self.target,
        )?;
        // Keep the original bytes for diagnosis. Claim before any trial so
        // process death or a rollback cannot replay the same approval.
        let claim = || -> io::Result<()> {
            let retained = tempfile::Builder::new()
                .prefix("attempt-")
                .tempdir_in(&self.root)?;
            publish_directory(&folder, &retained.path().join(PENDING))?;
            let _ = retained.keep();
            Ok(())
        };
        if saved["source"] != source {
            claim()?;
            self.report("expired")?;
            return Err(invalid("expired installation or subscription"));
        }
        let releases = releases().inspect_err(|_| {
            let _ = self.report("offline");
        })?;
        let selected = self.check_updates(&releases)?;
        quiet()?;
        let Some(update) = selected.filter(|u| receipt(&source, u.candidate()) == saved) else {
            claim()?;
            self.report("expired")?;
            return Err(invalid("candidate changed; check again"));
        };
        let bytes = archive(&folder, update.candidate());
        quiet()?;
        if read(&checked_file(&folder, Path::new(RECEIPT))?)? != saved {
            return Err(invalid("changed reservation"));
        }
        if self.current()? != installed
            || context(
                &installed.workspace,
                &installed.version,
                &self.subscription()?,
                self.target,
            )? != source
        {
            claim()?;
            self.report("expired")?;
            return Err(invalid("selection changed during release check"));
        }
        idle()?;
        claim()?;
        self.report("claimed")?;
        let bytes = bytes.inspect_err(|_| {
            let _ = self.report("invalid");
        })?;
        let result = self.attempt_checked(
            &update,
            &bytes,
            publisher,
            inspect,
            |trial| {
                quiet()?;
                check(trial)?;
                quiet()
            },
            quiet,
        );
        if result.is_err() && read(&self.root.join("last-update.json"))?["result"] == "claimed" {
            self.report("invalid")?;
        }
        result.map(Some)
    }
}

#[cfg(test)]
#[path = "reservation_tests.rs"]
mod tests;
