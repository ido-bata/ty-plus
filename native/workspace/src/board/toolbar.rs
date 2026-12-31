use crate::{files, lock};
use serde_json::{Map, Value};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::Path,
};

pub const POSITIONS: [&str; 12] = [
    "top-left",
    "top-center",
    "top-right",
    "bottom-left",
    "bottom-center",
    "bottom-right",
    "left-top",
    "left-center",
    "left-bottom",
    "right-top",
    "right-center",
    "right-bottom",
];

const MAX_DOCUMENT: u64 = 16 * 1024 * 1024;
const LEGACY: &str = "settings/control-panel.json";
const SETTINGS: &str = "settings/app.json";
const FIELDS: [&str; 3] = ["position", "orientation", "collapsed"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Controls {
    pub position: &'static str,
    pub vertical: bool,
    pub collapsed: bool,
}

impl Default for Controls {
    fn default() -> Self {
        Self {
            position: "bottom-right",
            vertical: false,
            collapsed: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Toolbar {
    panel: u8,
    document: Option<Vec<u8>>,
    fallback: Option<Vec<u8>>,
    pub controls: Controls,
}

fn panel_document(panel: u8) -> String {
    format!("panels/panel-{panel}.json")
}

fn bytes(root: &Path, name: &str) -> io::Result<Option<Vec<u8>>> {
    let path = match files::file(root, Path::new(name)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    let mut source = Vec::new();
    File::open(path)?
        .take(MAX_DOCUMENT + 1)
        .read_to_end(&mut source)?;
    if source.len() as u64 > MAX_DOCUMENT {
        return Err(files::invalid("toolbar document size"));
    }
    Ok(Some(source))
}

fn object(source: &[u8], name: &str) -> io::Result<Map<String, Value>> {
    serde_json::from_slice(source).map_err(|_| files::invalid(name))
}

fn nested_controls(document: &Map<String, Value>) -> io::Result<Option<&Map<String, Value>>> {
    document
        .get("controlPanel")
        .map(|value| {
            value
                .as_object()
                .ok_or_else(|| files::invalid("controlPanel"))
        })
        .transpose()
}

fn parse_controls(fields: &Map<String, Value>) -> io::Result<Option<Controls>> {
    if !FIELDS.iter().any(|key| fields.contains_key(*key)) {
        return Ok(None);
    }
    let mut controls = Controls::default();
    if let Some(value) = fields.get("position") {
        controls.position = POSITIONS
            .into_iter()
            .find(|&position| Some(position) == value.as_str())
            .ok_or_else(|| files::invalid("toolbar position"))?;
    }
    if let Some(value) = fields.get("orientation") {
        controls.vertical = match value.as_str() {
            Some("horizontal") => false,
            Some("vertical") => true,
            _ => return Err(files::invalid("toolbar orientation")),
        };
    }
    if let Some(value) = fields.get("collapsed") {
        controls.collapsed = value
            .as_bool()
            .ok_or_else(|| files::invalid("toolbar collapsed state"))?;
    }
    Ok(Some(controls))
}

impl Toolbar {
    pub fn read(root: &Path, panel: u8) -> io::Result<Self> {
        if !(1..=5).contains(&panel) {
            return Err(files::invalid("toolbar panel number"));
        }
        let name = panel_document(panel);
        let document = bytes(root, &name)?;
        if let Some(source) = &document {
            let primary = object(source, &name)?;
            if primary
                .get("version")
                .is_some_and(|value| value.as_u64() != Some(1))
            {
                return Err(files::invalid("toolbar version"));
            }
            if let Some(controls) = parse_controls(nested_controls(&primary)?.unwrap_or(&primary))?
            {
                return Ok(Self {
                    panel,
                    document,
                    fallback: None,
                    controls,
                });
            }
        }
        if panel == 1 {
            for name in [LEGACY, SETTINGS] {
                let Some(source) = bytes(root, name)? else {
                    continue;
                };
                let legacy = object(&source, name)?;
                let fields = if name == LEGACY {
                    Some(&legacy)
                } else {
                    nested_controls(&legacy)?
                };
                if let Some(fields) = fields {
                    if let Some(controls) = parse_controls(fields)? {
                        return Ok(Self {
                            panel,
                            document,
                            fallback: Some(source),
                            controls,
                        });
                    }
                }
            }
        }
        Ok(Self {
            panel,
            document,
            fallback: None,
            controls: Controls::default(),
        })
    }

    pub fn save(
        &self,
        root: &Path,
        next: Controls,
        active: impl FnOnce() -> bool,
    ) -> io::Result<()> {
        if !POSITIONS.contains(&next.position) {
            return Err(files::invalid("toolbar position"));
        }
        let name = panel_document(self.panel);
        lock::snapshot(root, || {
            let mut document = self
                .document
                .as_deref()
                .map(|source| object(source, &name))
                .transpose()?
                .unwrap_or_default();
            let mut fields = match document.remove("controlPanel") {
                Some(Value::Object(fields)) => fields,
                Some(_) => return Err(files::invalid("controlPanel")),
                None => {
                    for key in FIELDS {
                        document.remove(key);
                    }
                    Map::new()
                }
            };
            fields.insert("position".into(), next.position.into());
            fields.insert(
                "orientation".into(),
                if next.vertical {
                    "vertical"
                } else {
                    "horizontal"
                }
                .into(),
            );
            fields.insert("collapsed".into(), next.collapsed.into());
            document.insert("version".into(), 1.into());
            document.insert("controlPanel".into(), Value::Object(fields));
            let encoded = serde_json::to_vec(&document)?;
            if encoded.len() as u64 > MAX_DOCUMENT {
                return Err(files::invalid("toolbar document size"));
            }
            let folder = root.join("panels");
            match files::metadata(&folder) {
                Ok(info) if info.is_dir() => (),
                Err(error) if error.kind() == io::ErrorKind::NotFound => fs::create_dir(&folder)?,
                _ => return Err(files::invalid("panels folder")),
            }
            let mut staged = tempfile::NamedTempFile::new_in(folder)?;
            staged.write_all(&encoded)?;
            staged.as_file().sync_all()?;
            if Self::read(root, self.panel)? != *self || !active() {
                return Err(files::invalid("toolbar changed or panel closed"));
            }
            staged
                .persist(root.join(name))
                .map_err(|error| error.error)?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    fn workspace() -> (tempfile::TempDir, PathBuf) {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
        fs::create_dir_all(&scratch).unwrap();
        let dir = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
        let root = crate::migration::create(dir.path()).unwrap();
        (dir, root)
    }

    #[test]
    fn only_the_first_panel_inherits_legacy_toolbar_settings() {
        let (_dir, root) = workspace();
        let app = br#"{"ui":{"position":"top-left"},"controlPanel":{"collapsed":true}}"#;
        let legacy = br#"{"position":"left-center","orientation":"vertical","extra":7}"#;
        fs::write(root.join(SETTINGS), app).unwrap();
        assert_eq!(
            Toolbar::read(&root, 1).unwrap().controls,
            Controls {
                collapsed: true,
                ..Controls::default()
            },
        );
        fs::write(root.join(LEGACY), legacy).unwrap();
        let first = Toolbar::read(&root, 1).unwrap();
        assert_eq!(
            first.controls,
            Controls {
                position: "left-center",
                vertical: true,
                collapsed: false
            },
        );
        for panel in 2..=5 {
            assert_eq!(
                Toolbar::read(&root, panel).unwrap().controls,
                Controls::default()
            );
        }
        first.save(&root, first.controls, || true).unwrap();
        assert_eq!(fs::read(root.join(SETTINGS)).unwrap(), app);
        assert_eq!(fs::read(root.join(LEGACY)).unwrap(), legacy);
        assert_eq!(Toolbar::read(&root, 1).unwrap().controls, first.controls);
    }

    #[test]
    fn all_positions_round_trip_without_changing_other_panels() {
        let (_dir, root) = workspace();
        let other = Controls {
            position: "right-middle",
            vertical: true,
            collapsed: true,
        };
        let second = Toolbar::read(&root, 2).unwrap();
        assert!(second.save(&root, other, || true).is_err());
        assert!(!root.join(panel_document(2)).exists());
        let other = Controls {
            position: "right-center",
            ..other
        };
        second.save(&root, other, || true).unwrap();
        for (index, position) in POSITIONS.into_iter().enumerate() {
            let next = Controls {
                position,
                vertical: index % 2 == 0,
                collapsed: index % 3 == 0,
            };
            Toolbar::read(&root, 1)
                .unwrap()
                .save(&root, next, || true)
                .unwrap();
            assert_eq!(Toolbar::read(&root, 1).unwrap().controls, next);
            assert_eq!(Toolbar::read(&root, 2).unwrap().controls, other);
        }
    }

    #[test]
    fn merging_a_toolbar_preserves_unknown_fields() {
        let (_dir, root) = workspace();
        fs::create_dir(root.join("panels")).unwrap();
        let name = panel_document(1);
        let path = root.join(&name);
        fs::write(
            &path,
            br#"{"position":"top-left","collapsed":true,"plugin":{"id":7}}"#,
        )
        .unwrap();
        let flat = Toolbar::read(&root, 1).unwrap();
        assert_eq!(flat.controls.position, "top-left");
        let mut wrapped = json!({
            "version": 1,
            "controlPanel": {"position":"top-left", "orientation":"horizontal", "collapsed":true},
            "plugin": {"id":7},
        });
        flat.save(&root, flat.controls, || true).unwrap();
        assert_eq!(files::document(&root, &name).unwrap(), wrapped);

        wrapped["controlPanel"]["future"] = json!([17, "keep"]);
        wrapped["position"] = json!("unrelated");
        fs::write(&path, wrapped.to_string()).unwrap();
        let nested = Toolbar::read(&root, 1).unwrap();
        nested
            .save(
                &root,
                Controls {
                    vertical: true,
                    ..nested.controls
                },
                || true,
            )
            .unwrap();
        wrapped["controlPanel"]["orientation"] = json!("vertical");
        assert_eq!(files::document(&root, &name).unwrap(), wrapped);
    }

    #[test]
    fn malformed_or_unsupported_primary_documents_are_not_overwritten() {
        let (_dir, root) = workspace();
        assert!(Toolbar::read(&root, 0).is_err());
        assert!(Toolbar::read(&root, 6).is_err());
        let fresh = Toolbar::read(&root, 1).unwrap();
        fs::create_dir(root.join("panels")).unwrap();
        let path = root.join(panel_document(1));
        for invalid in [
            "{",
            "[]",
            r#"{"version":2,"position":"top-left"}"#,
            r#"{"version":1,"controlPanel":[]}"#,
            r#"{"version":1,"controlPanel":{"position":"center"}}"#,
            r#"{"version":1,"controlPanel":{"position":true}}"#,
            r#"{"orientation":"diagonal"}"#,
            r#"{"collapsed":0}"#,
        ] {
            fs::write(&path, invalid).unwrap();
            assert!(Toolbar::read(&root, 1).is_err());
            assert!(fresh.save(&root, fresh.controls, || true).is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), invalid);
        }
        File::create(&path)
            .unwrap()
            .set_len(MAX_DOCUMENT + 1)
            .unwrap();
        assert!(Toolbar::read(&root, 1).is_err());
        assert_eq!(fs::metadata(&path).unwrap().len(), MAX_DOCUMENT + 1);
    }

    #[test]
    fn expired_or_changed_snapshots_do_not_publish() {
        let (_dir, root) = workspace();
        let settings = root.join(SETTINGS);
        let legacy = root.join(LEGACY);
        let primary = root.join(panel_document(1));
        fs::write(&settings, br#"{"controlPanel":{"position":"left-top"}}"#).unwrap();
        let inherited = Toolbar::read(&root, 1).unwrap();
        fs::write(&legacy, br#"{"position":"left-top"}"#).unwrap();
        assert!(inherited.save(&root, inherited.controls, || true).is_err());
        assert!(!primary.exists());

        let inherited = Toolbar::read(&root, 1).unwrap();
        let changed = br#"{"position":"left-top","extra":1}"#;
        fs::write(&legacy, changed).unwrap();
        assert!(inherited.save(&root, inherited.controls, || true).is_err());
        assert_eq!(fs::read(&legacy).unwrap(), changed);
        assert!(!primary.exists());

        let inherited = Toolbar::read(&root, 1).unwrap();
        inherited.save(&root, inherited.controls, || true).unwrap();
        let original = fs::read(&primary).unwrap();
        let loaded = Toolbar::read(&root, 1).unwrap();
        assert!(loaded.save(&root, loaded.controls, || false).is_err());
        assert_eq!(fs::read(&primary).unwrap(), original);
        let changed = br#"{"version":1,"controlPanel":{"position":"left-top"},"extra":2}"#;
        fs::write(&primary, changed).unwrap();
        assert!(loaded.save(&root, loaded.controls, || true).is_err());
        assert_eq!(fs::read(&primary).unwrap(), changed);
    }

    #[cfg(unix)]
    #[test]
    fn toolbar_refuses_a_symlinked_folder_or_document() {
        use std::os::unix::fs::symlink;

        let (dir, root) = workspace();
        let outside = dir.path().join("outside");
        fs::create_dir(&outside).unwrap();
        let target = outside.join("panel-1.json");
        let contents = br#"{"position":"top-left"}"#;
        fs::write(&target, contents).unwrap();
        let fresh = Toolbar::read(&root, 1).unwrap();
        let folder = root.join("panels");
        symlink(&outside, &folder).unwrap();
        assert!(Toolbar::read(&root, 1).is_err());
        assert!(fresh.save(&root, fresh.controls, || true).is_err());
        assert_eq!(fs::read(&target).unwrap(), contents);
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 1);

        fs::remove_file(&folder).unwrap();
        fs::create_dir(&folder).unwrap();
        let path = root.join(panel_document(1));
        symlink(&target, &path).unwrap();
        assert!(Toolbar::read(&root, 1).is_err());
        assert!(fresh.save(&root, fresh.controls, || true).is_err());
        assert_eq!(fs::read_link(&path).unwrap(), target);
        assert_eq!(fs::read(&target).unwrap(), contents);
    }
}
