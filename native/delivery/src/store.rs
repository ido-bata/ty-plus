//! Keep the executable and its private data copy in one generation. Only the activation
//! record is replaced. The caller must stop AE and all data writers before switching.
use crate::{digest, invalid, package, release, signature, Candidate, Target};
use serde_json::{json, Value};
mod activation;
mod launch;
mod reservation;
pub use reservation::Review;
#[cfg(test)]
#[path = "trial.rs"]
mod trial;
use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
    thread,
    time::Duration,
};

const LEGACY: &str = "cep";
const STATE: &str = "activation.json";

#[derive(Debug, PartialEq, Eq)]
pub struct Installation {
    /// None means use the existing CEP installation with its original data.
    pub distribution: Option<PathBuf>,
    pub workspace: PathBuf,
    pub version: String,
}

#[derive(Debug, PartialEq, Eq)]
struct Selection {
    root: PathBuf,
    current: Option<Installation>,
    channel: String,
    target: Target,
}

/// An approved candidate cannot be retargeted to another workspace or subscription.
#[derive(Debug)]
pub struct Update {
    selection: Selection,
    candidate: Candidate,
}

impl Update {
    pub fn candidate(&self) -> &Candidate {
        &self.candidate
    }

    pub fn subscription(&self) -> &str {
        &self.selection.channel
    }
}

pub struct Store {
    root: PathBuf,
    original: Option<PathBuf>,
    version: String,
    target: Target,
    _lock: File,
}

fn metadata(path: &Path) -> io::Result<fs::Metadata> {
    let info = path.symlink_metadata()?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if info.file_attributes() & 0x400 != 0 {
            return Err(invalid("reparse point"));
        }
    }
    if !info.is_dir() && !info.is_file() {
        return Err(invalid("link or special file"));
    }
    Ok(info)
}

fn folder(path: &Path) -> io::Result<PathBuf> {
    if !path.is_absolute() || !metadata(path)?.is_dir() {
        return Err(invalid("directory"));
    }
    path.canonicalize()
}

fn read(path: &Path) -> io::Result<Value> {
    let info = metadata(path)?;
    if !info.is_file() || info.len() > 1024 * 1024 {
        return Err(invalid("state file"));
    }
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}

fn settings(current: &Installation) -> io::Result<Value> {
    if folder(&current.workspace)? != current.workspace {
        return Err(invalid("workspace location"));
    }
    let load = || {
        let folder = folder(&current.workspace.join("settings"))?;
        read(&folder.join("app.json"))
    };
    match load() {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(json!({})),
        Err(_) => Err(invalid("workspace settings")),
        Ok(value) => Ok(value),
    }
}

fn initialize(stage: &Path) -> io::Result<()> {
    let workspace = stage.join("ty-plus");
    fs::create_dir(&workspace)?;
    for kind in ["presets", "groups", "widgets"] {
        let path = workspace.join(kind);
        fs::create_dir(&path)?;
        let mut file = File::create_new(path.join(format!("{kind}.json")))?;
        file.write_all(json!({"version":1, (kind):[]}).to_string().as_bytes())?;
        file.sync_all()?;
    }
    fs::create_dir(workspace.join("workspaces"))?;
    fs::create_dir(workspace.join("settings"))?;
    fs::write(workspace.join("settings/app.json"), b"{}")
}

/// flock(LOCK_NB) can report EWOULDBLOCK on macOS while the lock is actually
/// free; retry briefly so genuine contention still fails fast.
fn try_lock_exclusive(file: &File) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match fs2::FileExt::try_lock_exclusive(file) {
            Err(error)
                if error.kind() == io::ErrorKind::WouldBlock && attempt < 4 =>
            {
                attempt += 1;
                thread::sleep(Duration::from_millis(10));
            }
            result => return result,
        }
    }
}

impl Store {
    /// For a machine without CEP. An empty store has no current installation.
    pub fn fresh(root: &Path, target: Target) -> io::Result<Self> {
        Self::acquire(folder(root)?, None, "0.0.0", target)
    }

    /// Open a private native root outside every workspace. Unconfirmed installs are
    /// discarded logically even after process death. Their files remain for diagnosis.
    pub fn open(root: &Path, original: &Path, version: &str, target: Target) -> io::Result<Self> {
        let root = folder(root)?;
        let original = folder(original)?;
        if root.starts_with(&original) || original.starts_with(&root) {
            return Err(invalid("overlapping roots"));
        }
        Self::acquire(root, Some(original), version, target)
    }

