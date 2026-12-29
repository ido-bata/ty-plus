//! A registration can have many placements. Opening its details never runs it.
use super::{tr, Action, Confirm, Editor};
use crate::ui::navigation::tab;
use cpui::{Locale, Ui};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};
use ty_plus_tiles::library::{self, Destination, Edit, Entry, New};

const WORKSPACE_FILES: &str = "assets/workspace";

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Creation {
    Import,
    File,
    Folder,
    Group,
    Operation,
}

impl Editor {
    pub(crate) fn open_folders(&mut self) {
        if self.busy()
            || self.script.is_some()
            || self.confirm.is_some()
            || self.creating
            || self.editing
        {
            self.status = "Finish the open edit before browsing folders.".into();
            return;
        }
        self.selected = None;
        self.destination = None;
        self.query.clear();
        self.on_panel = false;
        self.folder = Some(String::new());
        self.managed = None;
        self.status.clear();
    }

    pub(super) fn browse(&mut self, ui: &mut Ui<'_>, panel: u8) -> Option<Action> {
        if self.selected.is_none() && !self.creating {
            let hint = tr(
                ui,
                if self.managed.is_some() {
                    "Filter FFX files"
                } else {
                    "Find a preset or group"
                },
            );
            ui.text_input(&mut self.query)
                .placeholder(hint)
                .w_fill()
                .response();
            if self.managed.is_some() {
                return self.managed_folder(ui);
            }
            let mut filters = |ui: &mut Ui<'_>| {
                for (filter, label) in [(false, "All"), (true, "On panel")] {
                    if tab(ui, label, self.on_panel == filter, false).clicked() {
                        self.on_panel = filter;
                    }
                }
            };
            let actions = |ui: &mut Ui<'_>| {
                (
                    tab(ui, "New", false, false).clicked(),
                    tab(ui, "Import .ffx", false, false).clicked(),
                    tab(ui, "Reload", false, false).clicked(),
                )
            };
            let (add, import, reload) = if ui.available_width() < 340. {
                ui.row().w_fill().gap(2).children(filters);
                ui.row().w_fill().gap(2).children(actions)
            } else {
                ui.row().w_fill().gap(2).children(|ui| {
                    filters(ui);
                    actions(ui)
                })
            };
            if reload {
                return Some(Action::Load);
            }
            if !add && !import {
                if self.folder.is_some()
                    && ui
                        .button(tr(ui, "Browse workspace files"))
                        .small()
                        .w_fill()
                        .clicked()
                {
                    return Some(Action::Browse(WORKSPACE_FILES.into()));
                }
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
        if ui
            .button(tr(ui, "Back to library"))
            .small()
            .ghost()
            .clicked()
        {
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
        ui.text(format!("{} · ID {}", tr(ui, &entry.kind), entry.id))
            .text_sm()
            .muted()
            .self_center();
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
        if ui
            .button(tr(ui, "Edit registration"))
            .small()
            .ghost()
            .w_fill()
            .clicked()
        {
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
        ui.text(tr(ui, "Destination panel"))
            .text_sm()
            .muted()
            .w_fill();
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
            if matches!(kind, Destination::Animation | Destination::Recipe) {
                let label = if ui.locale() == Locale::ja() {
                    format!("パネル {destination} に表示")
                } else {
                    format!("Show on panel {destination}")
                };
                if ui.button(label).small().primary().w_fill().clicked() {
                    self.show = Some((destination, entry.clone()));
                    return None;
                }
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
                    if ui
                        .button(tr(ui, "Review script…"))
                        .small()
                        .w_fill()
                        .clicked()
                    {
                        return Some(Action::Inspect(entry.clone(), connection.clone()));
                    }
                }
            }
            Destination::Recipe => {
                ui.text("Preview this operation from Quick or its panel. Restore replaces saved editor settings only.").w_fill();
                if ui
                    .button(tr(ui, "Restore to editor"))
                    .small()
                    .w_fill()
                    .clicked()
                {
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

    fn managed_folder(&mut self, ui: &mut Ui<'_>) -> Option<Action> {
        let listing = self.managed.as_ref()?;
        if ui
            .button(tr(ui, "Back to registrations"))
            .small()
            .ghost()
            .w_fill()
            .clicked()
        {
            self.managed = None;
            return None;
        }
        ui.text(&listing.path).text_sm().w_fill();
        if let Some((parent, _)) = listing
            .path
            .rsplit_once('/')
            .filter(|_| listing.path != WORKSPACE_FILES)
        {
            if ui
                .button(tr(ui, "Up one folder"))
                .small()
                .ghost()
                .w_fill()
                .clicked()
            {
                return Some(Action::Browse(parent.into()));
            }
        }
        if ui
            .button(tr(ui, "Reload folder"))
            .small()
            .ghost()
            .w_fill()
            .clicked()
        {
            return Some(Action::Browse(listing.path.clone().into()));
        }
        let query = self.query.trim().to_lowercase();
        let mut shown = false;
        for name in &listing.folders {
            if ui.key((&listing.path, name), |ui| {
                ui.button(format!("{name}/")).small().w_fill().clicked()
            }) {
                return Some(Action::Browse(format!("{}/{name}", listing.path).into()));
            }
        }
        let mut registrations = BTreeMap::<String, Vec<&Entry>>::new();
        for entry in self.entries.iter().filter(|entry| entry.visible()) {
            if let Some(source) = &entry.path {
                registrations
                    .entry(source.replace('\\', "/"))
                    .or_default()
                    .push(entry);
            }
        }
        for name in &listing.presets {
            if !name.to_lowercase().contains(&query) {
                continue;
            }
            shown = true;
            let path = format!("{}/{name}", listing.path);
            let existing = registrations.remove(&path).unwrap_or_default();
            if existing.is_empty() {
                if ui.key(&path, |ui| {
                    ui.button(name.as_str()).small().w_fill().clicked()
                }) {
                    self.title = Path::new(name)
                        .file_stem()
                        .and_then(|stem| stem.to_str())
                        .unwrap_or(name)
                        .to_owned();
                    self.path = path;
                    self.kind = Creation::File;
                    self.creating = true;
                    self.status.clear();
                    return None;
                }
            } else {
                for entry in existing {
                    if ui.key((&entry.id, &entry.revision), |ui| {
                        self.row(
                            ui,
                            entry,
                            &format!("{name} · {} · {}", entry.title, entry.id),
                        )
                    }) {
                        self.select(entry.clone());
                        return None;
                    }
                }
            }
        }
        if !shown {
            ui.text(tr(ui, "No matching FFX files in this folder."))
                .text_sm()
                .muted()
                .w_fill();
        }
        None
    }

    fn list(&mut self, ui: &mut Ui<'_>, panel: u8) {
        let view = if self.folder.is_some() {
            "All registrations"
        } else {
            "Folders"
        };
        if ui.button(tr(ui, view)).small().clicked() {
            self.folder = self.folder.is_none().then(String::new);
        }
        if !self.query.is_empty() && ui.button(tr(ui, "Clear")).small().ghost().clicked() {
            self.query.clear();
        }
        let mut matches = library::matching(&self.entries, &self.query);
        if self.on_panel {
            matches.retain(|entry| entry.panels.contains(&panel));
        }
        if let Some(folder) = self.folder.as_deref() {
            ui.text(if folder.is_empty() {
                tr(ui, "Registered files")
            } else {
                folder
            })
            .text_sm()
            .w_fill();
            if !folder.is_empty() && ui.button(tr(ui, "Up one folder")).small().clicked() {
                self.folder = Some(
                    folder
                        .rsplit_once('/')
                        .map_or("", |(parent, _)| parent)
                        .to_owned(),
                );
                return;
            }
            let mut children = BTreeSet::new();
            matches.retain(|entry| {
                let Some(path) = entry.path.as_deref() else {
                    return false;
                };
                let normalized = path.replace('\\', "/");
                let path = normalized.trim_start_matches('/');
                let rest = if folder.is_empty() {
                    path
                } else if let Some(rest) =
                    path.strip_prefix(folder).and_then(|p| p.strip_prefix('/'))
                {
                    rest
                } else {
                    return false;
                };
                if let Some((child, _)) = rest.split_once('/') {
                    if !matches!(child, "" | "." | "..") {
                        children.insert(child.to_owned());
                    }
                    false
                } else {
                    !rest.is_empty()
                }
            });
            let has_children = !children.is_empty();
            for child in children {
                let label = format!("{child}/");
                if ui.key(("folder", folder, &child), |ui| {
                    ui.button(label).small().w_fill().clicked()
                }) {
                    self.folder = Some(if folder.is_empty() {
                        child
                    } else {
                        format!("{folder}/{child}")
                    });
                    return;
                }
            }
            if has_children && matches.is_empty() {
                return;
            }
        }
        if matches.is_empty() {
            ui.text(tr(
                ui,
                if self.entries.is_empty() {
                    "Import your first .ffx, or add a managed file, FFX folder or saved operation."
                } else if self.on_panel {
                    "No matching registrations on this panel."
                } else {
                    "No matches. Try another name or clear the search."
                },
            ))
            .text_sm()
            .muted()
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
            if ui.key((&entry.id, &entry.revision), |ui| {
                self.row(ui, entry, &entry.title)
            }) {
                self.select(entry.clone());
                self.status.clear();
                return;
            }
            if counts[&entry.title] > 1 {
                ui.text(format!("ID {}", entry.id))
                    .text_sm()
                    .muted()
                    .self_center();
            }
            let panels = entry
                .panels
                .iter()
                .copied()
                .collect::<std::collections::BTreeSet<_>>();
            let placement = if panels.is_empty() {
                tr(ui, "Not placed").to_owned()
            } else {
                let label = tr(ui, "Panel");
                let numbers = panels
                    .into_iter()
                    .map(|n| n.to_string())
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("{label} {numbers}")
            };
            let kind = tr(ui, &entry.kind);
            ui.text(format!("{kind} · {placement}"))
                .text_sm()
                .muted()
                .self_center();
            if let Err(reason) = library::destination(entry) {
                ui.text(tr(ui, reason)).text_sm().w_fill();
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
                    let button = ui.button(tr(ui, name)).small().w_fill();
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
                        .button(tr(ui, "Verify and register"))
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
                        .button(tr(ui, "Register FFX folder"))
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
                    .button(tr(ui, "Create group"))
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
                    if ui
                        .button(tr(ui, label))
                        .w_fill()
                        .disabled(unnamed)
                        .clicked()
                    {
                        return Some(Action::Save(self.title.clone(), kind));
                    }
                }
            }
        }
        None
    }

    fn metadata(&mut self, ui: &mut Ui<'_>, entry: Entry) -> Option<Action> {
        if ui.button(tr(ui, "Cancel edit")).small().w_fill().clicked() {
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
                ui.button(tr(ui, "Rename"))
                    .small()
                    .w_fill()
                    .disabled(unnamed || self.title.trim() == entry.title)
                    .clicked(),
                ui.button(tr(ui, "Duplicate"))
                    .small()
                    .w_fill()
                    .disabled(unnamed)
                    .clicked(),
            )
        });
        if rename {
            return Some(Action::Edit(entry, Edit::Rename(self.title.clone())));
        }
        if duplicate {
            return Some(Action::Edit(entry, Edit::Duplicate(self.title.clone())));
        }
        if entry.definition.is_some() {
            if ui.button(tr(ui, "Replace from editor")).w_fill().clicked() {
                return Some(Action::Update(entry));
            }
        } else {
            if let Some(action) = self.details(ui, &entry) {
                return Some(action);
            }
            if entry.kind == "group" {
                let selected = self.group(ui);
                if ui.button(tr(ui, "Save group members")).w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Members(selected)));
                }
            } else if entry.path.is_some() {
                ui.text_input(&mut self.path)
                    .placeholder("Managed asset path")
                    .w_fill()
                    .response();
                if ui.button(tr(ui, "Verify and relink")).w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Relink(PathBuf::from(&self.path))));
                }
            }
        }
        if ui.button(tr(ui, "Remove…")).w_fill().clicked() {
            match library::request_removal(&mut self.panel, &entry) {
                Ok(ticket) => self.confirm = Some(Confirm::Removal(ticket, entry.title.clone())),
                Err(error) => self.status = ty_plus_tiles::reason(error),
            }
        }
        if entry
            .path
            .as_deref()
            .is_some_and(|path| path.starts_with("assets/workspace/"))
            && ui.button("Delete original…").w_fill().clicked()
        {
            match library::request_deletion(&mut self.panel, &entry) {
                Ok(ticket) => self.confirm = Some(Confirm::Deletion(ticket, entry.title.clone())),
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
            .button(tr(ui, "Save description"))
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
                .button(tr(ui, label))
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
