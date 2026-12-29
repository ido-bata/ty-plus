//! Confirmation is specific to the exact registration shown on screen.
use crate::{selected_root, test_copy, Failed, Panel};
use std::path::{Path, PathBuf};
use ty_plus_commands::{Action, Asset, Preset};
pub use ty_plus_commands::{Approval, Ticket};
use ty_plus_workspace::library::{self, ChangeError};
pub use ty_plus_workspace::library::{Entry, Listing, Placement};

pub struct AnimationImport(ty_plus_workspace::library::AnimationImport);

impl AnimationImport {
    pub fn inspect(root: &Path, source: &Path) -> Result<Self, Failed> {
        ty_plus_workspace::library::AnimationImport::inspect(&test_copy(root)?, source)
            .map(Self)
            .map_err(|error| Failed::Unchanged(error.to_string()))
    }

    pub fn source(&self) -> &Path {
        self.0.source()
    }
    pub fn title(&self) -> &str {
        self.0.title()
    }
    pub fn size(&self) -> u64 {
        self.0.size()
    }

    pub fn register(self, root: &Path, active: impl Fn() -> bool) -> Result<Entry, Failed> {
        let current = test_copy(root)?;
        let valid = || active() && test_copy(root).is_ok_and(|selected| selected == current);
        self.0
            .register(&current, valid)
            .map_err(|error| match error {
                ChangeError::Partial(_) => Failed::Partial(
                    "The copy was saved. Review this file again to finish registration.".into(),
                ),
                other => failure(other),
            })
    }
}

pub fn entries(root: &Path) -> Result<Vec<Entry>, Failed> {
    library::entries(&selected_root(root)?).map_err(|error| Failed::Unchanged(error.to_string()))
}

pub fn browse(root: &Path, relative: &Path, active: &dyn Fn() -> bool) -> Result<Listing, Failed> {
    let selected = selected_root(root)?;
    let listing = library::browse(&selected, relative, active)
        .map_err(|error| Failed::Unchanged(error.to_string()))?;
    if !active() || selected_root(root)? != selected {
        return Err(Failed::Expired);
    }
    Ok(listing)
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
    if let Some(reason) = entry.unavailable {
        return Err(Failed::Unchanged(reason.into()));
    }
    if !entry.visible() {
        return Err(Failed::Changed);
    }
    panel.ask(removal(entry)).ok_or(Failed::Busy)
}

fn deletion(entry: &Entry) -> Action {
    Action::DeleteOriginal(Preset {
        id: entry.id.clone(),
        revision: entry.revision.clone(),
        asset: entry.path.as_ref().map(|path| Asset {
            path: PathBuf::from(path),
            revision: entry
                .digest
                .clone()
                .unwrap_or_else(|| entry.revision.clone()),
        }),
        members: entry.members.clone(),
    })
}

/// Deleting the managed original is a separate approval from removing the
/// registration. Only user-owned `assets/workspace` files qualify.
pub fn request_deletion(panel: &mut Panel, entry: &Entry) -> Result<Ticket, Failed> {
    if let Some(reason) = entry.unavailable {
        return Err(Failed::Unchanged(reason.into()));
    }
    if !entry.visible() {
        return Err(Failed::Changed);
    }
    if !entry
        .path
        .as_deref()
        .is_some_and(|path| path.starts_with("assets/workspace/"))
    {
        return Err(Failed::Unchanged(
            "This preset has no deletable managed original.".into(),
        ));
    }
    panel.ask(deletion(entry)).ok_or(Failed::Busy)
}

