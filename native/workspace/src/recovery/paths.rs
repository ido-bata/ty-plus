//! Rebind persisted CEP folder hints inside the verified staging area.
//! No locator is copied. An external authoring root remains metadata only.
use super::write_changed;
use crate::files::{self, invalid};
use serde_json::Value;
use std::{io, path::Path};

fn text(path: &Path) -> io::Result<Value> {
    Ok(path
        .to_str()
        .ok_or_else(|| invalid("folder encoding"))?
        .to_owned()
        .into())
}

fn rebind(paths: &mut Value, origin: Option<&Path>, target: &Path, stage: &Path) -> io::Result<()> {
    let invalid_paths = || invalid("storage paths");
    let fields = paths.as_object_mut().ok_or_else(invalid_paths)?;
    let stored = fields
        .get("supportRoot")
        .map(|v| v.as_str().ok_or_else(invalid_paths))
        .transpose()?
        .filter(|p| !p.trim().is_empty())
        .map(|p| Path::new(p).join("ty-plus"));
    for key in ["presetRoot", "scriptRoot", "pluginRoot"] {
        let Some(value) = fields.get_mut(key) else {
            continue;
        };
        let path = Path::new(value.as_str().ok_or_else(invalid_paths)?);
        if path.as_os_str().is_empty() {
            continue;
        }
        let relative = origin
            .into_iter()
            .chain(stored.as_deref())
            .find_map(|base| path.strip_prefix(base).ok());
        let Some(relative) = relative else {
            if path.starts_with(target) {
                return Err(invalid("external folder points inside the new workspace"));
            }
            continue;
        };
        let managed = files::managed(stage, relative)?;
        if !files::metadata(&stage.join(managed))?.is_dir() {
            return Err(invalid_paths());
        }
        *value = text(&target.join(managed))?;
    }
    if fields.contains_key("supportRoot") {
        fields.insert(
            "supportRoot".into(),
            text(target.parent().ok_or_else(invalid_paths)?)?,
        );
    }
    Ok(())
}

pub(crate) fn relocate(stage: &Path, origin: Option<&Path>, target: &Path) -> io::Result<()> {
    for name in [
        "settings/app.json",
        "settings/app.previous.json",
        "settings/paths.json",
    ] {
        let mut document = match files::document(stage, name) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            other => other?,
        };
        let before = document.clone();
        if name == "settings/paths.json" {
            rebind(&mut document, origin, target, stage)?;
        } else if let Some(paths) = document.pointer_mut("/core/paths") {
            if document_version(&before) != Some(2) {
                return Err(invalid("settings version"));
            }
            rebind(paths, origin, target, stage)?;
        }
        write_changed(stage, name, &before, &document)?;
    }
    Ok(())
}

fn document_version(doc: &Value) -> Option<u64> {
    doc.get("version").map_or(Some(2), Value::as_u64)
}
