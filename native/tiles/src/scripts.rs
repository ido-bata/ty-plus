//! One explicit approval for a single reviewed file and host selection.
//! No automatic retries, execution from a path or promise of undo.
use crate::{selected_root, Failed, Panel, Target};
use std::path::Path;
use ty_plus_commands::{Action, Approval, Asset, Preset, SelectedLayers, Ticket};
use ty_plus_workspace::{
    library::{script, Entry},
    presets::with_snapshot,
};

pub struct Review {
    entry: Entry,
    asset: Asset,
    target: Target,
}

fn action(entry: &Entry, asset: Asset, target: Target) -> Action {
    Action::Execute {
        preset: Preset {
            id: entry.id.clone(),
            revision: entry.revision.clone(),
            asset: Some(asset),
            members: Vec::new(),
        },
        target: SelectedLayers {
            project: target.project,
            composition: target.comp.to_string(),
            layers: target.layers.iter().map(ToString::to_string).collect(),
        },
    }
}

fn failed(error: std::io::Error) -> Failed {
    Failed::Unchanged(error.to_string())
}

impl Review {
    /// Read on a storage worker. The path is identified for review, never executed.
    pub fn inspect(root: &Path, entry: Entry, target: Target) -> Result<Self, Failed> {
        Self::inspect_with(root, entry, || Ok(target))
    }

    /// Resolve the file before asking AE for a selection. A review queued
    /// before removal must not even schedule a read on the AE thread.
    pub fn inspect_with(
        root: &Path,
        entry: Entry,
        read: impl FnOnce() -> Result<Target, Failed>,
    ) -> Result<Self, Failed> {
        if !entry.visible() {
            return Err(Failed::Changed);
        }
        let root = selected_root(root)?;
        with_snapshot(&root, || {
            let (path, revision, _) = script(&root, &entry).map_err(failed)?;
            let target = read()?;
            if target.layers.is_empty() {
                return Err(Failed::NoTarget);
            }
            Ok(Self {
                entry,
                asset: Asset { path, revision },
                target,
            })
        })
        .map_err(failed)?
    }

    pub fn asset(&self) -> &Asset {
        &self.asset
    }
    pub fn target(&self) -> &Target {
        &self.target
    }

    pub fn ask(&self, panel: &mut Panel) -> Result<Ticket, Failed> {
        if !self.entry.visible() {
            return Err(Failed::Changed);
        }
        panel
            .ask(action(&self.entry, self.asset.clone(), self.target.clone()))
            .ok_or(Failed::Busy)
    }

    /// Recheck both the registration and its bytes under the writer lock.
    /// The callback must return once AE acknowledges or fails this one request.
    pub fn run(
        self,
        root: &Path,
        approval: Approval,
        dispatch: impl FnOnce(Ready) -> Result<String, Failed>,
    ) -> Result<String, Failed> {
        if !self.entry.visible() {
            return Err(Failed::Changed);
        }
        let root = selected_root(root)?;
        let mut submitted = false;
        with_snapshot(&root, || {
            let (path, revision, source) = script(&root, &self.entry).map_err(failed)?;
            let asset = Asset { path, revision };
            if asset != self.asset {
                return Err(Failed::Changed);
            }
            submitted = true;
            dispatch(Ready {
                approval,
                asset,
                target: self.target,
                entry: self.entry,
                source,
            })
        })
        .map_err(|error| {
            if submitted {
                Failed::Unknown("Check the script's result in AE.".into())
            } else {
                failed(error)
            }
        })?
    }
}

pub struct Ready {
    approval: Approval,
    asset: Asset,
    target: Target,
    entry: Entry,
    source: String,
}

impl Ready {
    /// Invoke only on the AE thread. Read and check the selection before the host call.
    pub fn apply(
        self,
        read: impl FnOnce() -> Option<Target>,
        execute: impl FnOnce(&str) -> Result<String, Failed>,
    ) -> Result<String, Failed> {
        if !self.entry.visible() {
            return Err(Failed::Changed);
        }
        let reviewed = action(&self.entry, self.asset.clone(), self.target);
        self.approval.dispatch(
            |expected| {
                if expected != &reviewed {
                    // dispatch rejects a different proposal before any AE read.
                    return Some(reviewed);
                }
                read().map(|target| action(&self.entry, self.asset, target))
            },
            |approved| {
                if !self.entry.visible() {
                    return Err(Failed::Changed);
                }
                if !matches!(approved, Action::Execute { .. }) {
                    return Err(Failed::WrongCommand);
                }
                execute(&self.source)
            },
        )
    }
}
