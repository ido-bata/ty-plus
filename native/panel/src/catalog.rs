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
    catalog::{Item, Job, Offer, Package, Register, Reply},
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
    updates: Vec<String>,
    notices: Vec<Notice>,
    selected: Option<usize>,
    registered: Option<(String, Item)>,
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
    pub(crate) fn library_blocked(&mut self) {
        self.status = "Finish the open Library edit or confirmation, then try again.".into();
    }

    pub(crate) fn take_registration(&mut self) -> Option<(String, Item)> {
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
        self.pending = None;
        let mut changed = false;
        self.status = match result {
            Err(e) => {
                changed = matches!(e, Failed::Unknown(_));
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
                self.registered = self
                    .selected
                    .take()
                    .and_then(|index| self.results.get(index).cloned())
                    .map(|item| (id, item));
                "Registered in Library. Nothing placed or run.".into()
            }
            Ok(Outcome::Catalog(Reply::Installed(name))) => {
                changed = true;
                self.selected = None;
                self.packages.clear();
                self.updates.clear();
                format!("Installed {name}. Open Packages to review it.")
            }
            Ok(Outcome::Catalog(Reply::Removed { id, title })) => {
                changed = true;
                self.selected = None;
                self.packages.retain(|p| p.id() != id);
                self.updates.clear();
                format!("Removed {title}.")
            }
            Ok(Outcome::Catalog(Reply::Packages(packages))) => {
                self.packages = packages;
                self.updates.clear();
                format!("{} installed packages.", self.packages.len())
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
        let label = task.label();
        self.status.clear();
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
            ui.text(tr(ui, &pending.label)).text_sm().w_fill();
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
            ui.text("SHA-256").w_fill();
            for chunk in file.sha256.as_bytes().chunks(16) {
                ui.text(std::str::from_utf8(chunk).unwrap_or_default())
                    .w_fill();
            }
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
            ui.text("Nothing runs automatically. Review scripts and packages before use.")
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
            if let Some((_, item)) = &self.registered {
                ui.text(format!(
                    "{} · r{} · {}",
                    item.title, item.revision, item.content_id
                ))
                .w_fill();
                if ui
                    .button(tr(ui, "Open in Library"))
                    .small()
                    .primary()
                    .w_fill()
                    .clicked()
                {
                    self.opening = true;
                    return None;
                }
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

    fn installed(&mut self, ui: &mut Ui<'_>) -> Option<Task> {
        if let Some(package) = self.selected.and_then(|i| self.packages.get(i)) {
            ui.text(format!(
                "Remove {} ({}, r{}) and its installed files?",
                package.title(),
                package.id(),
                package.revision()
            ))
            .w_fill();
            if let Some(details) = package.removal_details() {
                ui.text(details).w_fill();
                if button(ui, "Confirm removal") {
                    let index = self.selected.take()?;
                    let selected = self.packages.remove(index);
                    let label = format!("Removing {}…", selected.title());
                    return Some(Task::catalog(selected.confirm_removal(), label));
                }
            } else {
                ui.text("Cannot verify this install. Check the files or confirm the same revision in Search to verify the archive.").w_fill();
            }
            if button(ui, "Cancel") {
                self.selected = None
            }
        } else {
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
                ui.text(format!(
                    "{} · {} · r{}",
                    package.title(),
                    package.id(),
                    package.revision()
                ))
                .w_fill();
                if button(ui, "Review removal") {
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
