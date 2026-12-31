//! Library edits run off the AE and UI threads. No operation runs on registration.
mod ffx_import;
mod registration;
#[cfg(test)]
use crate::fixture::AeContext;
use crate::{
    dock::Lease,
    host,
    ui::navigation::{labels::tr, preset_row},
};
#[cfg(not(test))]
use aepic_core::AeContext;
use cpui::{Bitmap, Ui};
use registration::Creation;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, Receiver, TryRecvError},
        Arc,
    },
};
use ty_plus_tiles::scripts::Review;
use ty_plus_tiles::{
    library::{self, AnimationImport, Approval, Edit, Entry, New, Ticket},
    preview, Failed, Panel,
};

enum Action {
    Load,
    Browse(PathBuf),
    OpenGroup(Entry),
    ReviewAnimation(PathBuf),
    CopyAnimation(AnimationImport),
    OpenRegistration(String, ty_plus_tiles::catalog::Registration),
    Create(String, New),
    Save(String, &'static str),
    Edit(Entry, Edit),
    Picture(Entry, PathBuf, bool),
    Restore(Entry),
    Update(Entry),
    Remove(Approval),
    DeleteOriginal(Approval),
    Inspect(Entry, Connection),
    Run(Box<Review>, Approval, Connection),
}

enum Confirm {
    Removal(Ticket, String),
    Deletion(Ticket, String),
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
    Folder(library::Listing),
    Animation(AnimationImport),
    Review(Box<Review>, Vec<Entry>),
    Report(String),
}

struct Reply {
    entries: Vec<Entry>,
    focus: Option<Box<Entry>>,
    destination: Option<u8>,
    thumbnails: Thumbnails,
    message: String,
    changed: bool,
}

type Thumbnails = BTreeMap<String, Option<(Bitmap, String)>>;

fn thumbnails(root: &Path, entries: &[Entry], active: &dyn Fn() -> bool) -> Thumbnails {
    let mut result = Thumbnails::new();
    // At most 4 MiB of RGBA thumbnails per listing.
    for entry in entries.iter().take(256) {
        if !active() {
            break;
        }
        let item = match preview::read(root, entry) {
            Ok(Some(image)) => Bitmap::from_rgba(image.width, image.height, image.rgba)
                .map(|bitmap| (bitmap, image.path)),
            Ok(None) => continue,
            Err(_) => None,
        };
        result.insert(entry.id.clone(), item);
    }
    result
}

impl Action {
    fn progress(&self) -> String {
        match self {
            Self::Load => "Reading registrations…".into(),
            Self::Browse(_) => "Reading managed folder…".into(),
            Self::ReviewAnimation(path) => format!("Checking {}…", path.display()),
            Self::CopyAnimation(review) => format!("Copying {} to the workspace…", review.title()),
            Self::Create(_, New::Folder { path, .. }) => format!("Scanning {}…", path.display()),
            Self::Create(title, _) => format!("Registering {title}…"),
            Self::OpenRegistration(_, source) => format!("Verifying {}…", source.label()),
            Self::OpenGroup(entry) => format!("Opening {}…", entry.title),
            Self::Edit(entry, Edit::Place(panel)) => {
                format!("Placing {} on panel {panel}…", entry.title)
            }
            Self::Edit(entry, _) | Self::Picture(entry, ..) | Self::Update(entry) => {
                format!("Updating {}…", entry.title)
            }
            Self::Save(title, _) => format!("Saving {title}…"),
            Self::Restore(entry) => format!("Restoring {}…", entry.title),
            Self::Remove(_) => "Removing the registration…".into(),
            Self::DeleteOriginal(_) => "Deleting the registration and original…".into(),
            Self::Inspect(entry, _) => {
                format!("Checking {} and the current selection…", entry.title)
            }
            Self::Run(review, ..) => format!("Running {} once…", review.asset().path.display()),
        }
    }

