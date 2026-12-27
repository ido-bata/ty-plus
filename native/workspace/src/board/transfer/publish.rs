//! Hold the workspace lock for the entire read, stage and publish sequence.
use crate::files::{self, invalid};
use serde_json::{json, Value};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

pub(super) struct Document {
    name: String,
    before: Option<Vec<u8>>,
    pub(super) value: Value,
}

fn read(root: &Path, name: &str) -> io::Result<Option<Vec<u8>>> {
    match files::file(root, Path::new(name)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        path => fs::read(path?).map(Some),
    }
}

impl Document {
    pub(super) fn layout(root: &Path, name: String) -> io::Result<Self> {
        let before = read(root, &name)?;
        let value = match before.as_deref() {
            None => json!({"gridCells":[]}),
            Some(raw) if raw.iter().all(u8::is_ascii_whitespace) => json!({"gridCells":[]}),
            Some(raw) => serde_json::from_slice(raw).map_err(|_| invalid(&name))?,
        };
        Ok(Self {
            name,
            before,
            value,
        })
    }

    pub(super) fn uninitialized(&self) -> bool {
        self.before
            .as_deref()
            .is_none_or(|raw| raw.iter().all(u8::is_ascii_whitespace))
    }

    pub(super) fn settings(root: &Path) -> io::Result<Option<Self>> {
        let name = "settings/app.json";
        let Some(raw) = read(root, name)? else {
            return Ok(None);
        };
        let value: Value = serde_json::from_slice(&raw).map_err(|_| invalid(name))?;
        if !value.is_object() || value.get("version").is_some_and(|v| v != 2) {
            return Err(invalid("settings version"));
        }
        Ok(Some(Self {
            name: name.into(),
            before: Some(raw),
            value,
        }))
    }

    pub(super) fn widgets(root: &Path) -> io::Result<Self> {
        let name = crate::catalog::WIDGETS;
        let before = read(root, name)?;
        let mut value: Value = match &before {
            Some(raw) => serde_json::from_slice(raw).map_err(|_| invalid(name))?,
            None => json!({"version": 1, "widgets": []}),
        };
        if value.get("version").is_none() && value["id"].is_string() {
            value = json!({"version": 1, "widgets": [value]});
        }
        if value["version"] != 1 || !value["widgets"].is_array() {
            return Err(invalid("widget catalog changed; reload before adding"));
        }
        Ok(Self {
            name: name.into(),
            before,
            value,
        })
    }

    fn check(&self, root: &Path) -> io::Result<()> {
        if read(root, &self.name)? != self.before {
            return Err(invalid("workspace changed; reload the panels"));
        }
        if self.before.is_some()
            && files::metadata(&root.join(&self.name))?
                .permissions()
                .readonly()
        {
            return Err(invalid("read-only panel or settings file"));
        }
        Ok(())
    }
}

struct Staged {
    doc: Document,
    path: PathBuf,
    stage: tempfile::NamedTempFile,
}

fn prepare(root: &Path, changes: Vec<Document>) -> io::Result<Vec<Staged>> {
    let mut staged = Vec::new();
    for doc in changes {
        let path = root.join(&doc.name);
        let parent = path.parent().ok_or_else(|| invalid("panel folder"))?;
        if !files::metadata(parent)?.is_dir() {
            return Err(invalid("panel folder"));
        }
        let mut stage = tempfile::Builder::new()
            .prefix("placement.json.tmp-")
            .tempfile_in(parent)?;
        serde_json::to_writer(&mut stage, &doc.value)?;
        stage.as_file().sync_all()?;
        staged.push(Staged { doc, path, stage });
    }
    Ok(staged)
}

pub(super) fn commit(
    root: &Path,
    changes: Vec<Document>,
    active: impl FnOnce() -> bool,
) -> io::Result<()> {
    commit_with_recovery(
        root,
        changes,
        active,
        "The source remains. Reload both panels and check for a second copy.",
    )
}

pub(super) fn commit_widget(
    root: &Path,
    changes: Vec<Document>,
    active: impl FnOnce() -> bool,
) -> io::Result<()> {
    commit_with_recovery(
        root,
        changes,
        active,
        "The widget may be registered without a tile. Reload the workspace before retrying.",
    )
}

fn commit_with_recovery(
    root: &Path,
    changes: Vec<Document>,
    active: impl FnOnce() -> bool,
    recovery: &str,
) -> io::Result<()> {
    let staged = prepare(root, changes)?;
    if !active() {
        return Err(invalid("panel closed"));
    }
    for item in &staged {
        item.doc.check(root)?;
    }
    publish(root, staged, recovery)
}

fn publish(root: &Path, staged: Vec<Staged>, recovery: &str) -> io::Result<()> {
    for (index, Staged { doc, path, stage }) in staged.into_iter().enumerate() {
        let result = doc.check(root).and_then(|()| {
            let saved = if doc.before.is_some() {
                stage.persist(path)
            } else {
                stage.persist_noclobber(path)
            };
            saved.map(|_| ()).map_err(|error| error.error)
        });
        if let Err(error) = result {
            if index == 0 {
                return Err(error);
            }
            return Err(io::Error::other(format!(
                "Incomplete placement change. {recovery} {error}"
            )));
        }
    }
    Ok(())
}

#[test]
fn interrupted_publication_preserves_the_source_and_the_concurrent_settings() {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
    fs::create_dir_all(&scratch).unwrap();
    let dir = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = &crate::migration::create(dir.path()).unwrap();
    let from = "workspaces/workspace-1.json";
    let to = "workspaces/workspace-5.json";
    let app = "settings/app.json";
    let original = br#"{"gridCells":[{"id":"a","x":0,"y":0,"width":1,"height":1}]}"#;
    fs::write(root.join(from), original).unwrap();
    fs::write(root.join(app), b"{}").unwrap();
    let mut source = Document::layout(root, from.into()).unwrap();
    let mut target = Document::layout(root, to.into()).unwrap();
    let mut settings = Document::settings(root).unwrap().unwrap();
    settings.value["workspace"] = json!({});
    std::mem::swap(&mut target.value, &mut source.value);
    let pending = prepare(root, vec![target, settings, source]).unwrap();
    let concurrent = br#"{"ui":{"language":"ja"}}"#;
    fs::write(root.join(app), concurrent).unwrap();
    let error = publish(root, pending, "The source remains.").unwrap_err();
    assert!(error.to_string().contains("Incomplete placement change"));
    assert_eq!(fs::read(root.join(from)).unwrap(), original);
    assert_eq!(fs::read(root.join(app)).unwrap(), concurrent);
    assert_eq!(
        files::document(root, to).unwrap(),
        files::document(root, from).unwrap()
    );
}
