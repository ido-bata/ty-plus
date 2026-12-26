//! The operation worker resolves signed URLs, verifies bytes and owns storage.
use ty_plus_protocol::{
    OnlineCatalogAssetSelection, OnlineCatalogSearchItem, OnlineDownloadRequest,
};

#[derive(Debug, PartialEq, Eq)]
pub struct Selection {
    id: String,
    file: OnlineCatalogAssetSelection,
}

fn segment(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 255
        && !value.ends_with('.')
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

impl Selection {
    pub fn from_detail(item: &OnlineCatalogSearchItem, index: usize) -> Option<Self> {
        let file = item.files.get(index)?;
        Self::new(
            item.content_id.clone(),
            OnlineCatalogAssetSelection {
                revision: item.revision,
                file_name: file.name.clone(),
                size_bytes: file.size,
                sha256: file.sha256.clone(),
            },
        )
    }

    fn new(id: String, file: OnlineCatalogAssetSelection) -> Option<Self> {
        if !segment(&id)
            || !segment(&file.file_name)
            || file.revision == 0
            || file.size_bytes == 0
            || file.sha256.len() != 64
            || !file.sha256.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return None;
        }
        Some(Self { id, file })
    }

    pub fn detail(&self) -> (&str, &OnlineCatalogAssetSelection) {
        (&self.id, &self.file)
    }

    pub(super) fn download(self) -> OnlineDownloadRequest {
        OnlineDownloadRequest {
            signed: None,
            destination: format!(
                "downloads/{}-r{}/{}",
                self.id, self.file.revision, self.file.file_name
            ),
            preset_id: Some(self.id),
            expected: Some(self.file),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Action, Panel};

    #[test]
    fn download_pins_the_confirmed_asset_without_host_execution() {
        let file = OnlineCatalogAssetSelection {
            revision: 1,
            file_name: "work-area.jsx".into(),
            size_bytes: 2541,
            sha256: "00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98".into(),
        };
        assert!(Selection::new("../escape".into(), file.clone()).is_none());
        for name in ["..", "../escape", "C:\\escape", "a/b", ""] {
            assert!(Selection::new(
                "work-area".into(),
                OnlineCatalogAssetSelection {
                    file_name: name.into(),
                    ..file.clone()
                }
            )
            .is_none());
        }
        let selection = Selection::new("work-area".into(), file.clone()).unwrap();
        let mut panel = Panel::default();
        panel.set_visible(true);
        let ticket = panel.ask(Action::Download(selection)).unwrap();
        let request = panel.answer(&ticket, true).unwrap().download().unwrap();
        assert_eq!(request.destination, "downloads/work-area-r1/work-area.jsx");
        assert_eq!(request.expected, Some(file));
        assert!(request.signed.is_none());
        assert_eq!(request.preset_id.as_deref(), Some("work-area"));
        assert!(panel.answer(&ticket, true).is_none());
    }
}
