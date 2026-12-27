//! Layout commands share a panel's selection. They never enter the AE undo stack.
use super::{grid::Tab, navigation::labels::tr};
use cpui::{Response, Ui};
use ty_plus_tiles::workspace::Change;

pub fn edit(
    ui: &mut Ui<'_>,
    tab: &mut Tab,
    busy: bool,
    mut observe: impl FnMut(&'static str, Response),
) -> Option<Change> {
    let board = tab.board.as_ref()?;
    if !tab.unlocked {
        tab.detaching = None;
        return None;
    }
    let mut edit = None;
    ui.heading(tr(ui, "Edit layout")).w_fill();
    let mut button = |ui: &mut Ui<'_>, name: &'static str, change: Change| {
        let response = ui.button(tr(ui, name)).disabled(busy).w_fill().response();
        observe(name, response);
        if response.clicked() && !busy {
            edit = Some(change);
        }
    };
    ui.row().gap(4).w_fill().children(|ui| {
        button(ui, "Undo layout", Change::Undo);
        button(ui, "Redo layout", Change::Redo);
    });
    if let Some((id, rect)) = &mut tab.selected {
        ui.text(format!("Position and size · {id}")).w_fill();
        ui.key(("position", id.as_str()), |ui| {
            for (label, value, min) in [
                ("X", &mut rect.x, 0),
                ("Y", &mut rect.y, 0),
                ("Width", &mut rect.width, 1),
                ("Height", &mut rect.height, 1),
            ] {
                ui.row().gap(4).w_fill().children(|ui| {
                    ui.text(label);
                    ui.number_input(value, min..=u32::MAX).small().w_fill();
                });
            }
        });
        button(
            ui,
            "Save position and size",
            Change::Place {
                id: id.clone(),
                rect: *rect,
            },
        );
    } else {
        ui.text("Select a tile to move or resize it.").w_fill();
    }
    ui.text("One snapshot per panel. Saving replaces this panel’s previous positions.")
        .w_fill();
    button(ui, "Save position snapshot", Change::SaveSnapshot);
    button(ui, "Restore positions", Change::RestoreSnapshot);
    button(ui, "Delete snapshot", Change::ClearSnapshot);

    if let Some((id, rect)) = &tab.selected {
        let saved = board
            .cells()
            .any(|(key, current)| key == id.as_str() && current == *rect);
        if !saved {
            tab.detaching = None;
            ui.text("Save the size and position before moving or detaching this tile.")
                .w_fill();
        } else {
            let disabled = busy || edit.is_some();
            ui.text("Move to panel").w_fill();
            ui.text("Moving or detaching resets position history on the affected panels.")
                .w_fill();
            ui.key(("transfer", id.as_str()), |ui| {
                ui.row().gap(3).w_fill().children(|ui| {
                    for (panel, label) in [(1, "1"), (2, "2"), (3, "3"), (4, "4"), (5, "5")] {
                        let locked = disabled || panel == board.panel();
                        let response = ui.button(label).w_fill().disabled(locked).response();
                        observe(label, response);
                        if response.clicked() && !locked {
                            tab.detaching = None;
                            edit = Some(Change::MoveTo {
                                id: id.clone(),
                                panel,
                            });
                        }
                    }
                });
                let confirm = tab.detaching.as_ref() == Some(id);
                let label = if confirm {
                    "Confirm detach"
                } else {
                    "Detach this tile"
                };
                let response = ui.button(label).w_fill().disabled(disabled).response();
                observe(label, response);
                if response.clicked() && !disabled {
                    if confirm {
                        tab.detaching = None;
                        edit = Some(Change::Detach { id: id.clone() });
                    } else {
                        tab.detaching = Some(id.clone());
                    }
                    ui.waker().wake();
                }
                if confirm {
                    ui.text(
                        "Other copies, the registration and the source file will stay in place.",
                    )
                    .w_fill();
                    let cancel = ui
                        .button("Keep this tile")
                        .w_fill()
                        .disabled(disabled)
                        .response();
                    observe("Keep this tile", cancel);
                    if cancel.clicked() {
                        tab.detaching = None;
                    }
                }
            });
        }
    }

    // The list remains reachable when a legacy layout cannot be rendered.
    for (id, rect) in board.cells() {
        let title = format!(
            "{id} · {},{} · {}×{}",
            rect.x, rect.y, rect.width, rect.height
        );
        let selected = tab
            .selected
            .as_ref()
            .is_some_and(|(current, _)| current == id);
        if ui
            .key(("pick", id), |ui| {
                super::navigation::preset(ui, &title, selected, busy)
            })
            .clicked()
        {
            tab.detaching = None;
            tab.selected = Some((id.to_owned(), rect));
        }
    }
    edit
}