    fn acquire(
        root: PathBuf,
        original: Option<PathBuf>,
        version: &str,
        target: Target,
    ) -> io::Result<Self> {
        let lease = root.join("update.lock");
        let lock = match File::create_new(&lease) {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists && metadata(&lease)?.is_file() => {
                File::options().read(true).write(true).open(&lease)?
            }
            Err(e) => return Err(e),
        };
        try_lock_exclusive(&lock)?;
        let store = Store {
            root,
            original,
            version: version.into(),
            target,
            _lock: lock,
        };
        let mut state = match read(&store.root.join(STATE)) {
            Ok(doc) => doc,
            Err(e)
                if e.kind() == io::ErrorKind::NotFound
                    && fs::read_dir(&store.root)?.count() == 1 =>
            {
                let initial = json!({"source":store.source(), "active":store.original.as_ref().map(|_| LEGACY), "previous":null, "trial":null});
                store.write(&initial)?;
                initial
            }
            Err(e) => return Err(e),
        };
        if state["source"] != store.source()
            || ["active", "previous", "trial"]
                .iter()
                .any(|field| state.get(*field).is_none())
            || state["active"].is_null() && store.original.is_some()
        {
            return Err(invalid("activation source"));
        }
        if !state["trial"].is_null() {
            if let Some(prior) = state.get("prior") {
                if state["active"] != state["trial"]
                    || prior["active"] != state["previous"]
                    || prior["source"] != store.source()
                    || prior.get("trial") != Some(&Value::Null)
                    || prior.get("previous").is_none()
                    || prior.get("prior").is_some()
                {
                    return Err(invalid("recovery pair"));
                }
                state = prior.clone();
            }
            if !state["active"].is_null() {
                store.resolve(&state["active"])?;
            }
            state["trial"] = Value::Null;
            store.write(&state)?;
            store.report("interrupted")?;
        }
        if state["verifyStartup"] == true {
            let slot = store.slot(
                state["active"]
                    .as_str()
                    .ok_or_else(|| invalid("active slot"))?,
            )?;
            if ty_plus_workspace::generation::incomplete_start(&slot)? {
                if !state["previous"].is_null() {
                    store.resolve(&state["previous"])?;
                } else if store.original.is_some() {
                    return Err(invalid("startup recovery"));
                }
                state["active"] = state["previous"].take();
                state.as_object_mut().unwrap().remove("verifyStartup");
                store.write(&state)?;
                store.report("startup-failed")?;
            }
        }
        Ok(store)
    }

    fn source(&self) -> Value {
        json!({"platform":self.target.platform(), "version":self.version,
               "root":self.original.as_ref().map(|root| digest(root.as_os_str().as_encoded_bytes()))})
    }

    fn write(&self, state: &Value) -> io::Result<()> {
        self.write_json(STATE, state)
    }

    fn report(&self, result: &str) -> io::Result<()> {
        let active = read(&self.root.join(STATE))?["active"].clone();
        self.write_json(
            "last-update.json",
            &json!({"active":active, "result":result}),
        )
    }

