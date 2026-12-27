//! A registration can have many placements. Opening its details never runs it.
use super::{Action, Editor};
use cpui::Ui;
use std::{collections::BTreeMap, path::PathBuf};
use ty_plus_tiles::library::{self, Destination, Edit, Entry, New};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Creation {
    Import,
    File,
    Folder,
    Group,
    Operation,
}

impl Editor {
    pub(super) fn browse(&mut self, ui: &mut Ui<'_>, panel: u8) -> Option<Action> {
        if self.selected.is_none() && !self.creating {
            let import = ui.button("Import .ffx").primary().w_fill().clicked();
            let (add, reload) = ui.row().w_fill().gap(4).children(|ui| {
                (
                    ui.button("Add to library").w_fill().clicked(),
                    ui.button(super::tr(ui, "Reload library")).small().clicked(),
                )
            });
            if reload {
                return Some(Action::Load);
            }
            if !add && !import {
                self.list(ui, panel);
                return None;
            }
            self.kind = if import {
                Creation::Import
            } else {
                Creation::File
            };
            self.creating = true;
            self.status.clear();
        }
        if ui.button("Back to library").small().clicked() {
            self.import.dismiss();
            self.selected = None;
            self.destination = None;
            self.creating = false;
            self.editing = false;
            self.title.clear();
            self.path.clear();
            self.image.clear();
            self.description.clear();
            self.members.clear();
            self.status.clear();
            if self.entries.is_empty() {
                return Some(Action::Load);
            }
            return None;
        }
        if self.creating {
            return self.create(ui);
        }
        let entry = self
            .entries
            .iter()
            .find(|entry| Some(&entry.id) == self.selected.as_ref())?
            .clone();
        ui.heading(&entry.title).w_fill();
        ui.text(format!("{} · ID {}", entry.kind, entry.id))
            .text_sm()
            .muted()
            .w_fill();
        if let Some(reason) = entry.unavailable {
            ui.text(reason).w_fill();
            return None;
        }
        if self.editing {
            return self.metadata(ui, entry);
        }
        if !entry.description.is_empty() {
            ui.text(&entry.description).w_fill();
        }
        if let Some(path) = &entry.path {
            ui.text(path).text_sm().w_fill();
        }
        if let Some(image) = self.thumbnails.get(&entry.id) {
            match image {
                Some((bitmap, _)) => {
                    ui.image(bitmap).size(64, 64).alt(&entry.title);
                }
                None => {
                    ui.text("Preview unavailable. Edit the image link to repair it.")
                        .w_fill();
                }
            }
        }
        match library::destination(&entry) {
            Err(reason) => {
                ui.text(reason).w_fill();
            }
            Ok(kind) => {
                if let Some(action) = self.placement(ui, &entry, panel, kind) {
                    return Some(action);
                }
            }
        }
        if ui.button("Edit registration").w_fill().clicked() {
            self.editing = true;
            self.status.clear();
            return None;
        }
        if entry.kind == "group" {
            ui.text("Open a member to review it individually.").w_fill();
            for member in library::members(&entry, &self.entries) {
                if self.row(ui, member, &member.title) {
                    self.select(member.clone());
                    self.status.clear();
                    break;
                }
            }
        }
        None
    }

    fn placement(
        &mut self,
        ui: &mut Ui<'_>,
        entry: &Entry,
        panel: u8,
        kind: Destination,
    ) -> Option<Action> {
        let current = self.destination.unwrap_or(panel);
        ui.text("Destination panel").w_fill();
        if let (Some(number), _) = crate::ui::navigation::panels(ui, current, false) {
            self.destination = Some(number);
        }
        let destination = self.destination.unwrap_or(panel);
        let count = entry.panels.iter().filter(|&&n| n == destination).count();
        if count > 0 {
            ui.text(format!(
                "{count} on panel {destination} · shared registration"
            ))
            .text_sm()
            .w_fill();
            if kind == Destination::Animation
                && ui
                    .button(format!("Show on panel {destination}"))
                    .primary()
                    .w_fill()
                    .clicked()
            {
                self.show = Some((destination, entry.clone()));
                return None;
            }
        }
        if (count == 0 || kind != Destination::Group)
            && crate::ui::actions::place(ui, destination).clicked()
        {
            return Some(Action::Edit(entry.clone(), Edit::Place(destination)));
        }
        match kind {
            Destination::Script => {
                ui.text("Only standalone UTF-8 JS or JSX can run. Packs exclude dependencies. Review the file and layer selection first.").w_fill();
                if let Some(connection) = &self.connection {
                    if ui.button("Review script…").w_fill().clicked() {
                        return Some(Action::Inspect(entry.clone(), connection.clone()));
                    }
                }
            }
            Destination::Recipe => {
                ui.text("Preview this operation from Quick or its panel. Restore replaces saved editor settings only.").w_fill();
                if ui.button("Restore to editor").w_fill().clicked() {
                    return Some(Action::Restore(entry.clone()));
                }
            }
            Destination::Animation if count == 0 => {
                ui.text("Place this preset first. Apply it to selected layers from the panel.")
                    .w_fill();
            }
            _ => {}
        }
        None
    }

