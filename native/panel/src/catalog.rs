//! Catalog UI. Only a confirmation can send a download, install or removal.
//! File access, network, verification, extraction and registration stay off the UI thread.
use crate::ui::navigation::{labels::tr, preset};
use cpui::Ui;
#[cfg(all(unix, not(test)))]
use std::{
    ffi::{CStr, OsStr},
    os::unix::ffi::OsStrExt,
};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, Receiver, TryRecvError},
        Arc,
    },
};
use ty_plus_tiles::{
    catalog::{Item, Job, Migration, Offer, Package, Register, Registration, Reply},
    notifications::{Action, Inbox, Notice},
    reason, Failed,
};

// Locate the loaded plugin, not the host executable or current directory.
#[cfg(all(unix, not(test)))]
pub(crate) fn image() -> Option<PathBuf> {
    let mut info = std::mem::MaybeUninit::<libc::Dl_info>::uninit();
    // SAFETY: dladdr receives the address of a live function in this module.
    // Its image name is copied while the module is still loaded.
    let image = unsafe {
        if libc::dladdr(image as *const () as *const libc::c_void, info.as_mut_ptr()) == 0 {
            return None;
        }
        let name = info.assume_init().dli_fname;
        if name.is_null() {
            return None;
        }
        PathBuf::from(OsStr::from_bytes(CStr::from_ptr(name).to_bytes()))
    };
    if !image.is_absolute() || !image.parent()?.ends_with("MacOS") {
        return None;
    }
    Some(image)
}

#[cfg(test)]
pub(crate) fn image() -> Option<PathBuf> {
    None
}

#[cfg(not(test))]
fn resources() -> Option<PathBuf> {
    Some(image()?.parent()?.parent()?.join("Resources"))
}

enum Task {
    Catalog { job: Job, label: String },
    News(Action),
}

impl Task {
    fn catalog(job: Job, label: impl Into<String>) -> Self {
        Self::Catalog {
            job,
            label: label.into(),
        }
    }

    fn search(query: &str, offset: u32) -> Self {
        let query = query.trim();
        let label = if query.is_empty() {
            "Searching all catalog items…".into()
        } else {
            format!("Searching for {query}…")
        };
        Self::catalog(Job::page(query, offset), label)
    }

    fn label(&self) -> String {
        match self {
            Self::Catalog { label, .. } => label.clone(),
            Self::News(Action::Load) => "Loading notices…".into(),
            Self::News(Action::Refresh) => "Refreshing notices…".into(),
            Self::News(Action::Read(notice)) => format!("Marking {} as read…", notice.name()),
        }
    }
}

enum Outcome {
    Catalog(Reply),
    News(Inbox),
}

struct Pending {
    registration: Option<Registration>,
    rx: Receiver<Result<Outcome, Failed>>,
    cancel: Arc<AtomicBool>,
    cancellable: bool,
    label: String,
}

impl Drop for Pending {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Release)
    }
}

#[derive(Default, PartialEq, Eq, Clone, Copy)]
enum Page {
    #[default]
    Catalog,
    Packages,
    Notices,
}

#[derive(Default)]
pub struct Editor {
    page: Page,
    query: String,
    searched: String,
    previous: Option<u32>,
    next: Option<u32>,
    results: Vec<Item>,
    saved: bool,
    packages: Vec<Package>,
    migration: Option<Box<Migration>>,
    updates: Vec<String>,
    notices: Vec<Notice>,
    selected: Option<usize>,
    registered: Option<(String, Registration)>,
    opening: bool,
    pending: Option<Pending>,
    status: String,
    workspace: Option<PathBuf>,
}

fn button(ui: &mut Ui<'_>, label: &str) -> bool {
    ui.button(tr(ui, label))
        .small()
        .w_fill()
        .response()
        .clicked()
}

fn message(error: Failed) -> String {
    match error {
        Failed::Unknown(detail) => format!("Check saved items. {detail}"),
        Failed::Changed => "The saved item changed. Reload and review.".into(),
        other => reason(other),
    }
}

