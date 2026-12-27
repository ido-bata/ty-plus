//! A portable library directory. Traverse references from the documents, never
//! paths supplied by an archive index. Do not transfer approvals or preferences.
pub mod assets;
use crate::{
    assets::portable,
    catalog::{GROUPS, PRESETS},
    files::{self, invalid},
    library, lock, migration,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

const INDEX: &str = "manifest.json";
const MAX_DOCUMENT: u64 = 16 << 20;
const MAX_FILE: u64 = 512 << 20;
const MAX_TOTAL: u64 = 2 << 30;

fn read(path: &Path) -> io::Result<(Value, String)> {
    let mut bytes = Vec::new();
    File::open(path)?
        .take(MAX_DOCUMENT + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_DOCUMENT {
        return Err(invalid("oversized pack document"));
    }
    let doc = serde_json::from_slice(&bytes).map_err(|_| invalid("pack JSON"))?;
    Ok((doc, format!("{:x}", Sha256::digest(&bytes))))
}

fn write(path: &Path, doc: &Value) -> io::Result<String> {
    let mut output = File::create_new(path)?;
    let bytes = serde_json::to_vec(doc)?;
    output.write_all(&bytes)?;
    output.sync_all()?;
    let digest = format!("{:x}", Sha256::digest(&bytes));
    if read(path)?.1 != digest {
        return Err(invalid("pack document readback"));
    }
    Ok(digest)
}

fn digest(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    let count = io::copy(&mut File::open(path)?.take(MAX_FILE + 1), &mut hash)?;
    if count == 0 || count > MAX_FILE {
        return Err(invalid("empty or oversized pack file"));
    }
    Ok(format!("{:x}", hash.finalize()))
}

#[derive(Clone, Copy, PartialEq)]
enum Direction {
    Export,
    Import,
    Legacy,
}

struct Transfer<'a> {
    source: &'a Path,
    stage: &'a Path,
    direction: Direction,
    active: &'a dyn Fn() -> bool,
    files: BTreeMap<String, String>,
    total: u64,
}

impl Transfer<'_> {
    fn check(&self) -> io::Result<()> {
        if !(self.active)() {
            return Err(invalid("cancelled pack transfer"));
        }
        Ok(())
    }

    fn asset(&mut self, relative: &Path, expected: Option<&str>) -> io::Result<PathBuf> {
        self.check()?;
        let name = portable(relative)?;
        if name
            .to_ascii_lowercase()
            .starts_with("assets/workspace/footage/")
        {
            return Err(invalid("pack excludes footage"));
        }
        // Keep the registration's original managed path on restore, including
        // download keys. A pack does not confer worker verification or trust.
        let archived = if let Ok(tail) = relative.strip_prefix("assets/workspace") {
            if self.direction == Direction::Legacy {
                Path::new("workspace").join(tail)
            } else {
                relative.to_owned()
            }
        } else {
            Path::new("assets/workspace/meta/managed").join(relative)
        };
        let (from, to) = if self.direction == Direction::Export {
            (relative, archived.as_path())
        } else {
            (archived.as_path(), relative)
        };
        let input = files::file(self.source, from)?;
        let key = portable(&archived)?;
        if !self.files.contains_key(&key) {
            let limit = MAX_FILE.min(MAX_TOTAL - self.total);
            if files::metadata(&input)?.len() > limit || self.files.len() >= 20_000 {
                return Err(invalid("pack size or file count"));
            }
            let before = digest(&input)?;
            let target = self.stage.join(to);
            fs::create_dir_all(target.parent().unwrap())?;
            let mut output = File::create_new(&target)?;
            let bytes = io::copy(&mut File::open(&input)?.take(limit + 1), &mut output)?;
            output.sync_all()?;
            if bytes > limit || before != digest(&target)? || before != digest(&input)? {
                return Err(invalid("pack asset readback"));
            }
            self.total += bytes;
            self.files.insert(key.clone(), before);
        }
        if expected.is_some_and(|value| self.files[&key] != value) {
            return Err(invalid(
                "registration digest changed; relink before exporting",
            ));
        }
        Ok(input)
    }

    fn normalize(&self, raw: &str) -> io::Result<PathBuf> {
        let path = Path::new(raw);
        let key = if self.direction == Direction::Export {
            files::managed(self.source, path)?.to_owned()
        } else if let Ok(tail) = path.strip_prefix("workspace") {
            Path::new("assets/workspace").join(tail)
        } else {
            if path.is_absolute() {
                return Err(invalid("absolute pack reference"));
            }
            path.to_owned()
        };
        portable(&key)?;
        files::managed(self.source, &key)?;
        if key.starts_with("assets/workspace/meta/managed") {
            return Err(invalid("reserved pack path"));
        }
        Ok(key)
    }

    fn image(&mut self, field: &mut Value) -> io::Result<()> {
        let Some(raw) = field.as_str() else {
            return Ok(());
        };
        if !assets::image(Path::new(raw)) || raw.contains("://") || raw.starts_with("data:") {
            return Ok(());
        }
        let path = self.normalize(raw)?;
        self.asset(&path, None)?;
        *field = portable(&path)?.into();
        Ok(())
    }

    fn icon(&mut self, row: &mut Value) -> io::Result<()> {
        let Some(icon) = row.get_mut("icon") else {
            return Ok(());
        };
        if icon.is_string() {
            self.image(icon)?;
        } else if icon["type"] == "image" {
            for key in assets::IMAGE_KEYS {
                if let Some(image) = icon.pointer_mut(key) {
                    self.image(image)?;
                }
            }
        }
        Ok(())
    }

    fn registration(&mut self, row: &mut Value) -> io::Result<()> {
        let kind = row["type"].as_str();
        if matches!(kind, Some("preset" | "script")) {
            let file = self.normalize(row["filePath"].as_str().ok_or_else(|| invalid(PRESETS))?)?;
            if !matches!(
                (kind, assets::extension(&file).as_str()),
                (Some("preset"), "ffx") | (Some("script"), "js" | "jsx" | "jsxbin")
            ) {
                return Err(invalid("pack preset type"));
            }
            let input = self.asset(&file, row["nativeSha256"].as_str())?;
            for image in assets::siblings_in(input.parent().unwrap(), &file)? {
                self.asset(&image, None)?;
            }
            row["filePath"] = portable(&file)?.into();
        }
        if let Some(field) = row.get_mut("descriptionImage") {
            self.image(field)?;
        }
        self.icon(row)?;
        if let Some(rules) = row.get_mut("iconRules").and_then(Value::as_array_mut) {
            for rule in rules {
                self.icon(rule)?;
            }
        }
        Ok(())
    }

    fn document(&mut self, name: &str, optional: bool) -> io::Result<()> {
        self.check()?;
        let data = format!("data/{name}");
        let (from, to) = if self.direction == Direction::Export {
            (name, data.as_str())
        } else {
            (data.as_str(), name)
        };
        let source = match files::file(self.source, Path::new(from)) {
            Err(e) if optional && e.kind() == io::ErrorKind::NotFound => return Ok(()),
            other => other?,
        };
        let (mut doc, before) = read(&source)?;
        if matches!(name, PRESETS | GROUPS) {
            let field = if name == PRESETS { "presets" } else { "groups" };
            let rows = doc
                .get_mut(field)
                .and_then(Value::as_array_mut)
                .ok_or_else(|| invalid(name))?;
            for row in rows {
                self.registration(row)?;
            }
        }
        let target = self.stage.join(to);
        fs::create_dir_all(target.parent().unwrap())?;
        let after = write(&target, &doc)?;
        self.files.insert(
            data,
            if self.direction == Direction::Export {
                after
            } else {
                before
            },
        );
        Ok(())
    }

    fn run(&mut self) -> io::Result<Value> {
        for name in [PRESETS, GROUPS, "widgets/widgets.json"] {
            self.document(name, false)?;
        }
        self.document(".ty-plus-library.json", true)?;
        for panel in 1..=5 {
            self.document(&format!("workspaces/workspace-{panel}.json"), true)?;
        }
        Ok(json!({"version":1,"files":self.files}))
    }
}

