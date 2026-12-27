//! Library edits run off the AE and UI threads. No operation runs on registration.
#[cfg(test)]
use crate::fixture::AeContext;
use crate::{dock::Lease, host, ui::navigation::preset};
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
}

impl Action {
    fn run(self, root: &Path, active: &AtomicBool) -> Result<Outcome, Failed> {
        if !active.load(Ordering::Acquire) {
            return Err(Failed::Expired);
        }
        let changed = !matches!(self, Self::Load | Self::OpenGroup(_));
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
            })) => {
                self.entries = entries;
                self.status = message;
                self.selected = None;
                self.destination = None;
                self.creating = false;
                self.members.clear();
                self.title.clear();
                self.path.clear();
                if let Some(entry) = group {
                    self.selected = Some(entry.id);
                    self.title = entry.title;
                    self.members = entry.members;
                }
                changed
            }
            Err(failure) => {
                let reload = matches!(
                    failure,
                    Failed::Changed | Failed::Unknown(_) | Failed::Partial(_)
                );
                if reload {
                    self.entries.clear();
                    self.selected = None;
                    self.destination = None;
                    self.creating = false;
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

    fn list(&mut self, ui: &mut Ui<'_>, panel: u8) {
        ui.text_input(&mut self.query)
            .placeholder("Find a preset or group")
            .w_fill()
            .response();
        let query = self.query.trim().to_lowercase();
        for entry in self
            .entries
            .iter()
            .filter(|entry| entry.panels.contains(&panel) && entry.kind != "preset")
        {
            if entry.title.to_lowercase().contains(&query) {
                for _ in entry.panels.iter().filter(|&&p| p == panel) {
                    let label = format!("Panel {panel} · {}", entry.title);
                    if preset(ui, &label, self.selected.as_ref() == Some(&entry.id), false)
                        .clicked()
                    {
                        self.selected = Some(entry.id.clone());
                        self.title = entry.title.clone();
                        self.members = entry.members.clone();
                        self.path = entry.path.clone().unwrap_or_default();
                    }
                }
            }
        }
        ui.text("All registrations").w_fill();
        for entry in &self.entries {
            if !entry.title.to_lowercase().contains(&query) {
                continue;
            }
            let label = format!("{} · {}", entry.title, entry.kind);
            if preset(ui, &label, self.selected.as_ref() == Some(&entry.id), false).clicked() {
                self.selected = Some(entry.id.clone());
                self.title = entry.title.clone();
                self.members = entry.members.clone();
                self.path = entry.path.clone().unwrap_or_default();
            }
        }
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
                    ui.button("Cancel").clicked(),
                    ui.button("Trust and run").w_fill().clicked(),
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
            if ui.button("Reload library").small().clicked() {
                return Some(Action::Load);
            }
            if ui.button("New preset or group").w_fill().clicked() {
                self.creating = true;
            } else {
                self.list(ui, panel);
                return None;
            }
        }
        if ui.button("Back to library").w_fill().clicked() {
            self.selected = None;
            self.destination = None;
            self.creating = false;
            self.title.clear();
            self.path.clear();
            self.members.clear();
            return None;
        }
        ui.text_input(&mut self.title)
            .placeholder("Title")
            .w_fill()
            .response();
        if let Some(entry) = self
            .entries
            .iter()
            .find(|entry| Some(&entry.id) == self.selected.as_ref())
            .cloned()
        {
            ui.text(format!("Editing {} · {}", entry.title, entry.kind))
                .w_fill();
            let (rename, duplicate) = ui.row().w_fill().gap(4).children(|ui| {
                (
                    ui.button("Rename").w_fill().clicked(),
                    ui.button("Duplicate").w_fill().clicked(),
                )
            });
            if rename {
                return Some(Action::Edit(entry, Edit::Rename(self.title.clone())));
            }
            if duplicate {
                return Some(Action::Edit(entry, Edit::Duplicate(self.title.clone())));
            }
            ui.text("Destination panel").w_fill();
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
            if entry.definition.is_some() {
                ui.text(
                    "Restore replaces the editor’s saved settings. It does not apply them in AE.",
                )
                .w_fill();
                if ui.button("Restore to editor").w_fill().clicked() {
                    return Some(Action::Restore(entry));
                }
                if ui.button("Replace from editor").w_fill().clicked() {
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
                if ui.button("Save group members").w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Members(selected)));
                }
            } else if matches!(entry.kind.as_str(), "script" | "preset") {
                if entry.kind == "script" {
                    ui.text("Standalone UTF-8 JSX or JS only. Select layers in AE before review.")
                        .w_fill();
                    if let Some(connection) = &self.connection {
                        if ui.button("Review script…").w_fill().clicked() {
                            return Some(Action::Inspect(entry, connection.clone()));
                        }
                    }
                }
                ui.text_input(&mut self.path)
                    .placeholder("Managed asset path")
                    .response();
                if ui.button("Verify and relink").w_fill().clicked() {
                    return Some(Action::Edit(entry, Edit::Relink(PathBuf::from(&self.path))));
                }
            }
            if ui.button("Remove…").w_fill().clicked() {
                match library::request_removal(&mut self.panel, &entry) {
                    Ok(ticket) => self.confirm = Some((ticket, entry.title)),
                    Err(error) => self.status = ty_plus_tiles::reason(error),
                }
            }
        } else {
            ui.text("Register a .ffx or script already in managed assets. Registration does not run the file.").w_fill();
            ui.text_input(&mut self.path)
                .placeholder("Managed asset path")
                .response();
            if ui.button("Verify and register").w_fill().clicked() {
                return Some(Action::Create(
                    self.title.clone(),
                    New::Local(PathBuf::from(&self.path)),
                ));
            }
            for (kind, label) in [
                ("motion", "Copy saved Fade settings"),
                ("easing", "Copy saved Easing curve"),
            ] {
                if ui.button(label).w_fill().clicked() {
                    return Some(Action::Save(self.title.clone(), kind));
                }
            }
            let selected = self.group(ui);
            if ui.button("Create group").w_fill().clicked() {
                return Some(Action::Create(self.title.clone(), New::Group(selected)));
            }
        }
        None
    }

    pub fn ui(&mut self, ui: &mut Ui<'_>, root: Option<&Path>, panel: u8) -> bool {
        let changed = self.poll();
        ui.heading("Library").w_fill();
        let Some(root) = root else {
            ui.text("Choose a workspace first.").w_fill();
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
            ui.text(&self.status).w_fill();
        }
        if !self.busy() {
            if let Some(action) = self.edit(ui, panel) {
                self.start(ui, root, action);
            }
        }
        changed
    }
}
