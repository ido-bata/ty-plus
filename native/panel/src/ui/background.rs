//! Per-panel workspace background: the saved document, its decoded images and
//! the last composited surface. Loading runs on the storage worker inside
//! `Shelf::read`; compositing and display happen on the UI thread.
use cpui::Bitmap;
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, Mutex},
};
use ty_plus_tiles::workspace::background::{self, Background};

/// Decoded pixels keyed by the document's `imagePath` string.
pub(crate) type Images = BTreeMap<String, (u32, u32, Vec<u8>)>;

pub(crate) struct Data {
    doc: Background,
    images: Images,
    signature: String,
    surface: Mutex<Option<(String, u32, u32, Bitmap)>>,
}

impl super::grid::Backdrop for Data {
    /// Composite `doc` at `width`×`height` device pixels over `base`, reusing
    /// the last bitmap while document, size and scale are unchanged.
    fn bitmap(&self, width: u32, height: u32, scale: f32, base: [u8; 3]) -> Option<Bitmap> {
        if let Some((signature, w, h, bitmap)) = &*self.surface.lock().ok()? {
            if signature == &self.signature && *w == width && *h == height {
                return Some(bitmap.clone());
            }
        }
        let images = &self.images;
        let lookup = |path: &str| images.get(path).cloned();
        let (w, h, rgba) = background::surface(&self.doc, width, height, scale, base, &lookup)?;
        let bitmap = Bitmap::from_rgba(w, h, rgba)?;
        if let Ok(mut slot) = self.surface.lock() {
            *slot = Some((self.signature.clone(), w, h, bitmap.clone()));
        }
        Some(bitmap)
    }
}

/// Read the panel's saved background and decode its managed image layers.
/// A missing or damaged document, and any image that fails the managed-file
/// checks, simply leaves that part unpainted — the file is never modified.
pub(crate) fn load(root: &Path, panel: u8) -> Option<Arc<Data>> {
    let doc = background::read(root, panel).ok().flatten()?;
    let mut images = Images::new();
    for layer in doc.enabled() {
        if images.len() >= 16 {
            break;
        }
        let Some(path) = layer.image_path.as_deref().map(str::trim) else {
            continue;
        };
        if path.is_empty() || layer.image_source == Some(background::Source::Url) {
            continue;
        }
        if images.contains_key(path) {
            continue;
        }
        if let Ok(image) = ty_plus_tiles::preview::surface(root, Path::new(path)) {
            images.insert(path.to_owned(), (image.width, image.height, image.rgba));
        }
    }
    Some(Arc::new(Data {
        signature: format!("{doc:?}"),
        doc,
        images,
        surface: Mutex::new(None),
    }))
}
