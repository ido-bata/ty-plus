//! A trial is read-only. Re-read the files while the former generation's
//! writers are excluded, before and immediately after publishing the pair.
use super::*;
use sha2::{Digest, Sha256};
use ty_plus_workspace::{migration, presets::with_snapshot};

fn directory_digest(root: &Path, workspace: bool) -> io::Result<String> {
    if folder(root)? != root {
        return Err(invalid("generation root"));
    }
    let mut hash = Sha256::new();
    let mut pending = vec![PathBuf::new()];
    while let Some(parent) = pending.pop() {
        if parent.components().count() > 64 {
            return Err(invalid("generation depth"));
        }
        let mut entries = fs::read_dir(root.join(&parent))?
            .map(|entry| entry.map(|item| item.file_name()))
            .collect::<io::Result<Vec<_>>>()?;
        entries.sort();
        for name in entries {
            let relative = parent.join(name);
            if workspace
                && (relative == Path::new("locks")
                    || relative == Path::new("control/operation.lock"))
            {
                continue;
            }
            let path = root.join(&relative);
            let info = metadata(&path)?;
            let key = relative.as_os_str().as_encoded_bytes();
            hash.update((key.len() as u64).to_le_bytes());
            hash.update(key);
            hash.update([u8::from(info.is_dir())]);
            if info.is_dir() {
                pending.push(relative);
            } else {
                hash.update(info.len().to_le_bytes());
                if io::copy(&mut File::open(&path)?, &mut hash)? != info.len() {
                    return Err(invalid("file changed during trial"));
                }
            }
        }
    }
    Ok(format!("{:x}", hash.finalize()))
}

pub(super) fn fingerprint(pair: &Installation) -> io::Result<Value> {
    let distribution = pair
        .distribution
        .as_deref()
        .map(|path| directory_digest(path, false))
        .transpose()?;
    let workspace = directory_digest(&pair.workspace, true)?;
    Ok(json!({"distribution": distribution, "workspace": workspace, "release":pair.version}))
}

fn unchanged(pair: &Installation, expected: &Value) -> io::Result<()> {
    if fingerprint(pair)? != *expected {
        return Err(invalid("trial contents changed"));
    }
    Ok(())
}

pub(super) fn validate_candidate(pair: &Installation) -> io::Result<()> {
    let root = &pair.workspace;
    for entry in [
        ".ty-plus-test-copy",
        "locks/persistence.lock",
        "control/operation.lock",
    ] {
        match root.join(entry).symlink_metadata() {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            _ => return Err(invalid("trial workspace or active writer")),
        }
    }
    migration::validate(root)
}

impl Store {
    pub(super) fn activate(
        &self,
        before: &Value,
        candidate: &Installation,
        original: Option<(&Installation, &Value)>,
        check: impl FnOnce(&Installation) -> io::Result<()>,
        quiet: impl Fn() -> io::Result<()>,
    ) -> io::Result<()> {
        let key = candidate
            .workspace
            .parent()
            .and_then(Path::file_name)
            .and_then(|s| s.to_str())
            .ok_or_else(|| invalid("trial slot"))?;
        validate_candidate(candidate)?;
        let expected = fingerprint(candidate)?;
        if read(&self.root.join(STATE))? != *before {
            return Err(invalid("selection changed before trial"));
        }
        if let Some((selected, snapshot)) = original {
            unchanged(selected, snapshot)?;
        }
        quiet()?;
        let mut state = before.clone();
        state["trial"] = json!(key);
        self.write(&state)?;
        let verify = |record: &Value| {
            if read(&self.root.join(STATE))? != *record || self.resolve(&json!(key))? != *candidate
            {
                return Err(invalid("activation changed during trial"));
            }
            validate_candidate(candidate)?;
            unchanged(candidate, &expected)?;
            if let Some((selected, snapshot)) = original {
                unchanged(selected, snapshot)?;
            }
            Ok(())
        };
        let result = (|| {
            check(candidate)?;
            let mut publish = || -> io::Result<()> {
                verify(&state)?;
                quiet()?;
                // A crash after the selection changed but before readback must
                // restore the same previous pair, including its rollback slot.
                state["prior"] = before.clone();
                state["previous"] = before["active"].clone();
                state["active"] = json!(key);
                self.write(&state)?;
                verify(&state)?;
                quiet()?;
                self.report("installed")?;
                state.as_object_mut().unwrap().remove("prior");
                state["verifyStartup"] = json!(true);
                state["trial"] = Value::Null;
                self.write(&state)?;
                verify(&state)
            };
            if let Some((old, _)) = original {
                with_snapshot(&old.workspace, publish)?
            } else {
                publish()
            }
        })();
        if let Err(error) = result {
            // If another writer replaced the activation record, fail closed.
            if read(&self.root.join(STATE))? == state {
                self.write(before)?;
            }
            return Err(error);
        }
        Ok(())
    }
}
