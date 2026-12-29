//! The shelf and Quick use the same controls. Opening one never approves an edit.
use super::navigation::labels::tr;
use cpui::{Locale, Rect, Ui};
use std::collections::BTreeMap;
use ty_plus_tiles::{
    library::{Parameters, Recipe},
    reason,
    reuse::{Origin, Slot},
    settings::Settings,
    Failed,
};

pub struct Choice {
    pub origin: Origin,
    pub parameters: Parameters,
}

impl Choice {
    /// Bind the editor to the actual grid instance or the unplaced Quick
    /// registration. A shared title never selects an operation.
    pub fn from_recipe(recipe: &Recipe) -> Result<Self, Failed> {
        Ok(Self {
            parameters: recipe.parameters()?,
            origin: Origin::Named(Box::new(recipe.clone())),
        })
    }
}

pub fn saved(
    ui: &mut Ui<'_>,
    settings: Result<&Settings, Failed>,
    quick: bool,
    busy: bool,
    mut observe: impl FnMut(Slot, Rect),
) -> Option<Choice> {
    if quick {
        ui.heading(tr(ui, "Quick actions")).w_fill();
        ui.text(tr(ui, "Review the current selection before applying."))
            .w_fill();
    }
    let settings = match settings {
        Ok(settings) => settings,
        Err(error) => {
            if quick {
                ui.text(tr(ui, &reason(error))).w_fill();
            }
            return None;
        }
    };
    for slot in [Slot::Fade, Slot::Easing] {
        let parameters = slot.read(settings);
        if !quick && matches!(settings.get(slot.kind()), Ok(None)) {
            continue;
        }
        let bytes = settings.get(slot.kind()).ok().flatten();
        let response = ui.key((slot, bytes), |ui| {
            ui.button(tr(ui, slot.title()))
                .small()
                .ghost()
                .w_fill()
                .disabled(busy || parameters.is_err())
                .response()
        });
        observe(slot, response.rect());
        match parameters {
            Err(error) => {
                ui.text(tr(ui, &reason(error))).text_sm().muted().w_fill();
            }
            Ok(parameters) => {
                if let Parameters::Fade(fade) = &parameters {
                    let summary = if ui.locale() == Locale::ja() {
                        format!("間隔 {} f・長さ {} f", fade.interval, fade.duration)
                    } else {
                        format!("{} f apart · {} f long", fade.interval, fade.duration)
                    };
                    ui.text(summary).text_sm().muted().self_center();
                }
                if response.clicked() && !busy {
                    return Some(Choice {
                        origin: Origin::Saved(slot, settings.clone()),
                        parameters,
                    });
                }
            }
        }
    }
    None
}

pub fn search(ui: &mut Ui<'_>, items: Result<&[Recipe], &Failed>, query: &mut String) {
    ui.heading(tr(ui, "Named operations")).w_fill();
    if let Ok(items) = items {
        if items.is_empty() {
            ui.text(tr(ui, "Name a saved operation in Library."))
                .w_fill();
        } else {
            let hint = tr(ui, "Find an operation");
            ui.text_input(query).placeholder(hint).w_fill().response();
        }
    }
}

/// Only same-name registrations need an extra line. The full ID, rather than
/// the list index, disambiguates them across sorting and workspace reloads.
pub fn named(
    ui: &mut Ui<'_>,
    items: Result<&[Recipe], &Failed>,
    query: &str,
    busy: bool,
    mut observe: impl FnMut(&str, Rect),
) -> Option<Choice> {
    let items = match items {
        Ok(items) => items,
        Err(error) => {
            ui.text(tr(ui, &reason(error.clone()))).w_fill();
            return None;
        }
    };
    let query = query.trim().to_lowercase();
    let mut titles = BTreeMap::new();
    for recipe in items.iter().filter(|p| p.visible()) {
        *titles.entry(recipe.title()).or_insert(0_usize) += 1;
    }
    let mut matched = false;
    for (index, recipe) in items.iter().enumerate() {
        if !recipe.visible() || !recipe.title().to_lowercase().contains(&query) {
            continue;
        }
        let (id, revision) = recipe.identity();
        matched = true;
        if titles.get(recipe.title()).is_some_and(|n| *n > 1) {
            ui.text(format!("ID {id}")).text_sm().muted().w_fill();
        }
        let parameters = recipe.parameters();
        let label = match &parameters {
            Ok(Parameters::Fade(_)) => "Review fade",
            Ok(Parameters::Easing(_)) => "Review easing",
            Err(_) => "Unavailable",
        };
        ui.text(recipe.title()).w_fill();
        let response = ui.key((index, id, revision), |ui| {
            ui.button(tr(ui, label))
                .w_fill()
                .disabled(busy || parameters.is_err())
                .response()
        });
        observe(id, response.rect());
        match parameters {
            Ok(_) if response.clicked() && !busy => match Choice::from_recipe(recipe) {
                Ok(choice) => return Some(choice),
                Err(error) => {
                    ui.text(reason(error)).w_fill();
                }
            },
            Err(error) => {
                ui.text(tr(ui, &reason(error))).w_fill();
            }
            _ => {}
        }
    }
    if !matched && !query.is_empty() {
        ui.text(tr(ui, "No matching named operations.")).w_fill();
    }
    None
}
