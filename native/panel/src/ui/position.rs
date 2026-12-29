//! Layout commands share a panel's selection. They never enter the AE undo stack.
use super::{
    grid::{Tab, WidgetCategory},
    navigation::labels::tr,
};
use cpui::{Response, Ui};
use ty_plus_tiles::workspace::{Change, Widget};

fn widget_option(widget: Widget) -> (&'static str, WidgetCategory, &'static str) {
    use WidgetCategory::{Board, Layers};
    match widget {
        Widget::Info => ("Layer info", Layers, "Project and layer info"),
        Widget::Easing => ("Easing", Layers, "Capture or paste easing"),
        Widget::Align => ("Align", Layers, "Align positions"),
        Widget::Anchor => ("Move anchors", Layers, "Adjust the anchor point"),
        Widget::Quick => ("Quick actions", Board, "Run saved operations"),
        Widget::Search => ("Search", Board, "Find tiles on this board"),
        Widget::Lock => ("Layout lock", Board, "Edit layout"),
        Widget::Folders => ("Folders", Board, "Browse registered folders"),
    }
}

pub fn edit(
    ui: &mut Ui<'_>,
    tab: &mut Tab,
    busy: bool,
    mut observe: impl FnMut(&'static str, Response),
) -> Option<Change> {
    if !tab.unlocked {
        tab.cancel_draft();
        return None;
    }
    let busy = busy || tab.dragging();
    if let Some((id, rect)) = &tab.selected {
        let invalid = super::grid::draft_error(tab.board.as_deref()?, id, *rect).is_some();
        let response = ui
            .button(tr(ui, "Save position and size"))
            .small()
            .primary()
            .disabled(busy || invalid)
            .w_fill()
            .response();
        observe("Save position and size", response);
        if response.clicked() && !busy && !invalid {
            return Some(Change::Place {
                id: id.clone(),
                rect: *rect,
            });
        }
    }
    if tab.selected.is_some() {
        let cancel = ui
            .button(tr(ui, "Cancel changes"))
            .small()
            .ghost()
            .disabled(busy)
            .response();
        observe("Cancel changes", cancel);
        if cancel.clicked() {
            tab.cancel_draft();
        }
    }
    let locked = busy || tab.dirty();
    if tab.widget_picker.is_none() && tab.board.is_some() {
        let add = ui
            .button(tr(ui, "Add widget"))
            .small()
            .ghost()
            .disabled(locked)
            .response();
        observe("Add widget", add);
        if add.clicked() && !locked {
            tab.cancel_draft();
            tab.widget_picker = Some(Default::default());
            ui.waker().wake();
            return None;
        }
    }
    let board = tab.board.as_ref()?;
    if let Some(picker) = &mut tab.widget_picker {
        let back = ui
            .button(tr(ui, "Back to layout"))
            .small()
            .disabled(busy)
            .clicked();
        if !busy && (back || ui.input().keys.contains(&cpui::Key::Escape)) {
            tab.widget_picker = None;
            ui.waker().wake();
            return None;
        }
        ui.row().gap(4).w_fill().children(|ui| {
            let placeholder = tr(ui, "Search widgets");
            ui.text_input(&mut picker.query)
                .placeholder(placeholder)
                .w_fill()
                .response();
            let clear = ui.key("widget-search-clear", |ui| {
                ui.button(tr(ui, "Clear"))
                    .small()
                    .disabled(picker.query.is_empty() || locked)
                    .response()
            });
            if clear.clicked() && !locked {
                picker.query.clear();
            }
        });
        ui.row().gap(2).w_fill().children(|ui| {
            for (label, category) in [
                ("All", WidgetCategory::All),
                ("Layers", WidgetCategory::Layers),
                ("Board tools", WidgetCategory::Board),
            ] {
                if super::navigation::tab(ui, label, picker.category == category, locked).clicked()
                    && !locked
                {
                    picker.category = category;
                }
            }
        });
        let view = if picker.details {
            "Compact list"
        } else {
            "Show details"
        };
        if super::navigation::tab(ui, view, picker.details, locked).clicked() && !locked {
            picker.details = !picker.details;
        }
        let query = picker.query.trim().to_lowercase();
        let mut choices: Vec<_> = Widget::ALL
            .into_iter()
            .filter_map(|widget| {
                let (name, category, description) = widget_option(widget);
                if picker.category != WidgetCategory::All && picker.category != category {
                    return None;
                }
                let label = tr(ui, name);
                [label, tr(ui, description), name]
                    .into_iter()
                    .any(|text| text.to_lowercase().contains(query.as_str()))
                    .then_some((label, description, widget))
            })
            .collect();
        choices.sort_unstable_by_key(|&(label, _, _)| label);
        if choices.is_empty() {
            ui.text(tr(ui, "No matching widgets.")).muted().w_fill();
        }
        let mut placement = None;
        for (label, description, widget) in choices {
            let mut registered = board
                .available_widgets()
                .filter(|(_, kind)| *kind == widget.kind())
                .peekable();
            let change = if registered.peek().is_none() {
                Some(Change::CreateWidget(widget))
            } else {
                registered
                    .find(|(id, _)| !board.has_widget(id))
                    .map(|(id, _)| Change::AddWidget { id: id.to_owned() })
            };
            if ui
                .key(("widget", widget.kind()), |ui| {
                    let response = ui
                        .button(label)
                        .small()
                        .w_fill()
                        .disabled(locked || change.is_none())
                        .response();
                    if picker.details {
                        ui.text(tr(ui, description)).text_sm().muted().self_center();
                    }
                    response
                })
                .clicked()
                && !locked
            {
                placement = change;
            }
        }
        if placement.is_some() {
            tab.widget_picker = None;
        }
        return placement;
    }
    let mut edit = None;
    let mut button = |ui: &mut Ui<'_>, name: &'static str, change: Change, locked: bool| {
        let response = ui
            .button(tr(ui, name))
            .small()
            .disabled(locked)
            .w_fill()
            .response();
        observe(name, response);
        if response.clicked() && !locked {
            edit = Some(change);
        }
    };
    ui.row().gap(4).w_fill().children(|ui| {
        button(ui, "Undo layout", Change::Undo, locked);
        button(ui, "Redo layout", Change::Redo, locked);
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
                    ui.number_input(value, min..=u32::MAX)
                        .small()
                        .w_fill()
                        .disabled(busy);
                });
            }
        });
    } else {
        ui.text("Select a tile to move or resize it.").w_fill();
    }
    ui.text("One snapshot per panel. Saving replaces this panel’s previous positions.")
        .w_fill();
    let dirty = tab.dirty();
    let locked = busy || dirty;
    button(ui, "Save position snapshot", Change::SaveSnapshot, locked);
    button(ui, "Restore positions", Change::RestoreSnapshot, locked);
    button(ui, "Delete snapshot", Change::ClearSnapshot, locked);

    if let Some((id, _)) = &tab.selected {
        if dirty {
            tab.detaching = None;
            ui.text("Save the size and position before moving or detaching this tile.")
                .w_fill();
        } else {
            let disabled = locked || edit.is_some();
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
                super::navigation::preset(ui, &title, selected, locked)
            })
            .clicked()
            && !locked
        {
            tab.detaching = None;
            tab.selected = Some((id.to_owned(), rect));
        }
    }
    edit.filter(|_| !dirty)
}
