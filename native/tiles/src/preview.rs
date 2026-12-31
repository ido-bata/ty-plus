//! Resolve managed library thumbnails on a storage worker. Decode only a still
//! frame, retaining the original image reference for the user's next edit.
use crate::{
    library::{self, Edit, Entry},
    selected_root, Failed,
};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{Cursor, Read},
    path::Path,
};
use ty_plus_workspace::assets;

const ENCODED: u64 = 8 << 20;
const DECODED: u64 = 32 << 20;
const EDGE: u32 = 2048;
const THUMBNAIL: u32 = 64;

#[derive(Debug)]
pub struct Preview {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub path: String,
    digest: String,
}

fn unavailable() -> Failed {
    Failed::Unchanged(
        "Check the managed PNG, GIF, JPEG or WebP file. Maximum 8 MiB and 2048 px per side.".into(),
    )
}

fn decode(root: &Path, path: &Path, thumbnail: bool) -> Result<Preview, Failed> {
    let file = assets::managed_file(root, path).map_err(|_| unavailable())?;
    let format = ImageFormat::from_path(&file).map_err(|_| unavailable())?;
    if !matches!(
        format,
        ImageFormat::Png | ImageFormat::Gif | ImageFormat::Jpeg | ImageFormat::WebP
    ) {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    File::open(file)
        .and_then(|f| f.take(ENCODED + 1).read_to_end(&mut bytes))
        .map_err(|_| unavailable())?;
    if bytes.len() as u64 > ENCODED || image::guess_format(&bytes).ok() != Some(format) {
        return Err(unavailable());
    }
    let mut reader = ImageReader::with_format(Cursor::new(&bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(EDGE);
    limits.max_image_height = Some(EDGE);
    limits.max_alloc = Some(DECODED);
    reader.limits(limits);
    let decoder = reader.into_decoder().map_err(|_| unavailable())?;
    let (width, height) = decoder.dimensions();
    if !(1..=EDGE).contains(&width)
        || !(1..=EDGE).contains(&height)
        || decoder.total_bytes() > DECODED
    {
        return Err(unavailable());
    }
    let image = DynamicImage::from_decoder(decoder).map_err(|_| unavailable())?;
    if image.as_bytes().len() as u64 > DECODED {
        return Err(unavailable());
    }
    let small = if thumbnail {
        image.thumbnail(THUMBNAIL, THUMBNAIL).into_rgba8()
    } else {
        image.into_rgba8()
    };
    Ok(Preview {
        width: small.width(),
        height: small.height(),
        rgba: small.into_raw(),
        path: path.display().to_string(),
        digest: format!("{:x}", Sha256::digest(&bytes)),
    })
}

/// An explicit image wins over a derived sibling. Do not silently substitute a
/// different file when the chosen image is missing, corrupt or unsupported.
pub fn read(root: &Path, entry: &Entry) -> Result<Option<Preview>, Failed> {
    let root = selected_root(root)?;
    if let Some(image) = entry.picture.as_deref().or(entry.icon.as_deref()) {
        return decode(&root, Path::new(image), true).map(Some);
    }
    if let Some(file) = &entry.path {
        let paths = assets::siblings(&root, Path::new(file)).map_err(|_| unavailable())?;
        if let Some(path) = paths.first() {
            return decode(&root, path, true).map(Some);
        }
    }
    Ok(None)
}

/// Full-resolution pixels for a managed image used as a surface, not a
/// thumbnail. Same managed-file and format limits as `read`.
pub fn surface(root: &Path, path: &Path) -> Result<Preview, Failed> {
    decode(&selected_root(root)?, path, false)
}

pub fn replace(root: &Path, entry: &Entry, path: &Path, icon: bool) -> Result<String, Failed> {
    let preview = decode(&selected_root(root)?, path, true)?;
    library::edit(
        root,
        entry,
        Edit::Picture {
            path: path.to_owned(),
            sha256: preview.digest,
            icon,
        },
    )
}
