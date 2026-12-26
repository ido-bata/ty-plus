//! Keep the executable and its private data copy in one generation. Only the activation
//! record is replaced. The caller must stop AE and all data writers before switching.
use crate::{digest, invalid, package, signature, Candidate, Target};
use serde_json::{json, Value};
#[cfg(test)]
#[path = "trial.rs"]
mod trial;
use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
};

const LEGACY: &str = "cep";
const STATE: &str = "activation.json";

#[derive(Debug)]
pub struct Installation {
    /// None means use the existing CEP installation with its original data.
    pub distribution: Option<PathBuf>,
    pub workspace: PathBuf,
    pub version: String,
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
        fs2::FileExt::try_lock_exclusive(&lock)?;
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
            if !state["active"].is_null() {
                store.resolve(&state["active"])?;
            }
            state["trial"] = Value::Null;
            store.write(&state)?;
        }
        Ok(store)
    }

    fn source(&self) -> Value {
        json!({"platform":self.target.platform(), "version":self.version,
               "root":self.original.as_ref().map(|root| digest(root.as_os_str().as_encoded_bytes()))})
    }

    fn write(&self, state: &Value) -> io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(&self.root)?;
        file.write_all(state.to_string().as_bytes())?;
        file.as_file().sync_all()?;
        file.persist(self.root.join(STATE)).map_err(|e| e.error)?;
        Ok(())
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
        if !slot.starts_with("slot-")
            || !slot.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err(invalid("generation path"));
        }
        let root = folder(&self.root.join(slot))?;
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
        let mut state = read(&self.root.join(STATE))?;
        let old = self.resolve(&state["previous"])?;
        state["active"] = state["previous"].take();
        state["previous"] = Value::Null;
        state["trial"] = Value::Null;
        self.write(&state)?;
        Ok(old)
    }

    /// Both policy inputs come from the installed product. Re-evaluate the GitHub
    /// response against the *current* version after acquiring the exclusive lease.
    pub fn update(
        &mut self,
        release: &Value,
        subscription: &str,
        archive: &[u8],
        publisher: &str,
        check: impl FnOnce(&Installation) -> io::Result<()>,
    ) -> io::Result<Installation> {
        self.attempt(
            release,
            subscription,
            archive,
            publisher,
            signature::verify,
            check,
        )
    }

    fn attempt(
        &mut self,
        release: &Value,
        subscription: &str,
        archive: &[u8],
        publisher: &str,
        inspect: package::Verify,
        check: impl FnOnce(&Installation) -> io::Result<()>,
    ) -> io::Result<Installation> {
        let before = read(&self.root.join(STATE))?;
        let old = if before["active"].is_null() && self.original.is_none() {
            None
        } else {
            Some(self.resolve(&before["active"])?)
        };
        let installed = old
            .as_ref()
            .map_or(self.version.as_str(), |current| current.version.as_str());
        let candidate = Candidate::select(release, subscription, installed, self.target)
            .ok_or_else(|| invalid("release selection"))?;
        let stage = tempfile::Builder::new()
            .prefix("slot-")
            .tempdir_in(&self.root)?;
        package::stage(
            &candidate,
            archive,
            &stage.path().join("distribution"),
            publisher,
            inspect,
        )?;
        if let Some(old) = old {
            ty_plus_workspace::migration::migrate(&old.workspace, stage.path())?;
        } else {
            initialize(stage.path())?;
        }
        let path = stage.keep();
        let key = json!(path.file_name().and_then(|s| s.to_str()));
        let trial = self.resolve(&key)?;
        let mut state = before.clone();
        state["trial"] = key.clone();
        self.write(&state)?;
        if let Err(e) = check(&trial) {
            self.write(&before)?;
            return Err(e);
        }
        state["trial"] = Value::Null;
        state["previous"] = before["active"].clone();
        state["active"] = key;
        self.write(&state)?;
        Ok(trial)
    }
}
