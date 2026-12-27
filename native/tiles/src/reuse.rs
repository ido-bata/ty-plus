//! A reusable definition carries its storage identity, never a selection or permission.
use crate::{
    library::{Parameters, Recipe},
    settings::Settings,
    Failed, Request,
};
use ty_plus_operations::{easing::Curve, motion::Motion, Definition};

#[derive(Clone, Copy, Hash, PartialEq, Eq)]
pub enum Slot {
    Fade,
    Easing,
}

impl Slot {
    pub fn kind(self) -> &'static str {
        match self {
            Self::Fade => Motion::OPERATION,
            Self::Easing => Curve::OPERATION,
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            Self::Fade => "Saved fade",
            Self::Easing => "Saved easing",
        }
    }

    pub fn read(self, settings: &Settings) -> Result<Parameters, Failed> {
        let bytes = settings.get(self.kind())?.ok_or_else(|| {
            Failed::Unchanged(format!(
                "{} is empty. Save it in the editor first.",
                self.title()
            ))
        })?;
        match self {
            Self::Fade => Motion::load(bytes).map(Parameters::Fade),
            Self::Easing => Curve::load(bytes).map(Parameters::Easing),
        }
        .map_err(|message| Failed::Unchanged(message.into()))
    }
}

#[derive(Clone)]
pub enum Origin {
    Named(Box<Recipe>),
    Saved(Slot, Settings),
}

impl Origin {
    pub fn visible(&self) -> bool {
        match self {
            Self::Named(recipe) => recipe.visible(),
            Self::Saved(..) => true, // Storage is read on the worker before dispatch.
        }
    }

    pub fn title(&self) -> String {
        match self {
            Self::Named(recipe) => format!("{} · ID {}", recipe.title(), recipe.identity().0),
            Self::Saved(slot, _) => slot.title().to_owned(),
        }
    }
}

/// Used by every editor entry, including manual edits without a saved origin.
/// The AE callback must re-resolve the complete plan via Request::try_dispatch.
pub fn submit<P, T>(
    origin: Option<Origin>,
    request: Request<P>,
    host: impl FnOnce(Request<P>) -> Result<T, Failed>,
) -> Result<T, Failed> {
    let dispatch = || {
        request.check_active()?;
        host(request)
    };
    match origin {
        Some(Origin::Named(recipe)) => recipe.run(dispatch),
        Some(Origin::Saved(slot, settings)) => settings.with_current(slot.kind(), dispatch),
        None => dispatch(),
    }
}
