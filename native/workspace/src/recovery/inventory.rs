//! Enumerate known documents and managed assets. The archive index is never a list
//! of paths to open. Transient files, execution receipts and approvals stay behind.
use crate::files::{self, invalid};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

pub(super) type Index = BTreeMap<String, String>;
const MAX_DOCUMENT: u64 = 16 << 20;
const MAX_ASSET: u64 = 512 << 20;
const MAX_TOTAL: u64 = 2 << 30;

fn documents() -> Vec<String> {
    let mut paths = [
        "presets/presets.json",
        "groups/groups.json",
        "widgets/widgets.json",
        "settings/app.json",
        "settings/app.previous.json",
        "settings/paths.json",
        "settings/ui.json",
        "settings/control-panel.json",
        "styles/theme.css",
        "workspaces/history/snapshots.json",
        "widgets/state/easing.json",
        "widgets/state/directory-browser.json",
        "widgets/state/file-browser.json",
        "widgets/state/note.json",
        "widgets/state/youtube.json",
        ".ty-plus-library.json",
        ".ty-plus-motion.json",
        ".ty-plus-easing.json",
    ]
    .map(String::from)
    .to_vec();
    for n in 1..=5 {
        paths.extend([
            format!("workspaces/workspace-{n}.json"),
            format!("panels/panel-{n}.json"),
            format!("workspaces/background/background-{n}.json"),
            format!("styles/workspaces/workspace-{n}.css"),
            format!(".ty-plus-layout-{n}.json"),
        ]);
    }
    paths
}

fn portable(path: &Path) -> io::Result<String> {
    let key = path
        .to_str()
        .ok_or_else(|| invalid("asset name"))?
        .replace(std::path::MAIN_SEPARATOR, "/");
    if key.len() > 4096
        || key.contains([':', '\\'])
        || key.chars().any(char::is_control)
        || key
            .split('/')
            .any(|part| matches!(part, "" | ".." | ".") || part.ends_with([' ', '.']))
    {
        return Err(invalid("non-portable backup path"));
    }
    Ok(key)
}

pub(super) fn check(active: &dyn Fn() -> bool) -> io::Result<()> {
    if !active() {
        return Err(invalid("backup cancelled or selection changed"));
    }
    Ok(())
}

fn transfer(
    file: &Path,
    target: Option<&Path>,
    limit: u64,
    active: &dyn Fn() -> bool,
) -> io::Result<(String, u64)> {
    let mut input = File::open(file)?;
    let bytes = input.metadata()?.len();
    if bytes > limit {
        return Err(invalid("backup size limit"));
    }
    let mut output = match target {
        Some(path) => {
            fs::create_dir_all(path.parent().unwrap())?;
            Some(File::create_new(path)?)
        }
        None => None,
    };
    let mut digest = Sha256::new();
    let mut remaining = bytes;
    let mut block = [0; 65536];
    while remaining != 0 {
        check(active)?;
        let count = remaining.min(block.len() as u64) as usize;
        input.read_exact(&mut block[..count])?;
        digest.update(&block[..count]);
        if let Some(output) = &mut output {
            output.write_all(&block[..count])?;
        }
        remaining -= count as u64;
    }
    if input.read(&mut block[..1])? != 0 {
        return Err(invalid("file changed during backup"));
    }
    if let Some(output) = output {
        output.sync_all()?;
    }
    Ok((format!("{:x}", digest.finalize()), bytes))
}

fn managed(root: &Path, active: &dyn Fn() -> bool) -> io::Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    let mut queue = Vec::new();
    for folder in ["downloads", "assets/workspace", "presets/assets"] {
        let mut path = root.to_owned();
        for part in Path::new(folder).components() {
            path.push(part);
            match files::metadata(&path) {
                Ok(metadata) if metadata.is_dir() => (),
                Ok(_) => return Err(invalid("backup asset directory")),
                Err(e) if e.kind() == io::ErrorKind::NotFound => break,
                Err(e) => return Err(e),
            }
        }
        if path.is_dir() {
            queue.push(PathBuf::from(folder));
        }
    }
    let mut visited = 0;
    while let Some(folder) = queue.pop() {
        check(active)?;
        if folder.components().count() > 64 {
            return Err(invalid("backup directory depth"));
        }
        for entry in fs::read_dir(root.join(&folder))? {
            check(active)?;
            visited += 1;
            if visited > 20_000 {
                return Err(invalid("backup file count"));
            }
            let relative = folder.join(entry?.file_name());
            if relative.starts_with("assets/workspace/footage")
                || relative
                    .file_name()
                    .is_some_and(|name| name.to_string_lossy().starts_with('.'))
            {
                continue;
            }
            if files::metadata(&root.join(&relative))?.is_dir() {
                queue.push(relative);
            } else {
                files.push(relative);
            }
        }
    }
    Ok(files)
}

pub(super) fn scan(
    root: &Path,
    destination: Option<&Path>,
    active: &dyn Fn() -> bool,
) -> io::Result<Index> {
    let mut index = Index::new();
    let mut remaining = MAX_TOTAL;
    let documents = documents()
        .into_iter()
        .map(|name| (PathBuf::from(name), true));
    let assets = managed(root, active)?.into_iter().map(|path| (path, false));
    for (relative, document) in documents.chain(assets) {
        check(active)?;
        let source = match files::file(root, &relative) {
            Err(e) if document && e.kind() == io::ErrorKind::NotFound => continue,
            other => other?,
        };
        let name = portable(&relative)?;
        let target = destination.map(|parent| parent.join(&relative));
        let limit = if document { MAX_DOCUMENT } else { MAX_ASSET };
        let (hash, bytes) = transfer(&source, target.as_deref(), limit.min(remaining), active)?;
        remaining -= bytes;
        index.insert(name, hash);
    }
    Ok(index)
}