    fn list(&mut self, ui: &mut Ui<'_>, panel: u8) {
        ui.text_input(&mut self.query)
            .placeholder("Find a preset or group")
            .w_fill()
            .response();
        ui.text("Search titles, descriptions, paths and group members.")
            .text_sm()
            .muted()
            .w_fill();
        if !self.query.is_empty() && ui.button("Clear search").small().clicked() {
            self.query.clear();
        }
        let matches = library::matching(&self.entries, &self.query);
        if matches.is_empty() {
            ui.text(if self.entries.is_empty() {
                "Import your first .ffx, or add a managed file, FFX folder or saved operation."
            } else {
                "No matches. Try another name or clear the search."
            })
            .w_fill();
            return;
        }
        ui.text(format!("{} registrations", matches.len())).w_fill();
        if self.entries.len() > 256 {
            ui.text("The first 256 registrations have image previews.")
                .w_fill();
        }
        let mut counts = BTreeMap::new();
        for entry in &matches {
            *counts.entry(&entry.title).or_insert(0usize) += 1;
        }
        for entry in matches {
            let label = match entry.kind.as_str() {
                "group" => format!("{} · Group ({})", entry.title, entry.members.len()),
                "motion" if entry.definition.is_some() => format!("{} · Fade", entry.title),
                _ => format!("{} · {}", entry.title, entry.kind),
            };
            if ui.key((&entry.id, &entry.revision), |ui| {
                self.row(ui, entry, &label)
            }) {
                self.select(entry.clone());
                self.status.clear();
                return;
            }
            if counts[&entry.title] > 1 {
                ui.text(format!("ID {}", entry.id))
                    .text_sm()
                    .muted()
                    .w_fill();
            }
            if let Err(reason) = library::destination(entry) {
                ui.text(reason).text_sm().w_fill();
            } else {
                let count = entry.panels.iter().filter(|&&n| n == panel).count();
                if count > 0 {
                    ui.text(format!("Panel {panel} · {count}"))
                        .text_sm()
                        .muted()
                        .w_fill();
                }
            }
        }
    }

    fn registration_fields(&mut self, ui: &mut Ui<'_>) {
        ui.heading("Register without running").w_fill();
        for row in [
            [(Creation::File, "File"), (Creation::Folder, "FFX folder")],
            [
                (Creation::Group, "Group"),
                (Creation::Operation, "Operation"),
            ],
        ] {
            ui.row().gap(4).w_fill().children(|ui| {
                for (kind, name) in row {
                    let button = ui.button(name).w_fill();
                    let button = if kind == self.kind {
                        button.primary()
                    } else {
                        button
                    };
                    if button.clicked() {
                        self.kind = kind;
                        self.status.clear();
                    }
                }
            });
        }
        ui.text_input(&mut self.title)
            .placeholder("Title")
            .w_fill()
            .response();
    }

    fn create(&mut self, ui: &mut Ui<'_>) -> Option<Action> {
        if !self.importing() {
            self.registration_fields(ui);
        }
        let unnamed = self.title.trim().is_empty();
        match self.kind {
            Creation::Import => return self.import_ffx(ui),
            Creation::File | Creation::Folder => {
                ui.text("Choose a path under assets/workspace, downloads or presets/assets.")
                    .w_fill();
                ui.text_input(&mut self.path)
                    .placeholder("Managed asset path")
                    .w_fill()
                    .response();
                let path = self.path.trim();
                if self.kind == Creation::File {
                    ui.text("Media and plugin files support registration only.")
                        .w_fill();
                    if ui
                        .button("Verify and register")
                        .w_fill()
                        .disabled(path.is_empty() || unnamed)
                        .clicked()
                    {
                        return Some(Action::Create(self.title.clone(), New::Local(path.into())));
                    }
                } else {
                    ui.checkbox(&mut self.recursive, "Include subfolders");
                    ui.text(
                        "One group per FFX folder. Leave the title blank to use the folder name.",
                    )
                    .w_fill();
                    if ui
                        .button("Register FFX folder")
                        .w_fill()
                        .disabled(path.is_empty())
                        .clicked()
                    {
                        return Some(Action::Create(
                            self.title.clone(),
                            New::Folder {
                                path: path.into(),
                                recursive: self.recursive,
                            },
                        ));
                    }
                }
            }
            Creation::Group => {
                let selected = self.group(ui);
                if ui
                    .button("Create group")
                    .w_fill()
                    .disabled(unnamed)
                    .clicked()
                {
                    return Some(Action::Create(self.title.clone(), New::Group(selected)));
                }
            }
            Creation::Operation => {
                ui.text("Save settings in the editor first. The copy will appear in Quick.")
                    .w_fill();
                for (kind, label) in [
                    ("motion", "Copy saved Fade settings"),
                    ("easing", "Copy saved Easing curve"),
                ] {
                    if ui.button(label).w_fill().disabled(unnamed).clicked() {
                        return Some(Action::Save(self.title.clone(), kind));
                    }
                }
            }
        }
        None
    }