fn failure(error: ChangeError) -> Failed {
    match error {
        ChangeError::Expired => Failed::Expired,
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

pub fn confirm_deletion(root: &Path, approval: Approval) -> Result<(), Failed> {
    let current = entries(root)?;
    let find = |action: &Action| current.iter().find(|entry| deletion(entry) == *action);
    approval
        .dispatch(
            |action| find(action).map(deletion),
            |action| {
                library::delete_original(root, find(&action).ok_or(Failed::Changed)?, || true)
                    .map_err(failure)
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Destination {
    Animation,
    Script,
    Group,
    Recipe,
}

/// The Place button, storage command and panel must agree on how a tile opens.
pub fn destination(entry: &Entry) -> Result<Destination, &'static str> {
    if let Some(reason) = entry.unavailable {
        return Err(reason);
    }
    let extension = entry
        .path
        .as_deref()
        .and_then(|p| Path::new(p).extension())
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match (entry.kind.as_str(), extension.as_str()) {
        ("preset", "ffx") => Ok(Destination::Animation),
        ("script", "jsx" | "js") => Ok(Destination::Script),
        ("group", _) => Ok(Destination::Group),
        ("motion" | "easing", _) if entry.definition.is_some() => Ok(Destination::Recipe),
        ("script", _) => Err("Only standalone UTF-8 JSX and JS can be reviewed here."),
        _ => Err("This type cannot be used here yet. Existing placements are preserved."),
    }
}

#[derive(Default)]
pub struct PanelItems {
    pub recipes: Vec<Recipe>,
    pub other: Vec<Placement>,
}

impl PanelItems {
    pub fn matching(&self, query: &str) -> impl Iterator<Item = (usize, &Placement)> {
        let needle = query.trim().to_lowercase();
        self.other
            .iter()
            .enumerate()
            .filter(move |(_, p)| p.visible() && p.entry().title.to_lowercase().contains(&needle))
    }
}

pub fn panel_items(root: &Path, panel: u8) -> Result<PanelItems, Failed> {
    let mut items = PanelItems::default();
    for tile in library::panel_placements(&selected_root(root)?, panel)
        .map_err(|error| Failed::Unchanged(error.to_string()))?
    {
        match destination(tile.entry()) {
            Ok(Destination::Animation) => {} // load_ffx verifies the file and placement together.
            Ok(Destination::Recipe) => items.recipes.push(Recipe(tile)),
            _ => items.other.push(tile),
        }
    }
    Ok(items)
}

pub fn prepare_placements(root: &Path, active: impl Fn() -> bool) -> Result<(), Failed> {
    library::prepare_placements(&selected_root(root)?, active).map_err(|error| match error {
        ChangeError::Partial(error) => Failed::Partial(format!(
            "Some panels were upgraded. Reload to finish placing the remaining operations. {error}"
        )),
        error => failure(error),
    })
}

pub fn recipes(root: &Path, panel: u8) -> Result<Vec<Recipe>, Failed> {
    panel_items(root, panel).map(|items| items.recipes)
}

pub fn named_recipes(root: &Path) -> Result<Vec<Recipe>, Failed> {
    let items = library::named_recipes(&selected_root(root)?)
        .map_err(|error| Failed::Unchanged(error.to_string()))?;
    let mut recipes: Vec<_> = items.into_iter().map(Recipe).collect();
    recipes.sort_by(|a, b| (a.title(), a.identity()).cmp(&(b.title(), b.identity())));
    Ok(recipes)
}

fn stale() -> Failed {
    Failed::Unchanged("Preset changed or removed. Reload and review before applying.".into())
}

impl Recipe {
    pub fn placement_id(&self) -> Option<&str> {
        self.0.placement_id()
    }

    pub fn kind(&self) -> &str {
        &self.0.entry().kind
    }

    pub fn visible(&self) -> bool {
        self.0.visible()
    }

    pub fn title(&self) -> &str {
        &self.0.entry().title
    }

    pub fn identity(&self) -> (&str, &str) {
        let row = self.0.entry();
        (&row.id, self.0.registration_revision())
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
        if !self.visible() || selected_root(self.0.root())? != self.0.root() {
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
pub(crate) fn validate(kind: &str, bytes: &[u8]) -> Result<(), Failed> {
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
    create_while(root, title, new, || true)
}

pub fn create_while(
    root: &Path,
    title: &str,
    new: New,
    active: impl Fn() -> bool,
) -> Result<String, Failed> {
    let root = selected_root(root)?;
    if let New::Recipe {
        operation,
        definition,
    } = &new
    {
        validate(operation, definition.as_bytes())?;
    }
    let folder = matches!(new, New::Folder { .. });
    library::create_while(&root, title, new, active).map_err(|error| match error {
        ChangeError::Partial(error) if folder => Failed::Partial(format!(
            "Presets registered, groups incomplete. Reload and register the same folder again to finish. {error}"
        )),
        other => failure(other),
    })
}

pub fn edit(root: &Path, record: &Entry, change: Edit) -> Result<String, Failed> {
    let root = selected_root(root)?;
    if matches!(change, Edit::Place(_)) {
        destination(record).map_err(|message| Failed::Unchanged(message.into()))?;
    }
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
    let root = selected_root(root)?;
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

/// Include a group when an ordered member matches. Use the live list for
/// membership so a removed entry cannot survive in a separate search cache.
pub fn matching<'a>(entries: &'a [Entry], query: &str) -> Vec<&'a Entry> {
    let query = query.trim().to_lowercase();
    if query.is_empty() {
        return entries.iter().filter(|e| e.visible()).collect();
    }
    let found: std::collections::HashSet<_> = entries
        .iter()
        .filter(|entry| entry.visible())
        .filter(|entry| {
            [&entry.title, &entry.description, &entry.kind]
                .iter()
                .any(|part| part.to_lowercase().contains(&query))
                || entry
                    .path
                    .as_ref()
                    .is_some_and(|path| path.to_lowercase().contains(&query))
        })
        .map(|entry| &entry.id)
        .collect();
    entries
        .iter()
        .filter(|entry| entry.visible())
        .filter(|entry| {
            found.contains(&entry.id) || entry.members.iter().any(|id| found.contains(id))
        })
        .collect()
}

pub fn members<'a>(group: &Entry, entries: &'a [Entry]) -> Vec<&'a Entry> {
    if !group.visible() {
        return Vec::new();
    }
    let index: std::collections::HashMap<_, _> = entries
        .iter()
        .filter(|entry| entry.visible())
        .map(|entry| (&entry.id, entry))
        .collect();
    group
        .members
        .iter()
        .filter_map(|id| index.get(id).copied())
        .collect()
}
