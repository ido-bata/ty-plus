//! Library edits run off the AE and UI threads. No operation runs on registration.
#[cfg(test)]
use crate::fixture::AeContext;
use crate::{
    dock::Lease,
    host,
    ui::navigation::{labels::tr, preset},
};
#[cfg(not(test))]
use aepic_core::AeContext;
use cpui::Ui;
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, Receiver, TryRecvError},
        Arc,
    },
};
use ty_plus_tiles::scripts::Review;
use ty_plus_tiles::{
    library::{self, Approval, Edit, Entry, New, Ticket},
    Failed, Panel,
};

enum Action {
    Load,
    OpenGroup(Entry),
    Create(String, New),
    Save(String, &'static str),
    Edit(Entry, Edit),
    Restore(Entry),
    Update(Entry),
    Remove(Approval),
    Inspect(Entry, Connection),
    Run(Box<Review>, Approval, Connection),
}

#[derive(Clone)]
struct Connection {
    ctx: AeContext,
    lease: Lease,
}

#[cfg(not(test))]
fn run_script(ae: &aepic_core::Ae, source: &str) -> Result<String, Failed> {
    aepic_core::script::execute_script(ae, source)
        .map(|_| "Script returned. Verify the result in AE.".into())
        .map_err(|_| {
            Failed::Unknown("Script may have changed the project. Check AE before retrying.".into())
        })
}

impl Connection {
    fn submit(self, ready: ty_plus_tiles::scripts::Ready) -> Result<String, Failed> {
        let Self { ctx, lease } = self;
        ctx.call(move |ae| {
            if !lease.observe(ae) {
                return Ok(Err(Failed::Hidden));
            }
            Ok(ready.apply(
                || host::selection(ae).ok(),
                |source| {
                    #[cfg(test)]
                    return crate::fixture::run_script(ae, source);
                    #[cfg(not(test))]
                    run_script(ae, source)
                },
            ))
        })
        .map_err(|_| Failed::Unknown("Check AE before retrying the script.".into()))?
    }
}

enum Outcome {
    Listed(Reply),
    Review(Box<Review>, Vec<Entry>),
    Report(String),
}

struct Reply {
    entries: Vec<Entry>,
    group: Option<Box<Entry>>,
    message: String,
    changed: bool,
    placed: Option<u8>,
}

#[derive(Clone, Copy)]
enum CreateKind {
    Asset,
    Fade,
    Easing,
    Group,
}

impl Action {
    fn run(self, root: &Path, active: &AtomicBool) -> Result<Outcome, Failed> {
        if !active.load(Ordering::Acquire) {
            return Err(Failed::Expired);
        }
        let changed = !matches!(self, Self::Load | Self::OpenGroup(_));
        let placed = match &self {
            Self::Edit(_, Edit::Place(panel)) => Some(*panel),
            _ => None,
        };
        let mut group = None;
        let message = match self {
            Self::Load => "Choose a preset to manage it.",
            Self::OpenGroup(entry) => {
                group = Some(entry);
                "Group members · no scripts or effects have run."
            }
            Self::Create(title, source) => {
                library::create(root, &title, source)?;
                "Registered. Select it to place it on a panel."
            }
            Self::Save(title, kind) => {
                library::capture_settings(root, &title, kind)?;
                "Saved reusable settings."
            }
            Self::Edit(entry, change) => {
                library::edit(root, &entry, change)?;
                "Updated the library."
            }
            Self::Restore(entry) => {
                library::restore_settings(root, &entry, || active.load(Ordering::Acquire))?;
                if entry.kind == "motion" {
                    "Open Fade and choose Use saved. Review the selected layers."
                } else {
                    "Open Easing and choose Use saved. Preview your destination."
                }
            }
            Self::Update(entry) => {
                library::update_settings(root, &entry)?;
                "Updated this preset from the editor's saved settings."
            }
            Self::Remove(approval) => {
                library::confirm_removal(root, approval)?;
                "Removed every placement. Original files are unchanged."
            }
            Self::Inspect(entry, Connection { ctx, lease }) => {
                let review = Review::inspect_with(root, entry, || {
                    ctx.call(move |ae| {
                        if !lease.observe(ae) {
                            return Ok(Err(Failed::Hidden));
                        }
                        Ok(host::selection(ae))
                    })
                    .map_err(|_| Failed::NoTarget)?
                })?;
                // Opening a placed script may be the first visit to the library.
                // Keep the list available after either answer to its prompt.
                return Ok(Outcome::Review(Box::new(review), library::entries(root)?));
            }
            Self::Run(review, approval, connection) => {
                return review
                    .run(root, approval, |ready| connection.submit(ready))
                    .map(Outcome::Report);
            }
        };
        let entries = library::entries(root).map_err(|failure| {
            if changed {
                Failed::Unknown("The change was saved. Reload the library to check it.".into())
            } else {
                failure
            }
        })?;
        if group
            .as_ref()
            .is_some_and(|expected| !entries.contains(expected))
        {
            return Err(Failed::Changed);
        }
        Ok(Outcome::Listed(Reply {
            group: group.map(Box::new),
            entries,
            message: message.into(),
            changed,
            placed,
        }))
    }
}

pub struct Editor {
    active: Arc<AtomicBool>,
    panel: Panel,
    entries: Vec<Entry>,
    pending: Option<Receiver<Result<Outcome, Failed>>>,
    connection: Option<Connection>,
    script: Option<(Ticket, Box<Review>)>,
    confirm: Option<(Ticket, String)>,
    started: bool,
    creating: bool,
    create_kind: Option<CreateKind>,
    editing: bool,
    on_panel: bool,
    requested: Option<String>,
    placed: Option<u8>,
    selected: Option<String>,
    destination: Option<u8>,
    query: String,
    title: String,
    path: String,
    members: Vec<String>,
    status: String,
}

impl Default for Editor {
    fn default() -> Self {
        let mut panel = Panel::default();
        panel.set_visible(true);
        Self {
            active: Arc::new(AtomicBool::new(true)),
            panel,
            entries: vec![],
            pending: None,
            confirm: None,
            script: None,
            connection: None,
            started: false,
            creating: false,
            create_kind: None,
            editing: false,
            on_panel: false,
            requested: None,
            placed: None,
            selected: None,
            destination: None,
            query: String::new(),
            title: String::new(),
            path: String::new(),
            members: vec![],
            status: String::new(),
        }
    }
}
impl Drop for Editor {
    fn drop(&mut self) {
        self.active.store(false, Ordering::Release);
    }
}

impl Editor {
    pub(crate) fn has_placement(&self) -> bool {
        self.placed.is_some()
    }