    fn metadata(&mut self, ui: &mut Ui<'_>, entry: Entry) -> Option<Action> {
        if ui.button("Cancel edit").w_fill().clicked() {
            self.select(entry);
            self.status.clear();
            return None;
        }
        ui.text_input(&mut self.title)
            .placeholder("Title")
            .w_fill()
            .response();
        let unnamed = self.title.trim().is_empty();
        let (rename, duplicate) = ui.row().w_fill().gap(4).children(|ui| {
            (
                ui.button("Rename")
                    .w_fill()
                    .disabled(unnamed || self.title.trim() == entry.title)
                    .clicked(),
                ui.button("Duplicate").w_fill().disabled(unnamed).clicked(),
            )
        });
        if rename {
            return Some(Action::Edit(entry, Edit::Rename(self.title.clone())));
        }
        if duplicate {
            return Some(Action::Edit(entry, Edit::Duplicate(self.title.clone())));
        }
        if entry.definition.is_some() {
            if ui.button("Replace from editor").w_fill().clicked() {
                return Some(Action::Update(entry));
            }
        } else {
            if let Some(action) = self.details(ui, &entry) {
                return Some(action);
            }
            if entry.kind == "group" {
                let selected = self.group(ui);
                if ui.button("Save group members").w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Members(selected)));
                }
            } else if entry.path.is_some() {
                ui.text_input(&mut self.path)
                    .placeholder("Managed asset path")
                    .w_fill()
                    .response();
                if ui.button("Verify and relink").w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Relink(PathBuf::from(&self.path))));
                }
            }
        }
        if ui.button("Remove…").w_fill().clicked() {
            match library::request_removal(&mut self.panel, &entry) {
                Ok(ticket) => self.confirm = Some((ticket, entry.title)),
                Err(error) => self.status = ty_plus_tiles::reason(error),
            }
        }
        None
    }

    fn details(&mut self, ui: &mut Ui<'_>, entry: &Entry) -> Option<Action> {
        match self.thumbnails.get(&entry.id) {
            Some(Some((bitmap, path))) => {
                ui.image(bitmap).size(64, 64).alt(&entry.title);
                ui.text(path).w_fill();
            }
            Some(None) => {
                ui.text("Preview unavailable. Check the image or link a new one.")
                    .w_fill();
            }
            None => (),
        }
        ui.text_input(&mut self.description)
            .placeholder("Description")
            .w_fill()
            .response();
        if ui
            .button("Save description")
            .w_fill()
            .disabled(self.description == entry.description)
            .clicked()
        {
            return Some(Action::Edit(
                entry.clone(),
                Edit::Description(self.description.clone()),
            ));
        }
        if let Some(icon) = &entry.icon {
            ui.text(format!("Icon · {icon}")).w_fill();
        }
        if let Some(picture) = &entry.picture {
            ui.text(format!("Description image · {picture}")).w_fill();
        }
        ui.text("Managed image · PNG, JPEG, WebP or GIF (first frame)")
            .w_fill();
        ui.text_input(&mut self.image)
            .placeholder("Image path")
            .w_fill()
            .response();
        for (label, icon) in [("Set description image", false), ("Set icon", true)] {
            if ui
                .button(label)
                .w_fill()
                .disabled(self.image.is_empty())
                .clicked()
            {
                return Some(Action::Picture(
                    entry.clone(),
                    PathBuf::from(&self.image),
                    icon,
                ));
            }
        }
        None
    }

    fn group(&mut self, ui: &mut Ui<'_>) -> Vec<Entry> {
        ui.text("Group membership · no batch execution").w_fill();
        for entry in self.entries.iter().filter(|entry| entry.path.is_some()) {
            let was = self.members.contains(&entry.id);
            let mut included = was;
            ui.checkbox(&mut included, &entry.title);
            if included != was {
                if included {
                    self.members.push(entry.id.clone());
                } else {
                    self.members.retain(|id| id != &entry.id);
                }
            }
        }
        self.members
            .iter()
            .filter_map(|id| self.entries.iter().find(|entry| &entry.id == id).cloned())
            .collect()
    }
}