    fn run(self, root: &Path, active: &dyn Fn() -> bool) -> Result<Outcome, Failed> {
        if !active() {
            return Err(Failed::Expired);
        }
        let changed = !matches!(
            self,
            Self::Load | Self::OpenGroup(_) | Self::OpenRegistration(..)
        );
        let mut expected = None;
        let mut focus = None;
        let mut destination = None;
        let message = match self {
            Self::Load => "",
            Self::Browse(path) => return library::browse(root, &path, active).map(Outcome::Folder),
            Self::OpenGroup(entry) => {
                expected = Some(entry);
                "Group members · no scripts or effects have run."
            }
            Self::OpenRegistration(id, source) => {
                expected = Some(source.open(root, &id)?);
                match source {
                    ty_plus_tiles::catalog::Registration::Download(_) => {
                        "Verified download. Choose a destination to place it."
                    }
                    ty_plus_tiles::catalog::Registration::Package(..) => {
                        "Verified package copy. Choose a destination to place it."
                    }
                }
            }
            Self::ReviewAnimation(source) => {
                let review = AnimationImport::inspect(root, &source)?;
                if !active() {
                    return Err(Failed::Expired);
                }
                return Ok(Outcome::Animation(review));
            }
            Self::CopyAnimation(review) => {
                let entry = review.register(root, active)?;
                destination = entry.panels.first().copied();
                expected = Some(entry);
                if destination.is_some() {
                    "Already registered. Show the existing tile or place another."
                } else {
                    "Registered. Choose a panel to place the preset."
                }
            }
            Self::Create(title, source) => {
                focus = Some(library::create_while(root, &title, source, active)?);
                "Registered. Nothing placed or run."
            }
            Self::Save(title, kind) => {
                focus = Some(library::capture_settings(root, &title, kind)?);
                "Saved reusable settings."
            }
            Self::Edit(entry, change) => {
                if let Edit::Place(panel) = &change {
                    destination = Some(*panel);
                }
                focus = Some(library::edit(root, &entry, change)?);
                if destination.is_some() {
                    "Placed. Nothing has run."
                } else {
                    "Updated the registration."
                }
            }
            Self::Picture(entry, path, icon) => {
                preview::replace(root, &entry, &path, icon)?;
                focus = Some(entry.id);
                "Image verified and linked."
            }
            Self::Restore(entry) => {
                library::restore_settings(root, &entry, active)?;
                focus = Some(entry.id);
                if entry.kind == "motion" {
                    "Open Fade and choose Use saved. Review the selected layers."
                } else {
                    "Open Easing and choose Use saved. Preview your destination."
                }
            }
            Self::Update(entry) => {
                focus = Some(library::update_settings(root, &entry)?);
                "Updated this preset from the editor's saved settings."
            }
            Self::Remove(approval) => {
                library::confirm_removal(root, approval)?;
                "Removed every placement. Original files are unchanged."
            }
            Self::DeleteOriginal(approval) => {
                library::confirm_deletion(root, approval)?;
                "Removed every placement and deleted the managed original."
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
        if expected
            .as_ref()
            .is_some_and(|expected| !entries.contains(expected))
        {
            return Err(Failed::Changed);
        }
        let selected = match focus {
            Some(id) => Some(
                entries
                    .iter()
                    .find(|e| e.id == id)
                    .cloned()
                    .ok_or(Failed::Changed)?,
            ),
            None => expected,
        };
        Ok(Outcome::Listed(Reply {
            focus: selected.map(Box::new),
            destination,
            thumbnails: thumbnails(root, &entries, active),
            entries,
            message: message.into(),
            changed,
        }))
    }
}

pub struct Editor {
    active: Arc<AtomicBool>,
    scanning: bool,
    panel: Panel,
    entries: Vec<Entry>,
    thumbnails: Thumbnails,
    pending: Option<Receiver<Result<Outcome, Failed>>>,
    connection: Option<Connection>,
    script: Option<(Ticket, Box<Review>)>,
    confirm: Option<Confirm>,
    started: bool,
    creating: bool,
    on_panel: bool,
    folder: Option<String>,
    managed: Option<library::Listing>,
    editing: bool,
    kind: Creation,
    import: ffx_import::Import,
    show: Option<(u8, Entry)>,
    selected: Option<String>,
    destination: Option<u8>,
    query: String,
    title: String,
    path: String,
    description: String,
    image: String,
    recursive: bool,
    members: Vec<String>,
    status: String,
}

impl Default for Editor {
    fn default() -> Self {
        let mut panel = Panel::default();
        panel.set_visible(true);
        Self {
            active: Arc::new(AtomicBool::new(true)),
            scanning: false,
            panel,
            entries: vec![],
            thumbnails: Thumbnails::new(),
            pending: None,
            confirm: None,
            script: None,
            connection: None,
            started: false,
            creating: false,
            on_panel: false,
            folder: None,
            managed: None,
            editing: false,
            kind: Creation::File,
            import: ffx_import::Import::default(),
            show: None,
            selected: None,
            destination: None,
            query: String::new(),
            title: String::new(),
            path: String::new(),
            description: String::new(),
            image: String::new(),
            recursive: true,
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
    pub(crate) fn take_panel(&mut self) -> Option<(u8, Entry)> {
        self.show.take()
    }

    pub(crate) fn open_registration(
        &mut self,
        ui: &mut Ui<'_>,
        root: &Path,
        id: String,
        source: ty_plus_tiles::catalog::Registration,
    ) {
        if self.busy()
            || self.script.is_some()
            || self.confirm.is_some()
            || self.creating
            || self.editing
        {
            self.status =
                "Finish the open edit first. Return to Online to open the saved item.".into();
            return;
        }
        self.managed = None;
        self.start(ui, root, Action::OpenRegistration(id, source));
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
            || self.editing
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
    fn importing(&self) -> bool {
        self.creating && self.kind == Creation::Import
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
        let scanning = std::mem::take(&mut self.scanning);
        match reply {
            Ok(Outcome::Animation(review)) => {
                if self.active.load(Ordering::Acquire) {
                    self.status.clear();
                    self.import.review = Some(review);
                } else {
                    self.status = "Cancelled. No changes.".into();
                }
                false
            }
            Ok(Outcome::Review(review, entries)) => {
                self.entries = entries;
                self.thumbnails.clear();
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
            Ok(Outcome::Folder(listing)) => {
                if self.active.load(Ordering::Acquire) {
                    self.managed = Some(listing);
                    self.status.clear();
                }
                false
            }
            Ok(Outcome::Listed(Reply {
                entries,
                focus,
                destination,
                thumbnails,
                message,
                changed,
            })) => {
                self.entries = entries;
                self.thumbnails = thumbnails;
                self.managed = None;
                if self.importing() {
                    self.import = ffx_import::Import::default();
                }
                self.status = message;
                self.selected = None;
                self.destination = None;
                self.creating = false;
                self.editing = false;
                self.members.clear();
                self.title.clear();
                self.path.clear();
                self.image.clear();
                self.description.clear();
                if let Some(entry) = focus {
                    self.select(*entry);
                    self.destination = destination;
                }
                changed
            }
            Err(failure) if self.importing() => {
                self.import.dismiss();
                let reload = matches!(
                    failure,
                    Failed::Changed | Failed::Partial(_) | Failed::Unknown(_)
                );
                if reload {
                    self.entries.clear();
                    self.thumbnails.clear();
                }
                self.status = match failure {
                    Failed::Expired => {
                        "Import stopped. Check your workspace and review the file again.".into()
                    }
                    Failed::Partial(message) | Failed::Unknown(message) => message,
                    Failed::Changed => {
                        "Registration changed. Check Library before trying again.".into()
                    }
                    other => format!(
                        "{} Review the file again or choose another.",
                        ty_plus_tiles::reason(other)
                    ),
                };
                reload
            }
            Err(failure) => {
                if scanning && matches!(failure, Failed::Expired | Failed::Partial(_)) {
                    let partial = matches!(failure, Failed::Partial(_));
                    self.status = match failure {
                        Failed::Partial(message) => message,
                        _ => "Scan cancelled. No registrations or groups changed.".into(),
                    };
                    if partial {
                        self.entries.clear();
                        self.thumbnails.clear();
                    }
                    return partial;
                }
                let reload = matches!(
                    failure,
                    Failed::Changed | Failed::Unknown(_) | Failed::Partial(_)
                );
                if reload {
                    self.entries.clear();
                    self.thumbnails.clear();
                    self.selected = None;
                    self.destination = None;
                    self.creating = false;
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
        self.scanning = matches!(action, Action::Create(_, New::Folder { .. }));
        self.status = action.progress();
        self.active = Arc::new(AtomicBool::new(true));
        let active = self.active.clone();
        let lease = self.connection.as_ref().map(|c| c.lease.clone());
        let root = root.to_owned();
        let (send, receive) = channel();
        self.started = true;
        let result = std::thread::Builder::new().spawn(move || {
            let current =
                || active.load(Ordering::Acquire) && lease.as_ref().is_none_or(Lease::active);
            if send.send(action.run(&root, &current)).is_ok() {
                wake.wake();
            }
        });
        if result.is_ok() {
            self.pending = Some(receive);
        } else {
            self.scanning = false;
            self.status = "Cannot start a storage worker.".into();
        }
    }

    fn select(&mut self, entry: Entry) {
        self.editing = false;
        self.selected = Some(entry.id);
        self.title = entry.title;
        self.members = entry.members;
        self.description = entry.description;
        self.image = entry.picture.or(entry.icon).unwrap_or_default();
        self.path = entry.path.unwrap_or_default();
        self.destination = None;
    }

    fn row(&self, ui: &mut Ui<'_>, entry: &Entry, label: &str) -> bool {
        ui.row().w_fill().gap(4).children(|ui| {
            if let Some(Some((bitmap, _))) = self.thumbnails.get(&entry.id) {
                ui.image(bitmap).size(32, 32).alt(&entry.title);
            }
            preset_row(
                ui,
                label,
                self.selected.as_ref() == Some(&entry.id),
                false,
                true,
            )
            .clicked()
        })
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
        if let Some(confirm) = &self.confirm {
            let (ticket, title, deleting) = match confirm {
                Confirm::Removal(ticket, title) => (ticket, title, false),
                Confirm::Deletion(ticket, title) => (ticket, title, true),
            };
            let [abort, confirm_button] = if deleting {
                crate::ui::actions::deletion(ui, title)
            } else {
                crate::ui::actions::removal(ui, title)
            };
            let (cancel, remove) = (abort.clicked(), confirm_button.clicked());
            if cancel || remove {
                let approval = self.panel.answer(ticket, remove && !cancel);
                self.confirm = None;
                if cancel {
                    self.status = "Cancelled. No changes.".into();
                }
                return approval.map(|approval| {
                    if deleting {
                        Action::DeleteOriginal(approval)
                    } else {
                        Action::Remove(approval)
                    }
                });
            }
            return None;
        }
        self.browse(ui, panel)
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
        if self.importing()
            && self.busy()
            && self.active.load(Ordering::Acquire)
            && ui.button("Cancel import").w_fill().clicked()
        {
            self.active.store(false, Ordering::Release);
            self.status = "Stopping the import. Checking what was saved…".into();
        }
        if self.scanning
            && self.active.load(Ordering::Acquire)
            && ui.button(tr(ui, "Cancel scan")).small().w_fill().clicked()
        {
            self.active.store(false, Ordering::Release);
            self.status = "Stopping the scan. Checking what was saved…".into();
        }
        if !self.busy() {
            if let Some(action) = self.edit(ui, panel) {
                self.start(ui, root, action);
            }
        }
        changed
    }
}