    pub(crate) fn take_placement(&mut self) -> Option<u8> {
        self.placed.take()
    }

    pub(crate) fn request_detail(&mut self, id: String) -> bool {
        if self.busy()
            || self.creating
            || self.editing
            || self.script.is_some()
            || self.confirm.is_some()
        {
            return false;
        }
        self.requested = Some(id);
        self.started = false;
        true
    }

    fn select(&mut self, entry: Entry) {
        self.status.clear();
        self.selected = Some(entry.id);
        self.title = entry.title;
        self.members = entry.members;
        self.path = entry.path.unwrap_or_default();
    }

    pub fn open_placement(
        &mut self,
        ui: &mut Ui<'_>,
        tile: &library::Placement,
    ) -> Result<(), Failed> {
        if self.busy()
            || self.script.is_some()
            || self.confirm.is_some()
            || self.creating
            || self.selected.is_some()
        {
            return Err(Failed::Unchanged(
                "Finish the open Library edit or confirmation first.".into(),
            ));
        }
        if !tile.visible() {
            return Err(Failed::Changed);
        }
        let entry = tile.entry().clone();
        match library::destination(&entry) {
            Ok(library::Destination::Script) => {
                let connection = self.connection.clone().ok_or(Failed::Expired)?;
                self.start(ui, tile.root(), Action::Inspect(entry, connection));
            }
            Ok(library::Destination::Group) => {
                self.start(ui, tile.root(), Action::OpenGroup(entry));
            }
            _ => return Err(Failed::WrongCommand),
        }
        Ok(())
    }