impl Editor {
    pub(crate) fn take_registration(&mut self) -> Option<(String, Registration)> {
        if std::mem::take(&mut self.opening) {
            return self.registered.clone();
        }
        None
    }

    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }

    pub fn poll(&mut self) -> bool {
        let Some(pending) = &self.pending else {
            return false;
        };
        let result = match pending.rx.try_recv() {
            Err(TryRecvError::Empty) => return false,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown(
                "Worker stopped. Review before retrying.".into(),
            )),
            Ok(result) => result,
        };
        let registration = self.pending.take().and_then(|mut p| p.registration.take());
        let mut changed = false;
        self.status = match result {
            Err(e) => {
                changed = matches!(e, Failed::Unknown(_) | Failed::Partial(_));
                message(e)
            }
            Ok(Outcome::Catalog(Reply::Found(result))) => {
                self.saved = false;
                self.searched = self.query.clone();
                self.previous = (result.offset > 0)
                    .then(|| (result.offset as u32).saturating_sub(result.limit));
                let end = result.offset + result.items.len() as u64;
                self.next = if end < result.total && end > result.offset {
                    u32::try_from(end).ok()
                } else {
                    None
                };
                self.results = result.items;
                self.selected = None;
                if self.results.is_empty() {
                    "No matching items.".into()
                } else {
                    format!(
                        "{}–{end} of {}. Choose an item to review.",
                        result.offset + 1,
                        result.total
                    )
                }
            }
            Ok(Outcome::Catalog(Reply::Saved(items, rejected))) => {
                self.selected = None;
                self.saved = true;
                self.previous = None;
                self.next = None;
                self.results = items;
                format!(
                    "{} verified downloads. {rejected} could not be verified. Review an item to register it again.",
                    self.results.len()
                )
            }
            Ok(Outcome::Catalog(Reply::Registered(id))) => {
                changed = true;
                self.selected = None;
                self.registered = registration.map(|source| (id, source));
                "Registered in Library. Nothing placed or run.".into()
            }
            Ok(Outcome::Catalog(Reply::Installed(name))) => {
                changed = true;
                self.selected = None;
                self.packages.clear();
                self.updates.clear();
                format!("Installed {name}. Open Packages to review it.")
            }
            Ok(Outcome::Catalog(Reply::Migration(migration))) => {
                self.migration = Some(migration);
                self.selected = None;
                String::new()
            }
            Ok(Outcome::Catalog(Reply::Removed { id, title })) => {
                changed = true;
                self.selected = None;
                self.packages.retain(|p| p.id() != id);
                self.updates.clear();
                format!("Removed {title}. Reload Packages to review retained revisions.")
            }
            Ok(Outcome::Catalog(Reply::Packages(packages))) => {
                self.packages = packages;
                self.updates.clear();
                let saved = self
                    .packages
                    .iter()
                    .filter(|package| package.is_retained())
                    .count();
                format!(
                    "{} installed · {saved} retained.",
                    self.packages.len() - saved
                )
            }
            Ok(Outcome::Catalog(Reply::Updates(updates))) => {
                self.updates = updates;
                format!("Checked {} packages.", self.updates.len())
            }
            Ok(Outcome::News(inbox)) => {
                self.selected =
                    self.selected
                        .and_then(|i| self.notices.get(i))
                        .and_then(|opened| {
                            inbox
                                .items
                                .iter()
                                .position(|notice| notice.id() == opened.id())
                        });
                self.notices = inbox.items;
                if inbox.offline {
                    "Offline. Showing cached notices.".into()
                } else {
                    format!(
                        "{} unread notices.",
                        self.notices.iter().filter(|n| !n.read).count()
                    )
                }
            }
        };
        changed
    }

    fn start(&mut self, ui: &mut Ui<'_>, root: &Path, register: Register, task: Task) {
        self.registered = None;
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&cancel);
        let (tx, rx) = channel();
        let wake = ui.waker();
        let root = root.to_owned();
        #[cfg(test)]
        let network = crate::fixture::network_state();
        let cancellable = !matches!(&task, Task::Catalog { job, .. } if !job.cancellable());
        let (registration, progress) = match &task {
            Task::Catalog { job, .. } => (job.registration(), job.package_progress()),
            Task::News(_) => (None, None),
        };
        // A prior success does not identify the result of this request.
        self.registered = None;
        let label = task.label();
        self.status = if let Some(progress) = progress {
            progress.into()
        } else if let Some(item) = self
            .selected
            .and_then(|index| self.results.get(index))
            .filter(|_| self.page == Page::Catalog)
        {
            format!("Checking {} · r{}…", item.title, item.revision)
        } else if self.page == Page::Catalog {
            if self.query.trim().is_empty() {
                "Searching all catalog items…".into()
            } else {
                format!("Searching for “{}”…", self.query.trim())
            }
        } else if cancellable {
            "Working…".into()
        } else {
            "Removing the confirmed package…".into()
        };
        let started = std::thread::Builder::new().spawn(move || {
            #[cfg(not(test))]
            let result = match task {
                Task::Catalog { job, .. } => job
                    .run(&root, &resources().unwrap_or_default(), register, &flag)
                    .map(Outcome::Catalog),
                Task::News(action) => action.run(&root, &flag).map(Outcome::News),
            };
            #[cfg(test)]
            let result = match task {
                Task::Catalog { job, .. } => job
                    .execute(&root, &network, register, &flag)
                    .map(Outcome::Catalog),
                Task::News(action) => action
                    .execute(&root, &flag, || network.feed(&flag))
                    .map(Outcome::News),
            };
            if tx.send(result).is_ok() {
                wake.wake()
            }
        });
        if started.is_ok() {
            self.pending = Some(Pending {
                registration,
                rx,
                cancel,
                cancellable,
                label,
            })
        } else {
            self.status = "Cannot start a background task. Retry.".into()
        }
    }

    pub fn ui(&mut self, ui: &mut Ui<'_>, root: Option<&Path>, register: Register) -> bool {
        if self.workspace.as_deref() != root {
            *self = Self {
                workspace: root.map(Path::to_owned),
                ..Self::default()
            };
        }
        let changed = self.poll();
        let Some(root) = root else {
            ui.text(tr(ui, "Choose a workspace before opening the catalog."))
                .w_fill();
            return changed;
        };
        if let Some(pending) = &self.pending {
            let progress = if self.status.is_empty() {
                &pending.label
            } else {
                &self.status
            };
            ui.text(tr(ui, progress)).text_sm().w_fill();
            if pending.cancel.load(Ordering::Acquire) {
                ui.text(tr(ui, "Cancelling. A completed change may still be saved."))
                    .text_sm()
                    .muted()
                    .w_fill();
            } else if pending.cancellable && button(ui, "Cancel request") {
                pending.cancel.store(true, Ordering::Release);
                ui.waker().wake();
            }
            return changed;
        }
        let mut task = None;
        ui.row().gap(2).w_fill().children(|ui| {
            for (page, label) in [
                (Page::Catalog, "Search"),
                (Page::Packages, "Packages"),
                (Page::Notices, "Notices"),
            ] {
                if crate::ui::navigation::tab(ui, label, self.page == page, false).clicked()
                    && self.page != page
                {
                    self.page = page;
                    self.registered = None;
                    self.selected = None;
                    self.migration = None;
                    self.status.clear();
                    task = match page {
                        Page::Catalog => None,
                        Page::Packages => Some(Task::catalog(
                            Job::packages(),
                            "Loading installed packages…",
                        )),
                        Page::Notices => Some(Task::News(Action::Load)),
                    };
                }
            }
        });
        if !self.status.is_empty() {
            ui.text(tr(ui, &self.status)).text_sm().muted().w_fill();
        }
        if task.is_none() {
            task = match self.page {
                Page::Catalog => self.search(ui),
                Page::Packages => self.installed(ui),
                Page::Notices => self.notices(ui),
            };
        }
        if let Some(task) = task {
            self.start(ui, root, register, task)
        }
        changed
    }

    fn search(&mut self, ui: &mut Ui<'_>) -> Option<Task> {
        if let Some(review) = &self.migration {
            let [cancel, confirm] = crate::ui::actions::migration(ui, &review.details());
            if cancel.clicked() {
                self.migration = None;
                self.status = "Cancelled. The installed package was kept.".into();
            } else if confirm.clicked() {
                let job = self.migration.take()?.confirm();
                return Some(Task::catalog(job, "Migrating the installed package…"));
            }
            return None;
        }
        if let Some(item) = self.selected.and_then(|i| self.results.get(i)) {
            if button(ui, "Back to results") {
                self.selected = None;
                self.status.clear();
                return None;
            }
            ui.text(&item.title).w_fill();
            ui.text(format!(
                "{} · {} · {} · r{}",
                item.author.name, item.license.id, item.content_id, item.revision
            ))
            .w_fill();
            if let Some(text) = &item.description {
                ui.text(text).w_fill();
            }
            let review = if self.saved {
                Offer::review_saved(item.clone())
            } else {
                Offer::review(item.clone())
            };
            let offer = match review {
                Ok(offer) => offer,
                Err(error) => {
                    ui.text(message(error)).w_fill();
                    return None;
                }
            };
            let file = &offer.item().files[0];
            ui.text(format!("{} · {} bytes", file.name, file.size))
                .w_fill();
            ui.text(offer.digest_label()).text_sm().w_fill();
            let package = item.creator_id.is_some();
            let inner = if package
                && self
                    .workspace
                    .as_ref()
                    .is_some_and(|p| !p.ends_with("ty-plus"))
            {
                ".ty-plus-online/ty-plus/"
            } else {
                ""
            };
            ui.text(format!("Workspace · {inner}{}", offer.destination()))
                .w_fill();
            if file.name.to_ascii_lowercase().ends_with(".jsxbin") {
                ui.text("JSXBIN can be registered. Only standalone UTF-8 JS and JSX can run here.")
                    .w_fill();
            }
            ui.text("Check scripts and packages. Nothing runs automatically.")
                .w_fill();
            if crate::ui::actions::download(ui, package, self.saved).clicked() {
                match offer.confirm() {
                    Ok(job) => {
                        let action = if package {
                            "Installing"
                        } else if self.saved {
                            "Registering"
                        } else {
                            "Downloading and registering"
                        };
                        return Some(Task::catalog(job, format!("{action} {}…", item.title)));
                    }
                    Err(error) => self.status = message(error),
                }
            }
            if button(ui, "Cancel") {
                self.selected = None;
                self.status.clear()
            }
        } else {
            if self.open_registered(ui) {
                return None;
            }
            let hint = tr(ui, "Search the catalog");
            ui.text_input(&mut self.query)
                .placeholder(hint)
                .w_fill()
                .response();
            if button(ui, "Search catalog") {
                return Some(Task::search(&self.query, 0));
            }
            if button(ui, "Saved downloads") {
                return Some(Task::catalog(Job::saved(), "Checking saved downloads…"));
            }
            if self.searched == self.query {
                for (offset, label) in [
                    (self.previous, "Previous results"),
                    (self.next, "Next results"),
                ] {
                    if let Some(offset) = offset {
                        if button(ui, label) {
                            return Some(Task::search(&self.query, offset));
                        }
                    }
                }
            }
            for (index, row) in self.results.iter().enumerate() {
                let kind = if row.creator_id.is_some() {
                    "Package"
                } else {
                    &row.kind
                };
                let label = format!("{} · {kind} · r{}", row.title, row.revision);
                if ui
                    .key(index, |ui| preset(ui, &label, false, false))
                    .clicked()
                {
                    self.registered = None;
                    self.selected = Some(index);
                    self.status.clear();
                }
            }
        }
        None
    }

    fn open_registered(&mut self, ui: &mut Ui<'_>) -> bool {
        if let Some((_, source)) = &self.registered {
            if matches!(
                (self.page, source),
                (Page::Packages, Registration::Package(..))
                    | (Page::Catalog, Registration::Download(_))
            ) {
                ui.text(source.label()).w_fill();
                if button(ui, "Open in Library") {
                    self.opening = true;
                    return true;
                }
            }
        }
        false
    }

    fn installed(&mut self, ui: &mut Ui<'_>) -> Option<Task> {
        if let Some(package) = self.selected.and_then(|i| self.packages.get(i)) {
            ui.text(format!(
                "{} · {} · r{}",
                package.title(),
                package.id(),
                package.revision()
            ))
            .w_fill();
            if let Some(details) = package.restore_details() {
                ui.text(details).w_fill();
                if button(ui, "Restore this revision") {
                    let selected = self.packages.remove(self.selected.take()?);
                    let label = format!("Restoring {}…", selected.title());
                    return Some(Task::catalog(selected.confirm_restore(), label));
                }
            } else if let Some(details) = package.archive_details() {
                ui.text(details).w_fill();
                for name in package.files() {
                    ui.text(name).w_fill();
                    if button(ui, "Add to Library") {
                        self.selected = None;
                        let label = format!("Registering {name}…");
                        return Some(Task::catalog(
                            package.clone().register(name.to_owned()),
                            label,
                        ));
                    }
                }
                if package.removal_details().is_some() {
                    ui.text(
                        "Remove this revision and its installed files? Library copies stay in place.",
                    )
                    .w_fill();
                    if button(ui, "Confirm removal") {
                        let index = self.selected.take()?;
                        let selected = self.packages.remove(index);
                        let label = format!("Removing {}…", selected.title());
                        return Some(Task::catalog(selected.confirm_removal(), label));
                    }
                } else {
                    ui.text("Missing installation record. Removal is unavailable.")
                        .w_fill();
                }
            } else if package.legacy() {
                ui.text("This version has no archive receipt. Find the same version to verify it, or keep this one and install a newer version.").w_fill();
                if button(ui, "Find available versions") {
                    self.query = package.id().into();
                    self.page = Page::Catalog;
                    self.selected = None;
                    return Some(Task::search(&self.query, 0));
                }
            } else {
                ui.text("Cannot verify the installed files. Check them before continuing.")
                    .w_fill();
            }
            if button(ui, "Cancel") {
                self.selected = None
            }
        } else {
            if self.open_registered(ui) {
                return None;
            }
            if button(ui, "Reload installed packages") {
                return Some(Task::catalog(
                    Job::packages(),
                    "Loading installed packages…",
                ));
            }
            if button(ui, "Check package updates") {
                return Some(Task::catalog(Job::updates(), "Checking package updates…"));
            }
            for status in &self.updates {
                ui.text(status).w_fill();
            }
            for (index, package) in self.packages.iter().enumerate() {
                let status = if package.is_retained() {
                    "Retained"
                } else {
                    "Current"
                };
                ui.text(format!(
                    "{status} · {} · {} · r{}",
                    package.title(),
                    package.id(),
                    package.revision()
                ))
                .w_fill();
                let label = if package.is_retained() {
                    "Review restore"
                } else if package.legacy() {
                    "Review older install"
                } else {
                    "Review package"
                };
                if button(ui, label) {
                    self.selected = Some(index)
                }
            }
        }
        None
    }

    fn notices(&mut self, ui: &mut Ui<'_>) -> Option<Task> {
        if let Some(notice) = self.selected.and_then(|i| self.notices.get(i)) {
            ui.text(notice.name()).w_fill();
            ui.text(notice.details()).w_fill();
            if button(ui, "Back to notices") {
                self.selected = None
            }
        } else {
            if button(ui, "Refresh notices") {
                return Some(Task::News(Action::Refresh));
            }
            for (index, notice) in self.notices.iter().enumerate() {
                let label = if notice.read {
                    notice.name().to_owned()
                } else {
                    format!("Unread · {}", notice.name())
                };
                if preset(ui, &label, false, false).clicked() {
                    self.selected = Some(index);
                    if !notice.read {
                        return Some(Task::News(Action::Read(notice.clone())));
                    }
                }
            }
        }
        None
    }
}