    fn write_json(&self, name: &str, state: &Value) -> io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(&self.root)?;
        file.write_all(state.to_string().as_bytes())?;
        file.as_file().sync_all()?;
        file.persist(self.root.join(name)).map_err(|e| e.error)?;
        Ok(())
    }

    fn slot(&self, slot: &str) -> io::Result<PathBuf> {
        if !slot.starts_with("slot-")
            || slot.len() <= 5
            || !slot.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err(invalid("generation path"));
        }
        folder(&self.root.join(slot))
    }

    fn resolve(&self, key: &Value) -> io::Result<Installation> {
        if key == LEGACY {
            return Ok(Installation {
                distribution: None,
                workspace: self.original.clone().ok_or_else(|| invalid("CEP root"))?,
                version: self.version.clone(),
            });
        }
        let slot = key.as_str().ok_or_else(|| invalid("generation"))?;
        let root = self.slot(slot)?;
        let distribution = folder(&root.join("distribution"))?;
        let doc = read(&distribution.join("native.json"))?;
        let version = doc["releaseVersion"]
            .as_str()
            .ok_or_else(|| invalid("stored version"))?;
        Ok(Installation {
            distribution: Some(distribution),
            workspace: folder(&root.join("ty-plus"))?,
            version: version.into(),
        })
    }

    pub fn current(&self) -> io::Result<Installation> {
        self.resolve(&read(&self.root.join(STATE))?["active"])
    }

    pub fn rollback(&mut self) -> io::Result<Installation> {
        let before = read(&self.root.join(STATE))?;
        if before.get("trial") != Some(&Value::Null) || before["source"] != self.source() {
            return Err(invalid("unconfirmed rollback source"));
        }
        let current = self.resolve(&before["active"])?;
        let old = self.resolve(&before["previous"])?;
        let mut state = before.clone();
        state["active"] = state["previous"].take();
        state.as_object_mut().unwrap().remove("verifyStartup");
        let result = ty_plus_workspace::presets::with_snapshot(&current.workspace, || {
            if read(&self.root.join(STATE))? != before {
                return Err(invalid("changed rollback source"));
            }
            self.write(&state)
        });
        if let Err(error) = result.and_then(|result| result) {
            if read(&self.root.join(STATE))? == state {
                self.write(&before)?;
            }
            return Err(error);
        }
        self.report("rollback")?;
        Ok(old)
    }

    fn selection(&self, state: &Value) -> io::Result<Selection> {
        if state["source"] != self.source()
            || state.get("active").is_none()
            || state.get("trial") != Some(&Value::Null)
            || state.get("prior").is_some()
        {
            return Err(invalid("activation source"));
        }
        let current = if state["active"].is_null() && self.original.is_none() {
            None
        } else {
            Some(self.resolve(&state["active"])?)
        };
        let channel = match &current {
            Some(active) => release::channel(&settings(active)?, &active.version)?,
            None => release::channel(&json!({}), &self.version)?,
        };
        Ok(Selection {
            root: self.root.clone(),
            current,
            channel,
            target: self.target,
        })
    }

    /// Run this check before requesting a release feed. Never infer a valid
    /// subscription from a damaged file or unknown setting.
    pub fn subscription(&self) -> io::Result<String> {
        Ok(self.selection(&read(&self.root.join(STATE))?)?.channel)
    }

    /// Choose the newest compatible upload from a public GitHub Releases response.
    pub fn check_updates(&self, releases: &Value) -> io::Result<Option<Update>> {
        let selection = self.selection(&read(&self.root.join(STATE))?)?;
        let installed = selection
            .current
            .as_ref()
            .map_or(self.version.as_str(), |current| current.version.as_str());
        Ok(
            Candidate::latest(releases, &selection.channel, installed, self.target)?.map(
                |candidate| Update {
                    selection,
                    candidate,
                },
            ),
        )
    }

    /// The publisher pin must come from the installed product.
    pub fn update(
        &mut self,
        update: &Update,
        archive: &[u8],
        publisher: &str,
        check: impl FnOnce(&Installation) -> io::Result<()>,
    ) -> io::Result<Installation> {
        let target = self.target;
        self.attempt(update, archive, publisher, signature::verify, |trial| {
            launch::request(trial, target, publisher, launch::Request::Trial)?;
            check(trial)
        })
    }

    fn attempt(
        &mut self,
        update: &Update,
        archive: &[u8],
        publisher: &str,
        inspect: package::Verify,
        check: impl FnOnce(&Installation) -> io::Result<()>,
    ) -> io::Result<Installation> {
        self.attempt_checked(update, archive, publisher, inspect, check, || Ok(()))
    }

    fn attempt_checked(
        &mut self,
        update: &Update,
        archive: &[u8],
        publisher: &str,
        inspect: package::Verify,
        check: impl FnOnce(&Installation) -> io::Result<()>,
        quiet: impl Fn() -> io::Result<()>,
    ) -> io::Result<Installation> {
        let before = read(&self.root.join(STATE))?;
        let validate = |state: &Value| {
            if self.selection(state)? != update.selection {
                return Err(invalid("changed workspace, version or update channel"));
            }
            Ok(())
        };
        validate(&before)?;
        let original = update.selection.current.as_ref();
        let snapshot = original.map(activation::fingerprint).transpose()?;
        let stage = tempfile::Builder::new()
            .prefix("slot-")
            .tempdir_in(&self.root)?;
        package::stage(
            &update.candidate,
            archive,
            &stage.path().join("distribution"),
            publisher,
            inspect,
        )?;
        if let Some(old) = &update.selection.current {
            ty_plus_workspace::migration::migrate(&old.workspace, stage.path())?;
        } else {
            initialize(stage.path())?;
        }
        let path = stage.keep();
        let key = json!(path.file_name().and_then(|s| s.to_str()));
        let trial = self.resolve(&key)?;
        let result = self.activate(
            &before,
            &trial,
            original.zip(snapshot.as_ref()),
            |trial| {
                check(trial)?;
                validate(&before)
            },
            quiet,
        );
        if let Err(error) = result {
            self.report("trial-failed")?;
            return Err(error);
        }
        Ok(trial)
    }
}
