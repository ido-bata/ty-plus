//! Confirmation is specific to the exact registration shown on screen.
use crate::{test_copy, Failed, Panel};
use std::path::Path;
use ty_plus_commands::{Action, Preset};
pub use ty_plus_commands::{Approval, Ticket};
pub use ty_plus_workspace::library::Entry;
use ty_plus_workspace::library::{self, ChangeError};

pub fn entries(root: &Path) -> Result<Vec<Entry>, Failed> {
    library::entries(&test_copy(root)?).map_err(|error| Failed::Unchanged(error.to_string()))
}

fn removal(entry: &Entry) -> Action {
    Action::Unregister(Preset {
        id: entry.id.clone(),
        revision: entry.revision.clone(),
        asset: None,
        members: entry.members.clone(),
    })
}

pub fn request_removal(panel: &mut Panel, entry: &Entry) -> Result<Ticket, Failed> {
    panel.ask(removal(entry)).ok_or(Failed::Busy)
}

fn failure(error: ChangeError) -> Failed {
    match error {
        ChangeError::Unchanged(error) => Failed::Unchanged(error.to_string()),
        ChangeError::Partial(error) => Failed::Partial(format!(
            "Some references changed. Reload the library. {error}"
        )),
        ChangeError::Unknown(error) => Failed::Unknown(format!("Check the saved library. {error}")),
    }
}

pub fn confirm_removal(root: &Path, approval: Approval) -> Result<(), Failed> {
    let current = entries(root)?;
    let find = |action: &Action| current.iter().find(|entry| removal(entry) == *action);
    approval
        .dispatch(
            |action| find(action).map(removal),
            |action| {
                library::unregister(root, find(&action).ok_or(Failed::Changed)?).map_err(failure)
            },
        )
        .map_err(|error| {
            if error == Failed::NoTarget {
                Failed::Changed
            } else {
                error
            }
        })
}

use crate::settings::Settings;
use ty_plus_operations::{easing::Curve, motion::Motion, Definition};
pub use ty_plus_workspace::library::{register_download, Edit, New};

/// A tile opens the editor. A fresh host preview is still required to apply.
#[derive(Clone)]
pub struct Recipe(library::Placement);

pub enum Parameters {
    Fade(Motion),
    Easing(Curve),
}

pub fn recipes(root: &Path, panel: u8) -> Result<Vec<Recipe>, Failed> {
    library::recipe_placements(&test_copy(root)?, panel)
        .map(|items| items.into_iter().map(Recipe).collect())
        .map_err(|error| Failed::Unchanged(error.to_string()))
}

fn stale() -> Failed {
    Failed::Unchanged("Preset changed or removed. Reload and review before applying.".into())
}

impl Recipe {
    pub fn visible(&self) -> bool {
        self.0.visible()
    }

    pub fn title(&self) -> &str {
        &self.0.entry().title
    }

    pub fn identity(&self) -> (&str, &str) {
        let row = self.0.entry();
        (&row.id, &row.revision)
    }

    pub fn parameters(&self) -> Result<Parameters, Failed> {
        if !self.visible() {
            return Err(stale());
        }
        let entry = self.0.entry();
        let bytes = entry
            .definition
            .as_deref()
            .ok_or(Failed::WrongCommand)?
            .as_bytes();
        match entry.kind.as_str() {
            "motion" => Motion::load(bytes).map(Parameters::Fade),
            "easing" => Curve::load(bytes).map(Parameters::Easing),
            _ => return Err(Failed::WrongCommand),
        }
        .map_err(|message| Failed::Unchanged(message.into()))
    }

    pub fn run<T>(&self, dispatch: impl FnOnce() -> Result<T, Failed>) -> Result<T, Failed> {
        if !self.visible() || test_copy(self.0.root())? != self.0.root() {
            return Err(stale());
        }
        let mut sent = false;
        self.0
            .with_current(|| {
                sent = true;
                dispatch()
            })
            .map_err(|error| {
                if sent {
                    Failed::Unknown(error.to_string())
                } else {
                    Failed::Unchanged(error.to_string())
                }
            })?
            .ok_or_else(stale)?
    }
}

/// Reject unknown versions, wrong operations and invalid curve parameters before
/// changing even a different saved slot. Retain the original recipe bytes.
fn validate(kind: &str, bytes: &[u8]) -> Result<(), Failed> {
    match kind {
        "easing" => Curve::load(bytes).map(|_| ()),
        "motion" => Motion::load(bytes).map(|_| ()),
        _ => return Err(Failed::WrongCommand),
    }
    .map_err(|error| Failed::Unchanged(error.to_owned()))
}

fn saved(root: &Path, kind: &str) -> Result<String, Failed> {
    let settings = Settings::read(root);
    let bytes = settings.get(kind)?.ok_or_else(|| {
        Failed::Unchanged("Save settings in the corresponding editor first.".into())
    })?;
    validate(kind, bytes)?;
    String::from_utf8(bytes.to_owned())
        .map_err(|_| Failed::Unchanged("Invalid saved operation.".into()))
}

pub fn create(root: &Path, title: &str, new: New) -> Result<String, Failed> {
    let root = test_copy(root)?;
    if let New::Recipe {
        operation,
        definition,
    } = &new
    {
        validate(operation, definition.as_bytes())?;
    }
    library::create(&root, title, new).map_err(failure)
}

pub fn edit(root: &Path, record: &Entry, change: Edit) -> Result<String, Failed> {
    let root = test_copy(root)?;
    if let Edit::Replace(definition) = &change {
        validate(&record.kind, definition.as_bytes())?;
    }
    library::edit(&root, record, change).map_err(failure)
}

pub fn capture_settings(root: &Path, title: &str, kind: &str) -> Result<String, Failed> {
    let definition = saved(root, kind)?;
    create(
        root,
        title,
        New::Recipe {
            operation: kind.to_owned(),
            definition,
        },
    )
}

pub fn update_settings(root: &Path, record: &Entry) -> Result<String, Failed> {
    edit(root, record, Edit::Replace(saved(root, &record.kind)?))
}

/// Restore settings only. The editor must still present a fresh AE target.
pub fn restore_settings(
    root: &Path,
    expected: &Entry,
    active: impl FnOnce() -> bool,
) -> Result<(), Failed> {
    let root = test_copy(root)?;
    let definition = expected
        .definition
        .as_deref()
        .ok_or(Failed::WrongCommand)?
        .as_bytes();
    validate(&expected.kind, definition)?;
    let settings = Settings::read(&root);
    if let Some(previous) = settings.get(&expected.kind)? {
        validate(&expected.kind, previous)?;
    }
    let mut changed = false;
    let result = settings.replace(&expected.kind, definition, || {
        changed = !library::current(&root, expected);
        !changed && active()
    });
    if changed {
        return Err(Failed::Changed);
    }
    result.map(|_| ())
}