fn validate(root: &Path) -> io::Result<()> {
    migration::validate(root)?;
    library::validate_unlocked(root)
}

fn prepare(source: &Path, destination: &Path) -> io::Result<(PathBuf, PathBuf)> {
    let source = files::root(source)?;
    let parent = files::root(destination)?;
    if parent.starts_with(&source)
        || source.starts_with(&parent)
        || fs::read_dir(&parent)?.next().is_some()
    {
        return Err(invalid("choose a separate empty destination"));
    }
    Ok((source, parent))
}

pub fn export(root: &Path, destination: &Path, active: impl Fn() -> bool) -> io::Result<PathBuf> {
    let (source, parent) = prepare(root, destination)?;
    let target = parent.join("ty-plus-pack");
    let stage = tempfile::tempdir_in(&parent)?;
    let mut transfer = Transfer {
        source: &source,
        stage: stage.path(),
        direction: Direction::Export,
        active: &active,
        files: BTreeMap::new(),
        total: 0,
    };
    lock::snapshot(&source, || {
        validate(&source)?;
        let index = transfer.run()?;
        write(&stage.path().join(INDEX), &index)?;
        Ok(())
    })?;
    transfer.check()?;
    files::publish(stage.path(), &target)?;
    Ok(target)
}

pub fn import_pack(
    source: &Path,
    destination: &Path,
    active: impl Fn() -> bool,
) -> io::Result<PathBuf> {
    let (source, parent) = prepare(source, destination)?;
    let target = parent.join("ty-plus");
    let index = match files::file(&source, Path::new(INDEX)) {
        Ok(path) => {
            let (doc, _) = read(&path)?;
            if doc["version"] != 1 || !doc["files"].is_object() {
                return Err(invalid("unsupported pack version"));
            }
            Some(doc)
        }
        Err(e)
            if e.kind() == io::ErrorKind::NotFound
                && files::metadata(&source.join("workspace"))?.is_dir()
                && !source.join("assets").try_exists()? =>
        {
            None
        }
        Err(error) => return Err(error),
    };
    let stage = tempfile::tempdir_in(&parent)?;
    for name in [
        "downloads",
        "presets/assets",
        "assets/workspace",
        "workspaces",
        "settings",
    ] {
        fs::create_dir_all(stage.path().join(name))?;
    }
    let mut transfer = Transfer {
        source: &source,
        stage: stage.path(),
        direction: if index.is_some() {
            Direction::Import
        } else {
            Direction::Legacy
        },
        active: &active,
        files: BTreeMap::new(),
        total: 0,
    };
    let actual = transfer.run()?;
    if index.is_some_and(|expected| expected != actual) {
        return Err(invalid("pack contents changed"));
    }
    validate(stage.path())?;
    transfer.check()?;
    files::publish(stage.path(), &target)?;
    Ok(target)
}
