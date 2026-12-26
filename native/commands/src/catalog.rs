//! Loose-file selection follows resolveCatalogAssetLayout. The worker verifies the bytes.
use ty_plus_protocol::{
    OnlineCatalogAssetSelection, OnlineCatalogSearchItem, OnlineDownloadRequest,
};

#[derive(Debug, PartialEq, Eq)]
pub struct Selection {
    id: String,
    file: OnlineCatalogAssetSelection,
    preset_type: PresetType,
}

// Catalog files must have a positive safe integer size on the TypeScript side.
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PresetType {
    Script,
    Preset,
}

fn preset_type(name: &str) -> Option<PresetType> {
    let (stem, extension) = name.rsplit_once('.')?;
    if stem.is_empty() {
        return None;
    }
    match extension.to_ascii_lowercase().as_str() {
        "ffx" => Some(PresetType::Preset),
        "jsx" | "jsxbin" | "js" => Some(PresetType::Script),
        _ => None,
    }
}

impl Selection {
    pub fn from_detail(item: &OnlineCatalogSearchItem, index: usize) -> Option<Self> {
        let [file] = item.files.as_slice() else {
            return None;
        };
        let id = &item.content_id;
        if index != 0
            || matches!(id.as_str(), "" | "." | "..")
            || id.contains(['/', '\\'])
            || item.revision == 0
            || file.name.len() > 255
            || !file
                .name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
            || !(1..=MAX_SAFE_INTEGER).contains(&file.size)
            || file.sha256.len() != 64
            || !file.sha256.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return None;
        }
        Some(Self {
            preset_type: preset_type(&file.name)?,
            id: id.clone(),
            file: OnlineCatalogAssetSelection {
                revision: item.revision,
                file_name: file.name.clone(),
                size_bytes: file.size,
                sha256: file.sha256.clone(),
            },
        })
    }

    pub fn detail(&self) -> (&str, &OnlineCatalogAssetSelection) {
        (&self.id, &self.file)
    }

    pub fn preset_type(&self) -> PresetType {
        self.preset_type
    }

    pub fn destination(&self) -> String {
        format!(
            "downloads/{}-r{}/{}",
            self.id, self.file.revision, self.file.file_name
        )
    }

    pub(super) fn download(self) -> OnlineDownloadRequest {
        OnlineDownloadRequest {
            signed: None,
            destination: self.destination(),
            preset_id: Some(self.id),
            expected: Some(self.file),
        }
    }
}
