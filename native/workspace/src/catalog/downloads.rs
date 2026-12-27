//! The catalog ID identifies one registration across CEP and native callers.
//! The revision and filename come from the managed path, never from the title.
use crate::{
    catalog::Catalog,
    files::{self, invalid},
};
use std::{io, path::Path};

pub(crate) fn catalog_id(key: &str) -> io::Result<&str> {
    let (id, revision) = key
        .rsplit_once("-r")
        .ok_or_else(|| invalid("download key"))?;
    if !(1..=64).contains(&id.len())
        || id.starts_with('-')
        || id.ends_with('-')
        || !id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        || revision.starts_with('0')
        || !revision.bytes().all(|b| b.is_ascii_digit())
        || revision.parse::<u32>().is_err()
    {
        return Err(invalid("catalog ID or revision"));
    }
    Ok(id)
}

/// Call under the workspace snapshot lock, including just before registration.
/// This matches metadata only. The caller also verifies the actual asset bytes.
pub fn owner(root: &Path, key: &str, path: &Path, sha256: &str) -> io::Result<Option<String>> {
    let catalog = catalog_id(key)?;
    let relative = files::managed(root, path)?;
    let extension = relative
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let kind = match extension.to_ascii_lowercase().as_str() {
        "ffx" => "preset",
        "js" | "jsx" | "jsxbin" => "script",
        _ => return Err(invalid("download type")),
    };
    if relative.parent() != Some(Path::new("downloads").join(key).as_path()) {
        return Err(invalid("download destination"));
    }
    let mut owner = None;
    let mut local_reference = false;
    for (id, row) in Catalog::read(root, false)?.presets {
        let saved = Path::new(
            row["filePath"]
                .as_str()
                .ok_or_else(|| invalid("download path"))?,
        );
        let same_path = files::managed(root, saved).ok() == Some(relative);
        let native = row.get("nativeDownload");
        let legacy = row.pointer("/data/sourceCatalogId");
        let same_catalog = legacy.is_some_and(|v| v == catalog)
            || native
                .and_then(|v| v.as_str())
                .and_then(|s| s.rsplit_once("-r"))
                .is_some_and(|(id, _)| id == catalog);
        if !same_catalog {
            if same_path {
                if native.is_some() || legacy.is_some() {
                    return Err(invalid("another catalog item at this path"));
                }
                local_reference = true;
            }
            continue;
        }
        // A legacy CEP row has no digest. Matching its source ID, exact
        // revision path and type is necessary, and the caller checks bytes.
        if owner.is_some()
            || !same_path
            || row["type"] != kind
            || legacy.is_some_and(|v| v != catalog)
            || native.is_some_and(|v| v != key || row.get("nativeSha256").is_none())
            || row
                .get("nativeSha256")
                .is_some_and(|v| !v.as_str().is_some_and(|s| s.eq_ignore_ascii_case(sha256)))
        {
            return Err(invalid(
                "ambiguous or changed catalog registration; review the library",
            ));
        }
        owner = Some(id);
    }
    if owner.is_none() && local_reference {
        return Err(invalid("existing local registration; review the library"));
    }
    Ok(owner)
}
