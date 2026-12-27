//! Read and revalidate animation tiles on a storage worker.
use crate::{
    catalog::Catalog,
    files,
    layout::{geometry, Layout, Rect},
    library::Visibility,
};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::File,
    io,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FfxTile {
    pub panel: u8,
    visible: Visibility,
    placement: Visibility,
    pub placement_id: String,
    pub preset_id: String,
    pub title: String,
    pub rect: Rect,
    pub revision: String,
    pub unavailable: Option<String>,
}

impl FfxTile {
    pub fn current(&self) -> bool {
        self.visible.current() && self.placement.current()
    }
}

fn fingerprint(
    root: &Path,
    path: &Path,
    record: &serde_json::Value,
    panel: u8,
) -> io::Result<(PathBuf, String)> {
    let relative = files::managed(root, path)?;
    let asset = files::file(root, relative)?;
    let mut hash = Sha256::new();
    hash.update([panel]);
    hash.update(asset.as_os_str().as_encoded_bytes());
    hash.update([0]);
    hash.update(record.to_string().as_bytes());
    hash.update([0]);
    let mut bytes = Sha256::new();
    let size = io::copy(&mut File::open(&asset)?, &mut bytes)?;
    if size == 0 {
        return Err(files::invalid("empty animation preset"));
    }
    let digest = bytes.finalize();
    if let Some(expected) = record.get("nativeSha256") {
        if expected.as_str() != Some(format!("{digest:x}").as_str()) {
            return Err(files::invalid("changed preset bytes"));
        }
    }
    hash.update(digest);
    Ok((asset, format!("{:x}", hash.finalize())))
}

fn inspect(
    root: &Path,
    panel: u8,
    only: Option<&str>,
) -> io::Result<Vec<(FfxTile, Option<PathBuf>)>> {
    let root = files::root(root)?;
    let catalog = Catalog::read(&root, false)?;
    let Some(layout) = Layout::read(&root, panel)? else {
        return Ok(Vec::new());
    };
    let mut cache = HashMap::new();
    let mut result = Vec::new();
    for (cell, preset_id) in catalog.placements(&layout)? {
        let placement_id = cell["id"].as_str().unwrap();
        if only.is_some_and(|expected| expected != placement_id) {
            continue;
        }
        let Some(record) = catalog.presets.get(preset_id) else {
            // An explicit grid reference may belong to a named operation.
            continue;
        };
        let path = Path::new(record["filePath"].as_str().unwrap());
        if record["type"] != "preset"
            || !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("ffx"))
        {
            continue;
        }
        let title = record["title"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| path.file_stem().and_then(|s| s.to_str()))
            .unwrap_or("Animation preset");
        let info = cache
            .entry(preset_id)
            .or_insert_with(|| fingerprint(&root, path, record, panel));
        let (asset, revision, unavailable) = match info {
            Ok((file, revision)) => (Some(file.clone()), revision.clone(), None),
            Err(e) => (
                None,
                String::new(),
                Some(match e.kind() {
                    io::ErrorKind::NotFound => "Restore the missing preset and reload.".to_owned(),
                    _ => e.to_string(),
                }),
            ),
        };
        result.push((
            FfxTile {
                panel,
                visible: Visibility::bind(&root, preset_id),
                placement: Visibility::placement(&root, panel, placement_id),
                placement_id: placement_id.to_owned(),
                preset_id: preset_id.to_owned(),
                title: title.to_owned(),
                rect: geometry(cell).unwrap(),
                revision,
                unavailable,
            },
            asset,
        ));
    }
    Ok(result)
}

pub fn load_ffx(root: &Path, panel: u8) -> io::Result<Vec<FfxTile>> {
    // Bind every tile to its registration while removal is still excluded.
    let root = files::root(root)?;
    let mut tiles = crate::lock::snapshot(&root, || inspect(&root, panel, None))?
        .into_iter()
        .map(|(tile, _)| tile)
        .collect::<Vec<_>>();
    tiles.sort_by_key(|tile| (tile.rect.y, tile.rect.x));
    Ok(tiles)
}

/// Keep cooperating writers out between validation and the return from AE.
/// Call only on a worker. The callback must not wait for another storage operation.
pub fn with_snapshot<T>(root: &Path, use_copy: impl FnOnce() -> T) -> io::Result<T> {
    crate::lock::snapshot(&files::root(root)?, || Ok(use_copy()))
}

/// Re-read the selected placement, metadata and bytes. Never retarget an old click.
pub fn resolve_ffx(root: &Path, panel: u8, expected: &FfxTile) -> io::Result<PathBuf> {
    let changed = || files::invalid("preset changed or removed; reload before applying");
    if !expected.current() {
        return Err(changed());
    }
    let (current, path) = inspect(root, panel, Some(&expected.placement_id))?
        .pop()
        .ok_or_else(changed)?;
    if let Some(reason) = current.unavailable.as_ref() {
        return Err(io::Error::other(reason.clone()));
    }
    if current != *expected {
        return Err(changed());
    }
    path.ok_or_else(changed)
}