    pub(crate) fn invalidate_listing(&mut self) {
        if self.busy() || self.creating || self.selected.is_some() {
            self.status = "The catalog changed. Reload the library when finished.".into();
        } else {
            self.started = false;
        }
    }
    pub(crate) fn bind(&mut self, ctx: &AeContext, lease: &Lease) {
        self.connection = Some(Connection {
            ctx: ctx.clone(),
            lease: lease.clone(),
        });
    }
    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }
    pub fn poll(&mut self) -> bool {
        let Some(receiver) = &self.pending else {
            return false;
        };
        let reply = match receiver.try_recv() {
            Err(TryRecvError::Empty) => return false,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown(
                "Library worker stopped. Reload before retrying.".into(),
            )),
            Ok(result) => result,
        };
        self.pending = None;
        match reply {
            Ok(Outcome::Review(review, entries)) => {
                self.entries = entries;
                match review.ask(&mut self.panel) {
                    Ok(ticket) => {
                        self.script = Some((ticket, review));
                        self.status.clear();
                    }
                    Err(error) => self.status = ty_plus_tiles::reason(error),
                }
                false
            }
            Ok(Outcome::Report(message)) => {
                self.status = message;
                false
            }
            Ok(Outcome::Listed(Reply {
                entries,
                group,
                message,
                changed,
                placed,
            })) => {
                self.entries = entries;
                self.status = message;
                self.selected = None;
                self.destination = None;
                self.creating = false;
                self.create_kind = None;
                self.editing = false;
                self.members.clear();
                self.title.clear();
                self.path.clear();
                if let Some(entry) = group {
                    self.selected = Some(entry.id);
                    self.title = entry.title;
                    self.members = entry.members;
                }
                if let Some(id) = self.requested.take() {
                    if let Some(entry) = self.entries.iter().find(|entry| entry.id == id).cloned() {
                        self.select(entry);
                    } else {
                        self.status =
                            "Registration is no longer available. Reload the library.".into();
                    }
                }
                self.placed = placed;
                changed
            }
            Err(failure) => {
                self.requested = None;
                let reload = matches!(
                    failure,
                    Failed::Changed | Failed::Unknown(_) | Failed::Partial(_)
                );
                if reload {
                    self.entries.clear();
                    self.selected = None;
                    self.destination = None;
                    self.creating = false;
                    self.create_kind = None;
                    self.editing = false;
                    self.title.clear();
                    self.path.clear();
                    self.members.clear();
                }
                self.status = match failure {
                    Failed::Unknown(message) | Failed::Partial(message) => message,
                    Failed::Changed => "Registration changed. Reload the library.".into(),
                    other => ty_plus_tiles::reason(other),
                };
                reload
            }
        }
    }

    fn start(&mut self, ui: &mut Ui<'_>, root: &Path, action: Action) {
        if self.busy() {
            return;
        }
        let wake = ui.waker();
        let active = self.active.clone();
        let root = root.to_owned();
        let (send, receive) = channel();
        self.started = true;
        let result = std::thread::Builder::new().spawn(move || {
            if send.send(action.run(&root, &active)).is_ok() {
                wake.wake();
            }
        });
        if result.is_ok() {
            self.pending = Some(receive);
            self.status = "Checking the library…".into();
        } else {
            self.status = "Cannot start a storage worker.".into();
        }
    }

    fn list(&mut self, ui: &mut Ui<'_>, panel: u8) -> Option<Action> {
        let hint = tr(ui, "Find a preset or group");
        ui.text_input(&mut self.query)
            .placeholder(hint)
            .w_fill()
            .response();
        let (new, reload) = ui.row().gap(2).w_fill().children(|ui| {
            for (filter, label) in [(false, "All"), (true, "On panel")] {
                if crate::ui::navigation::tab(ui, label, self.on_panel == filter, false).clicked() {
                    self.on_panel = filter;
                }
            }
            (
                crate::ui::navigation::tab(ui, "New", false, false).clicked(),
                crate::ui::navigation::tab(ui, "Reload", false, false).clicked(),
            )
        });
        if new {
            self.status.clear();
            self.creating = true;
            return None;
        } else if reload {
            return Some(Action::Load);
        }
        let query = self.query.trim().to_lowercase();
        let mut selected = None;
        for entry in &self.entries {
            if !entry.title.to_lowercase().contains(&query)
                || (self.on_panel && !entry.panels.contains(&panel))
            {
                continue;
            }
            let panels = entry
                .panels
                .iter()
                .copied()
                .collect::<std::collections::BTreeSet<_>>();
            let placement = if panels.is_empty() {
                tr(ui, "Not placed").into()
            } else {
                format!(
                    "Panel {}",
                    panels
                        .into_iter()
                        .map(|n| n.to_string())
                        .collect::<Vec<_>>()
                        .join(", ")
                )
            };
            if ui.key(&entry.id, |ui| {
                let clicked = preset(ui, &entry.title, false, false).clicked();
                ui.text(format!("{} · {placement}", tr(ui, &entry.kind)))
                    .text_sm()
                    .muted()
                    .w_fill();
                clicked
            }) {
                selected = Some(entry.clone());
            }
        }
        if let Some(entry) = selected {
            self.select(entry);
            ui.waker().wake();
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

    fn edit(&mut self, ui: &mut Ui<'_>, panel: u8) -> Option<Action> {
        if let Some((_, review)) = &self.script {
            ui.text("Trust and run this script once?").w_fill();
            ui.text(review.asset().path.display().to_string()).w_fill();
            ui.text("SHA-256");
            for row in review.asset().revision.as_bytes().chunks(16) {
                ui.text(String::from_utf8_lossy(row).as_ref()).w_fill();
            }
            ui.text(format!(
                "Comp ID {} · Layer IDs {:?}",
                review.target().comp,
                review.target().layers
            ))
            .w_fill();
            ui.text("Scripts run with AE permissions. They can change files and projects beyond this selection. Undo is not guaranteed.").w_fill();
            let (cancel, run) = ui.row().w_fill().gap(4).children(|ui| {
                (
                    ui.button(tr(ui, "Cancel")).clicked(),
                    ui.button(tr(ui, "Trust and run")).w_fill().clicked(),
                )
            });
            if cancel || run {
                let (ticket, review) = self.script.take()?;
                let approval = self.panel.answer(&ticket, run && !cancel);
                if cancel {
                    self.status = "Cancelled. Script not run.".into();
                }
                return Some(Action::Run(review, approval?, self.connection.clone()?));
            }
            return None;
        }
        if let Some((ticket, title)) = &self.confirm {
            let [abort, confirm] = crate::ui::actions::removal(ui, title);
            let (cancel, remove) = (abort.clicked(), confirm.clicked());
            if cancel || remove {
                let approval = self.panel.answer(ticket, remove && !cancel);
                self.confirm = None;
                if cancel {
                    self.status = "Cancelled. No changes.".into();
                }
                return approval.map(Action::Remove);
            }
            return None;
        }
        if self.selected.is_none() && !self.creating {
            return self.list(ui, panel);
        }
        if ui
            .button(tr(ui, "Back to library"))
            .small()
            .ghost()
            .w_fill()
            .clicked()
        {
            self.selected = None;
            self.destination = None;
            self.creating = false;
            self.create_kind = None;
            self.editing = false;
            self.title.clear();
            self.path.clear();
            self.members.clear();
            return None;
        }
        if let Some(entry) = self
            .entries
            .iter()
            .find(|entry| Some(&entry.id) == self.selected.as_ref())
            .cloned()
        {
            ui.heading(&entry.title).w_fill();
            ui.text(tr(ui, &entry.kind)).text_sm().muted().w_fill();
            if !self.editing {
                ui.text(tr(ui, "Destination panel"))
                    .text_sm()
                    .muted()
                    .w_fill();
                let current = self.destination.unwrap_or(panel);
                if let (Some(number), _) = crate::ui::navigation::panels(ui, current, false) {
                    self.destination = Some(number);
                }
                let destination = self.destination.unwrap_or(panel);
                let count = entry.panels.iter().filter(|&&n| n == destination).count();
                if count > 0 {
                    ui.text(format!(
                        "Tiles on this panel · {count}. New tiles share this registration."
                    ))
                    .w_fill();
                }
                match library::destination(&entry) {
                    Err(message) => {
                        ui.text(message).w_fill();
                    }
                    Ok(_) => {
                        if crate::ui::actions::place(ui, destination).clicked() {
                            return Some(Action::Edit(entry, Edit::Place(destination)));
                        }
                    }
                }
                if entry.kind == "group" {
                    for member in self
                        .entries
                        .iter()
                        .filter(|item| entry.members.contains(&item.id))
                    {
                        ui.text(&member.title).text_sm().muted().w_fill();
                    }
                }
                if entry.kind == "script" {
                    if let Some(connection) = &self.connection {
                        if ui
                            .button(tr(ui, "Review script…"))
                            .small()
                            .w_fill()
                            .clicked()
                        {
                            return Some(Action::Inspect(entry, connection.clone()));
                        }
                    }
                }
                if ui
                    .button(tr(ui, "Edit details"))
                    .small()
                    .ghost()
                    .w_fill()
                    .clicked()
                {
                    self.editing = true;
                }
                return None;
            }
            ui.text_input(&mut self.title)
                .placeholder("Title")
                .w_fill()
                .response();
            let (rename, duplicate) = ui.row().w_fill().gap(4).children(|ui| {
                (
                    ui.button(tr(ui, "Rename")).small().w_fill().clicked(),
                    ui.button(tr(ui, "Duplicate")).small().w_fill().clicked(),
                )
            });
            if rename {
                return Some(Action::Edit(entry, Edit::Rename(self.title.clone())));
            }
            if duplicate {
                return Some(Action::Edit(entry, Edit::Duplicate(self.title.clone())));
            }
            if entry.definition.is_some() {
                ui.text(
                    "Restore replaces the editor’s saved settings. It does not apply them in AE.",
                )
                .w_fill();
                if ui.button(tr(ui, "Restore to editor")).w_fill().clicked() {
                    return Some(Action::Restore(entry));
                }
                if ui.button(tr(ui, "Replace from editor")).w_fill().clicked() {
                    return Some(Action::Update(entry));
                }
            } else if entry.kind == "group" {
                for id in &self.members {
                    if let Some(member) = self.entries.iter().find(|item| &item.id == id) {
                        ui.text(format!("{} · {}", member.title, member.kind))
                            .w_fill();
                    }
                }
                let selected = self.group(ui);
                if ui.button(tr(ui, "Save group members")).w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Members(selected)));
                }
            } else if matches!(entry.kind.as_str(), "script" | "preset") {
                ui.text_input(&mut self.path)
                    .placeholder("Managed asset path")
                    .response();
                if ui.button(tr(ui, "Verify and relink")).w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Relink(PathBuf::from(&self.path))));
                }
            }
            if ui.button(tr(ui, "Remove…")).w_fill().clicked() {
                match library::request_removal(&mut self.panel, &entry) {
                    Ok(ticket) => self.confirm = Some((ticket, entry.title)),
                    Err(error) => self.status = ty_plus_tiles::reason(error),
                }
            }
        } else if self.creating {
            let Some(kind) = self.create_kind else {
                for (label, kind) in [
                    ("Managed file", CreateKind::Asset),
                    ("Saved fade", CreateKind::Fade),
                    ("Saved easing", CreateKind::Easing),
                    ("Group", CreateKind::Group),
                ] {
                    if ui.button(tr(ui, label)).small().w_fill().clicked() {
                        self.create_kind = Some(kind);
                    }
                }
                return None;
            };
            ui.text_input(&mut self.title)
                .placeholder("Title")
                .w_fill()
                .response();
            return match kind {
                CreateKind::Asset => {
                    ui.text("Choose a managed .ffx or script. Registration does not run it.")
                        .text_sm()
                        .muted()
                        .w_fill();
                    ui.text_input(&mut self.path)
                        .placeholder("Managed asset path")
                        .w_fill()
                        .response();
                    ui.button(tr(ui, "Verify and register"))
                        .small()
                        .primary()
                        .w_fill()
                        .clicked()
                        .then(|| {
                            Action::Create(
                                self.title.clone(),
                                New::Local(PathBuf::from(&self.path)),
                            )
                        })
                }
                CreateKind::Fade | CreateKind::Easing => {
                    let (label, key) = match kind {
                        CreateKind::Fade => ("Copy saved Fade settings", "motion"),
                        _ => ("Copy saved Easing curve", "easing"),
                    };
                    ui.button(tr(ui, label))
                        .small()
                        .primary()
                        .w_fill()
                        .clicked()
                        .then(|| Action::Save(self.title.clone(), key))
                }
                CreateKind::Group => {
                    let selected = self.group(ui);
                    ui.button(tr(ui, "Create group"))
                        .small()
                        .primary()
                        .w_fill()
                        .clicked()
                        .then(|| Action::Create(self.title.clone(), New::Group(selected)))
                }
            };
        }
        None
    }

    pub fn ui(&mut self, ui: &mut Ui<'_>, root: Option<&Path>, panel: u8) -> bool {
        let changed = self.poll();
        let Some(root) = root else {
            ui.text(tr(ui, "Choose a workspace first.")).w_fill();
            return changed;
        };
        if !self.busy() && self.entries.iter().any(|entry| !entry.visible()) {
            self.entries.retain(Entry::visible);
            if self
                .selected
                .as_ref()
                .is_some_and(|id| !self.entries.iter().any(|entry| &entry.id == id))
            {
                self.panel.cancel();
                self.confirm = None;
                self.script = None;
                self.selected = None;
                self.editing = false;
            }
            if self.selected.is_none() && !self.creating {
                self.started = false;
            } else {
                self.status = "Registration changed. Reload the library after editing.".into();
            }
        }
        if !self.started {
            self.start(ui, root, Action::Load);
        }
        if !self.status.is_empty() {
            ui.text(tr(ui, &self.status)).text_sm().muted().w_fill();
        }
        if !self.busy() {
            if let Some(action) = self.edit(ui, panel) {
                self.start(ui, root, action);
            }
        }
        changed
    }
}
