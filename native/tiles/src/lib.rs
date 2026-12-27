//! The panel and headless tests share the same input and asynchronous handoff.
#![forbid(unsafe_code)]
#[cfg(all(test, feature = "installed"))]
extern crate self as ty_plus_tiles;
#[cfg(all(test, feature = "installed"))]
#[path = "../tests/proof/appearance.rs"]
pub mod appearance;
#[cfg(all(test, feature = "installed"))]
pub use appearance::dock;

pub mod catalog;
pub mod library;
pub mod notifications;
pub mod preview;
pub mod reuse;
pub mod scripts;
pub mod settings;
pub mod updates;
mod worker;
use std::path::{Path, PathBuf};
pub use ty_plus_commands::{Failed, Panel, Request};
pub use ty_plus_workspace::preferences;
use ty_plus_workspace::presets::resolve_ffx;
pub use ty_plus_workspace::presets::FfxTile;

/// Resolve the storage authority before opening a layout or its lock.
pub fn load_ffx(root: &Path, panel: u8) -> std::io::Result<Vec<FfxTile>> {
    let root = selected_root(root).map_err(|error| std::io::Error::other(reason(error)))?;
    ty_plus_workspace::presets::load_ffx(&root, panel)
}

/// Choose a workspace copy and manage its panel layouts.
pub mod workspace;

/// Product builds never consult a marker or a developer's preference.
pub fn selected_root(root: &Path) -> Result<PathBuf, Failed> {
    if cfg!(feature = "installed") {
        return workspace::running()?
            .workspace()
            .map_err(|_| Failed::Expired)
            .and_then(|selected| {
                if selected == root {
                    Ok(selected.to_owned())
                } else {
                    Err(Failed::Expired)
                }
            });
    }
    test_copy(root)
}

/// Deliberate opt-in for a migrated, isolated development copy only.
pub fn test_copy(root: &Path) -> Result<PathBuf, Failed> {
    if cfg!(feature = "installed") {
        return Err(Failed::Expired);
    }
    let missing = || Failed::Unchanged("Choose a marked, isolated test copy.".into());
    let marker = root.join(".ty-plus-test-copy");
    if !root.is_absolute()
        || !root.symlink_metadata().is_ok_and(|m| m.is_dir())
        || !marker
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() == 0)
    {
        return Err(missing());
    }
    root.canonicalize().map_err(|_| missing())
}

pub fn search<'a>(tiles: &'a [FfxTile], query: &str) -> impl Iterator<Item = &'a FfxTile> {
    let query = query.trim().to_lowercase();
    tiles
        .iter()
        .filter(move |tile| tile.current() && tile.title.to_lowercase().contains(&query))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Target {
    pub project: String,
    pub comp: u32,
    pub layers: Vec<u32>,
    /// Host time, frame duration and frame rate at the moment of the request.
    pub position: String,
}

pub struct Activation {
    tile: FfxTile,
    request: Request<Target>,
}

impl Activation {
    pub fn run(
        self,
        root: &Path,
        dispatch: impl FnOnce(Ready) -> Result<String, Failed>,
    ) -> Result<String, Failed> {
        let root = selected_root(root)?;
        let mut submitted = false;
        ty_plus_workspace::presets::with_snapshot(&root, || {
            let ready = self.resolve_selected(&root)?;
            submitted = true;
            dispatch(ready)
        })
        .map_err(|e| {
            if submitted {
                Failed::Unknown(e.to_string())
            } else {
                Failed::Unchanged(e.to_string())
            }
        })?
    }

    pub fn input(
        panel: &mut Panel,
        tile: &FfxTile,
        double_clicked: bool,
        read: impl FnOnce() -> Result<Target, Failed>,
    ) -> Result<Option<Self>, Failed> {
        if !double_clicked {
            return Ok(None);
        }
        if !tile.current() {
            return Err(Failed::Changed);
        }
        if let Some(reason) = &tile.unavailable {
            return Err(Failed::Unchanged(reason.clone()));
        }
        let target = read()?;
        if target.layers.is_empty() {
            return Err(Failed::NoTarget);
        }
        if target.position.is_empty() {
            return Err(Failed::Unchanged("Cannot verify composition time.".into()));
        }
        Ok(Some(Self {
            tile: tile.clone(),
            request: panel.begin(target)?,
        }))
    }

    /// Run on the storage worker. resolve_ffx compares placement, record and asset bytes.
    pub fn resolve(self, root: &Path) -> Result<Ready, Failed> {
        self.resolve_selected(&selected_root(root)?)
    }

    fn resolve_selected(self, root: &Path) -> Result<Ready, Failed> {
        let file = resolve_ffx(root, self.tile.panel, &self.tile)
            .map_err(|e| Failed::Unchanged(e.to_string()))?
            .into_os_string()
            .into_string()
            .map_err(|_| Failed::Unchanged("Invalid preset path.".into()))?;
        // Hashing may outlive the selected generation. Recheck on the
        // storage worker before handing a single request to the AE thread.
        selected_root(root)?;
        Ok(Ready {
            tile: self.tile,
            file,
            request: self.request,
        })
    }
}

pub struct Ready {
    tile: FfxTile,
    file: String,
    request: Request<Target>,
}

impl Ready {
    /// Consume once on the AE thread. Neither redraw nor an error retries the write.
    pub fn apply(
        self,
        read: impl FnOnce() -> Option<Target>,
        apply: impl FnOnce(String, Target) -> Result<String, Failed>,
    ) -> Result<String, Failed> {
        if !self.tile.current() {
            return Err(Failed::Changed);
        }
        self.request.dispatch(
            |_| read(),
            |current| {
                if !self.tile.current() {
                    return Err(Failed::Changed);
                }
                apply(self.file, current)
            },
        )
    }
}

pub fn reason(error: Failed) -> String {
    match error {
        Failed::Hidden | Failed::Expired => "Panel closed. Try again.".into(),
        Failed::Busy => "Another operation is in progress.".into(),
        Failed::Changed => "Selection, time or preset changed. Review and retry.".into(),
        Failed::NoTarget => "Open a composition and select layers.".into(),
        Failed::WrongCommand => "Unsupported operation.".into(),
        Failed::Unchanged(message) => message,
        Failed::Partial(message) => format!("Some layers changed. {message}"),
        Failed::Unknown(message) => format!("Check the result in AE. {message}"),
    }
}
