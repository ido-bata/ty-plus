//! A tab has its own query, selection and layout history. All disk access runs off AE.
#[path = "preferences/transfer.rs"]
mod transfer;
use super::grid::{Frame, Tab};
use super::{
    background::{self, edit, Data},
    navigation::labels::tr,
    preferences::{Action, Editor},
};
use crate::dock::Lease;
use cpui::{Bitmap, Ui};
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    sync::{
        mpsc::{channel, Receiver, TryRecvError},
        Arc,
    },
};
use transfer::Transfer;
use ty_plus_tiles::{
    load_ffx,
    preferences::{Failure, Saved, Snapshot},
    preview::{self, Preview},
    reason,
    settings::Settings,
    updates,
    workspace::{
        background::{Background, Source},
        toolbar::{Controls, Toolbar, POSITIONS},
        Board, Change, Channel, Choice, Location, Subscription,
    },
    Failed, FfxTile,
};

/// Keep the current workspace visible while its reader or a preset is running.
/// Keep the three parameter editors editable. Their dispatch checks Controls::busy.
pub fn workspace_body<'a>(
    ui: &mut Ui<'a>,
    tool: super::navigation::Tool,
    pending: bool,
    draw: impl FnOnce(&mut Ui<'a>, bool),
) {
    use super::navigation::Tool;
    let (locked, status_only) = match tool {
        Tool::Motion | Tool::Easing | Tool::Alignment => (false, false),
        Tool::Presets | Tool::Workspace | Tool::Layers => (pending, false),
        Tool::Library | Tool::Online => (pending, pending),
    };
    ui.scroll()
        .fill()
        .px(8)
        .py(4)
        .gap(4)
        .disabled(locked)
        .children(|ui| draw(ui, status_only));
}

pub enum Request {
    Preferences(Action),
    Subscribe(Subscription, Channel),
    Toolbar(Toolbar, Controls),
    Backup(PathBuf),
    Update(updates::Action<'static>),
    Switch(u8),
    Show(u8, Box<ty_plus_tiles::library::Entry>),
    Choose(Choice),
    Export(PathBuf),
    Edit(Change),
    Background(Box<edit::Save>),
}

enum Load {
    Update(updates::Report<'static>),
    Workspace(Box<Page>, Snapshot, bool),
    Recover(Snapshot),
    Detached(String),
    BackedUp,
}

fn preference_failure(error: Failure) -> Failed {
    match error {
        Failure::Unchanged(e) => Failed::Unchanged(e.to_string()),
        Failure::DamagedCopyOnly => {
            Failed::Partial("Damaged file copied. Restore failed. Reload and retry.".into())
        }
        Failure::BackupIncomplete => Failed::Partial(
            "Settings changed. Backup incomplete. Check settings/app-previous-*.json and reload."
                .into(),
        ),
        Failure::Unknown(_) => unknown_settings(),
    }
}

fn unknown_settings() -> Failed {
    Failed::Unknown("Cannot verify saved settings. Reload and check before retrying.".into())
}

struct Page {
    named: Result<Vec<ty_plus_tiles::library::Recipe>, Failed>,
    subscription: Result<Subscription, String>,
    toolbar: Result<Toolbar, String>,
    items: Result<ty_plus_tiles::library::PanelItems, Failed>,
    root: PathBuf,
    number: u8,
    tiles: Vec<FfxTile>,
    settings: Settings,
    board: Option<Arc<Board>>,
    background: Option<Arc<Data>>,
    notice: String,
    focus: Option<FfxTile>,
    reveal: Option<String>,
}

impl Page {
    fn show(&mut self, entry: &ty_plus_tiles::library::Entry) -> Result<(), Failed> {
        use ty_plus_tiles::library::{self, Destination};
        if !library::entries(&self.root)?.contains(entry) {
            return Err(Failed::Changed);
        }
        self.reveal = Some(match library::destination(entry) {
            Ok(Destination::Recipe) => {
                let board = self.board.as_ref().ok_or(Failed::Changed)?;
                let items = self.items.as_ref().map_err(Clone::clone)?;
                let placement = items
                    .recipes
                    .iter()
                    .filter(|recipe| recipe.visible() && recipe.identity().0 == entry.id)
                    .filter_map(|recipe| recipe.placement_id())
                    .find(|id| board.registration(id) == Some(entry.id.as_str()))
                    .ok_or(Failed::Changed)?;
                self.notice = format!(
                    "{} on panel {}. Open a tile to preview.",
                    entry.title, self.number
                );
                placement.into()
            }
            Ok(Destination::Animation) => {
                let tile = self
                    .tiles
                    .iter()
                    .find(|tile| tile.current() && tile.preset_id == entry.id)
                    .ok_or(Failed::Changed)?;
                self.notice = tile.unavailable.clone().unwrap_or_else(|| {
                    format!("{} selected. Check the layers before applying.", tile.title)
                });
                self.focus = Some(tile.clone());
                tile.placement_id.clone()
            }
            _ => return Err(Failed::WrongCommand),
        });
        Ok(())
    }
}

fn read(
    root: PathBuf,
    number: u8,
    previous: Option<Arc<Board>>,
    notice: String,
) -> Result<Page, Failed> {
    let root = ty_plus_tiles::selected_root(&root)?;
    let storage_error = |e: std::io::Error| Failed::Unchanged(e.to_string());
    let board = Tab::resume(
        previous,
        Some(Board::read_or_empty(&root, number).map_err(storage_error)?),
    );
    let tiles = load_ffx(&root, number).map_err(storage_error)?;
    let items = ty_plus_tiles::library::panel_items(&root, number);
    let settings = Settings::read(&root);
    let subscription = Subscription::read(&root).map_err(|error| error.to_string());
    let toolbar = Toolbar::read(&root, number).map_err(|error| error.to_string());
    let background = background::load(&root, number);
    Ok(Page {
        named: ty_plus_tiles::library::named_recipes(&root),
        subscription,
        toolbar,
        items,
        root,
        number,
        tiles,
        settings,
        board,
        background,
        notice,
        focus: None,
        reveal: None,
    })
}

#[cfg(not(test))]
fn location() -> Result<Location, Failed> {
    if cfg!(feature = "installed") {
        return crate::catalog::image()
            .map(Location::Installed)
            .ok_or_else(|| Failed::Unchanged("Cannot locate the installed plugin.".into()));
    }
    if let Some(path) = std::env::var_os("TY_PLUS_NATIVE_ROOT") {
        return Ok(Location::Isolated(path.into()));
    }
    if cfg!(feature = "e2e") {
        return Err(Failed::Unchanged("Set the isolated test workspace.".into()));
    }
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .map(|p| Location::Preferences(p.join("Library/Application Support/Ty Plus Dev")))
        .ok_or_else(|| Failed::Unchanged("Cannot locate application support.".into()))
}

#[cfg(test)]
fn location() -> Result<Location, Failed> {
    Err(Failed::Expired)
}

type PreviewReply = (String, Option<Preview>);

pub struct Shelf {
    pub operation_query: String,
    pub named: Result<Vec<ty_plus_tiles::library::Recipe>, Failed>,
    pub appearance: Editor,
    subscription: Option<Result<Subscription, String>>,
    toolbar: Option<Result<Toolbar, String>>,
    toolbar_settings: bool,
    next_channel: Option<Channel>,
    pub items: Result<ty_plus_tiles::library::PanelItems, Failed>,
    offer: Option<Box<updates::Review<'static>>>,
    pub root: Option<PathBuf>,
    pub tiles: Vec<FfxTile>,
    pub number: u8,
    pub status: String,
    background_edit: Option<edit::Editor>,
    background_doc: Option<Background>,
    background_data: Option<Arc<Data>>,
    preview_images: background::Images,
    preview_tried: BTreeSet<String>,
    preview_pending: Option<Receiver<PreviewReply>>,
    preview_cache: Option<(String, Bitmap)>,
    tabs: [Tab; 5],
    reveal: Option<String>,
    location: fn() -> Result<Location, Failed>,
    source: String,
    destination: String,
    pending: Option<Receiver<Result<Load, Failed>>>,
    transfer: Option<Transfer>,
}

impl Default for Shelf {
    fn default() -> Self {
        Self {
            operation_query: String::new(),
            named: Ok(vec![]),
            appearance: Editor::default(),
            subscription: None,
            toolbar: None,
            toolbar_settings: false,
            next_channel: None,
            offer: None,
            root: None,
            tiles: vec![],
            items: Ok(Default::default()),
            number: 1,
            status: String::new(),
            background_edit: None,
            background_doc: None,
            background_data: None,
            preview_images: Default::default(),
            preview_tried: Default::default(),
            preview_pending: None,
            preview_cache: None,
            tabs: Default::default(),
            reveal: None,
            location,
            source: String::new(),
            destination: String::new(),
            pending: None,
            transfer: None,
        }
    }
}

impl Shelf {
    #[cfg(test)]
    pub fn with_location(location: fn() -> Result<Location, Failed>) -> Self {
        Self {
            location,
            ..Self::default()
        }
    }

    fn tab(&mut self) -> &mut Tab {
        &mut self.tabs[usize::from(self.number - 1)]
    }

    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }

    pub fn start(&mut self, wake: cpui::Waker, lease: Lease, request: Request) {
        self.start_at(wake, lease, request, self.location);
    }

    /// Resolve the location again on the worker before publishing an edit.
    pub(crate) fn start_at(
        &mut self,
        wake: cpui::Waker,
        lease: Lease,
        request: Request,
        locate: impl Fn() -> Result<Location, Failed> + Send + 'static,
    ) {
        if self.busy() {
            return;
        }
        if self
            .background_edit
            .as_ref()
            .is_some_and(edit::Editor::dirty)
            && !matches!(&request, Request::Background(_))
        {
            return;
        }
        let root = self.root.clone();
        self.offer = None;
        self.status = match &request {
            Request::Update(updates::Action::Check(_)) => "Checking public releases…",
            Request::Update(updates::Action::Confirm(review)) => match review.as_ref() {
                updates::Review::Download(_) => "Checking the selected release and downloading…",
                updates::Review::Quarantine(_) => "Checking the damaged reservation…",
            },
            _ => "Checking workspace…",
        }
        .into();
        let binding = if matches!(
            request,
            Request::Choose(_)
                | Request::Preferences(_)
                | Request::Backup(_)
                | Request::Subscribe(_, _)
                | Request::Toolbar(_, _)
                | Request::Edit(_)
                | Request::Background(_)
        ) {
            root.clone()
        } else {
            None
        };
        let number = match &request {
            Request::Switch(n) if *n != self.number && self.dirty_layout() => return,
            Request::Show(..) | Request::Choose(_) | Request::Export(_) if self.dirty_layout() => {
                return
            }
            Request::Switch(n @ 1..=5) | Request::Show(n @ 1..=5, _) => *n,
            Request::Switch(_) | Request::Show(..) => return,
            Request::Choose(_) => 1,
            Request::Edit(_) if !self.tab().unlocked => return,
            Request::Edit(change)
                if self.dirty_layout() && !matches!(change, Change::Place { .. }) =>
            {
                return
            }
            Request::Edit(_)
            | Request::Update(_)
            | Request::Subscribe(_, _)
            | Request::Toolbar(_, _)
            | Request::Preferences(_)
            | Request::Export(_)
            | Request::Backup(_)
            | Request::Background(_) => self.number,
        };
        if matches!(request, Request::Show(..)) {
            self.tab().chosen = None;
        }
        let mut previous = if matches!(request, Request::Choose(_)) {
            None
        } else {
            self.tabs[usize::from(number - 1)].board.clone()
        };
        let (send, receive) = channel();
        let transfer = matches!(
            request,
            Request::Backup(_) | Request::Choose(Choice::Restore { .. })
        )
        .then(Transfer::start);
        let progress = transfer.clone();
        let updating = matches!(request, Request::Update(_));
        let task = move |locate: &dyn Fn() -> Result<Location, Failed>| {
            let active =
                || lease.active() && progress.as_ref().and_then(Transfer::stopped).is_none();
            if !active() {
                return Err(Failed::Expired);
            }
            let mut notice = String::new();
            let mut number = number;
            let mut receipt = None;
            let resume = matches!(
                request,
                Request::Choose(Choice::Resume) | Request::Preferences(_)
            );
            let mut show = None;
            let root = match request {
                Request::Update(action) => {
                    return action
                        .run(root.as_deref().ok_or(Failed::Expired)?, active)
                        .map(Load::Update);
                }
                Request::Preferences(action) => {
                    let path = locate()?.settings_root_while(active)?;
                    if let Action::Save(edit) = action {
                        if root.as_ref().is_some_and(|current| *current != path) {
                            return Err(Failed::Expired);
                        }
                        let saved = edit
                            .apply(&path, || {
                                active()
                                    && locate()
                                        .and_then(|l| l.settings_root_while(active))
                                        .is_ok_and(|p| p == path)
                            })
                            .map_err(preference_failure)?;
                        notice = match saved.status {
                            Saved::Unchanged => "Settings already match.",
                            Saved::Settings => "Settings saved.",
                            Saved::Restored => "Settings restored.",
                            Saved::Repaired => "Settings recovered. Damaged file kept.",
                        }
                        .into();
                        receipt = Some(saved);
                    } else if root.as_ref() != Some(&path) {
                        // Reload deliberately abandons the old workspace, including
                        // its layout history, even if the two layouts look alike.
                        previous = None;
                        number = 1;
                    }
                    path
                }
                Request::Choose(Choice::Resume) => locate()?.settings_root_while(active)?,
                Request::Backup(destination) => {
                    let root = root.as_deref().ok_or(Failed::Expired)?;
                    locate()?.backup(root, &destination, active)?;
                    return Ok(Load::BackedUp);
                }
                Request::Choose(choice @ Choice::Restore { .. }) => {
                    let location = locate()?;
                    if let Some(displayed) = root {
                        if displayed != location.settings_root_while(active)? {
                            return Err(Failed::Expired);
                        }
                    }
                    notice = "Backup restored. Review external references before reuse.".into();
                    location.open(choice, active)?
                }
                Request::Choose(choice) => {
                    let path = locate()?.open(choice, active)?;
                    if cfg!(feature = "installed") {
                        notice = ty_plus_tiles::workspace::running()?
                            .update_notice()
                            .unwrap_or_default();
                    }
                    path
                }
                other => {
                    let path =
                        root.ok_or_else(|| Failed::Unchanged("Choose a workspace first.".into()))?;
                    let path = ty_plus_tiles::selected_root(&path)?;
                    let current = || {
                        active()
                            && locate()
                                .and_then(|location| location.settings_root())
                                .is_ok_and(|selected| selected == path)
                    };
                    if matches!(
                        other,
                        Request::Edit(_)
                            | Request::Subscribe(_, _)
                            | Request::Toolbar(_, _)
                            | Request::Background(_)
                    ) && !current()
                    {
                        return Err(Failed::Expired);
                    }
                    if let Request::Show(_, entry) = other {
                        show = Some(entry);
                    } else if let Request::Export(destination) = other {
                        let saved = locate()?.export(&path, &destination, active)?;
                        notice = format!("Library pack saved to {}.", saved.display());
                    } else if let Request::Toolbar(snapshot, next) = other {
                        snapshot
                            .save(&path, next, current)
                            .map_err(|error| Failed::Unchanged(error.to_string()))?;
                        notice = "Toolbar saved.".into();
                    } else if let Request::Subscribe(settings, channel) = other {
                        settings
                            .save(&path, channel, current)
                            .map_err(|error| Failed::Unchanged(error.to_string()))?;
                        notice = format!(
                            "Saved the {} subscription. No update installed.",
                            channel.key()
                        );
                    } else if let Request::Background(save) = other {
                        ty_plus_tiles::workspace::background::save(
                            &path,
                            save.panel,
                            &save.next,
                            save.previous.as_ref(),
                        )
                        .map_err(|error| Failed::Unchanged(error.to_string()))?;
                        notice = "Background saved.".into();
                    } else if let Request::Edit(change) = other {
                        let mut board = previous.as_deref().ok_or(Failed::Expired)?.clone();
                        let success = match change {
                            Change::SaveSnapshot => "Panel snapshot saved.",
                            Change::ClearSnapshot => "Panel snapshot deleted.",
                            Change::MoveTo { .. } => {
                                "Tile moved. Select the destination panel to view it."
                            }
                            Change::Detach { .. } => "Tile detached. The registration was kept.",
                            _ => "Layout saved.",
                        };
                        notice = match board.edit(&path, change, current) {
                            Ok(true) => {
                                previous = Some(Arc::new(board));
                                success.into()
                            }
                            Ok(false) => "No change. Check placement, snapshot or history.".into(),
                            Err(_) if !current() => return Err(Failed::Expired),
                            Err(error) => format!("Check the layout. {error}"),
                        };
                    }
                    path
                }
            };
            let reload = || {
                let preferences =
                    Snapshot::read(&root).map_err(|e| Failed::Unchanged(e.to_string()))?;
                if receipt
                    .as_ref()
                    .is_some_and(|saved| !saved.matches(&preferences))
                {
                    return Err(unknown_settings());
                }
                if preferences.current().is_none() {
                    return Ok(Load::Recover(preferences));
                }
                if resume && locate()?.open(Choice::Resume, active)? != root {
                    return Err(Failed::Expired);
                }
                ty_plus_tiles::library::prepare_placements(&root, active).map_err(|error| {
                    match error {
                        Failed::Partial(message) | Failed::Unknown(message) => {
                            Failed::Unchanged(message)
                        }
                        other => other,
                    }
                })?;
                let mut page = read(root, number, previous, notice)?;
                if let Some(entry) = show {
                    page.show(&entry)?;
                }
                Ok(Load::Workspace(Box::new(page), preferences, resume))
            };
            match reload() {
                Err(_) if receipt.is_some() => Err(unknown_settings()),
                result => result,
            }
        };
        if !updating {
            self.status = if transfer.is_some() {
                "Checking backup files…"
            } else {
                "Checking workspace…"
            }
            .into();
        }
        let state = transfer.clone();
        if std::thread::Builder::new()
            .spawn(move || {
                let result = match task(&locate) {
                    Err(error)
                        if binding.is_some()
                            && locate().and_then(|location| location.settings_root()).ok()
                                != binding =>
                    {
                        // The choice may already be committed. Do not leave the
                        // previous workspace actionable after a failed page load.
                        let message = match error {
                            Failed::Partial(message) | Failed::Unknown(message) => message,
                            _ => "Workspace changed. Reload or choose another copy.".into(),
                        };
                        Ok(Load::Detached(message))
                    }
                    Err(error @ (Failed::Unchanged(_) | Failed::Expired)) => {
                        match state.as_ref().and_then(Transfer::stopped) {
                            Some(reason) => Err(Failed::Unchanged(reason.into())),
                            None => Err(error),
                        }
                    }
                    result => result,
                };
                if send.send(result).is_ok() {
                    wake.wake();
                }
            })
            .is_ok()
        {
            self.transfer = transfer;
            self.pending = Some(receive);
        } else {
            self.status = "Cannot start workspace reader.".into();
        }
    }

    /// Keep the workspace reader busy only while the test holds the sender.
    #[cfg(test)]
    pub(crate) fn hold_pending(&mut self) -> impl FnOnce() {
        let (send, receive) = channel();
        self.pending = Some(receive);
        move || drop(send)
    }

    pub fn poll(&mut self) -> Option<Settings> {
        let result = match self.pending.as_ref()?.try_recv() {
            Err(TryRecvError::Empty) => return None,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown(
                "Workspace reader stopped. Reload and verify changes.".into(),
            )),
            Ok(result) => result,
        };
        self.pending = None;
        self.transfer = None;
        let mut page = match result {
            Err(Failed::NoTarget) if self.root.is_none() => {
                self.status.clear();
                return None;
            }
            Err(Failed::Partial(message) | Failed::Unknown(message)) => {
                self.status = message;
                self.appearance.require_reload();
                return None;
            }
            Err(error) => {
                self.status = reason(error);
                return None;
            }
            Ok(Load::BackedUp) => {
                self.source = Path::new(&self.destination)
                    .join("ty-plus-backup")
                    .display()
                    .to_string();
                self.destination.clear();
                self.status =
                    "Backup verified in ty-plus-backup. The open workspace did not change.".into();
                return None;
            }
            Ok(Load::Update(report)) => {
                self.offer = report.offer;
                self.status = report.message;
                return None;
            }
            Ok(Load::Detached(message)) => {
                *self = Self {
                    location: self.location,
                    ..Self::default()
                };
                self.appearance.require_reload();
                self.status = message;
                return None;
            }
            Ok(Load::Recover(snapshot)) => {
                *self = Self {
                    location: self.location,
                    ..Self::default()
                };
                self.appearance.bind(snapshot);
                self.status = "Check settings/app.json before restoring.".into();
                return None;
            }
            Ok(Load::Workspace(page, snapshot, resume)) => {
                if !resume && self.root.as_ref() == Some(&page.root) {
                    self.appearance.refresh(snapshot);
                } else {
                    self.appearance.bind(snapshot);
                }
                *page
            }
        };
        if self.root.as_ref() != Some(&page.root)
            || self.subscription.as_ref() != Some(&page.subscription)
        {
            self.next_channel = None;
        }
        self.subscription = Some(page.subscription);
        self.toolbar = Some(page.toolbar);
        self.toolbar_settings = false;
        if self.root.as_ref() != Some(&page.root) {
            self.operation_query.clear();
            self.tabs = Default::default();
            self.source.clear();
            self.destination.clear();
            self.background_edit = None;
            self.background_data = None;
        }
        self.clear_background_preview();
        self.number = page.number;
        if self
            .background_edit
            .as_ref()
            .is_some_and(|editor| editor.panel() != self.number)
        {
            self.background_edit = None;
        }
        self.named = page.named;
        self.root = Some(page.root);
        self.tiles = page.tiles;
        self.items = page.items;
        self.background_doc = page.background.as_ref().map(|data| data.document().clone());
        self.background_data = page.background.clone();
        let background = page.background.map(|data| {
            let data: Arc<dyn super::grid::Backdrop> = data;
            data
        });
        self.tabs[usize::from(self.number - 1)].install(page.board, &self.tiles, background);
        if let Some(editor) = self.background_edit.as_mut() {
            editor.observe(self.background_doc.clone());
        }
        self.reveal = page.reveal;
        if self.reveal.is_some() && page.focus.is_none() {
            // A named operation opens a review from the grid, never an FFX action.
            let tab = self.tab();
            tab.query.clear();
            tab.chosen = None;
        }
        if let Some(tile) = page.focus {
            let tab = self.tab();
            tab.query.clear();
            if tab.unlocked && tile.unavailable.is_none() {
                page.notice = "Exit layout editing to apply the selected preset.".into();
            }
            tab.chosen = Some(tile);
        }
        self.status = if !page.notice.is_empty() {
            page.notice
        } else {
            String::new()
        };
        Some(page.settings)
    }

    fn backup_controls(&self, ui: &mut Ui<'_>, disabled: bool) -> Option<Request> {
        ui.heading(tr(ui, "Workspace backup")).w_fill();
        ui.text(tr(ui,"Includes settings, layouts and managed files. External files and footage need relinking.")).w_fill();
        let save = ui
            .button(tr(ui, "Back up open workspace"))
            .w_fill()
            .disabled(disabled || self.root.is_none())
            .response();
        if save.clicked() {
            return Some(Request::Backup(self.destination.clone().into()));
        }
        ui.text(tr(ui,"For recovery, enter the ty-plus-backup folder above. The restored copy opens separately.")).w_fill();
        let open = ui
            .button(tr(ui, "Restore and open backup"))
            .w_fill()
            .disabled(disabled || self.source.is_empty())
            .response();
        open.clicked().then(|| {
            Request::Choose(Choice::Restore {
                source: self.source.clone().into(),
                destination: self.destination.clone().into(),
            })
        })
    }

    pub fn chooser(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        if let Some(action) = self.appearance.ui(ui, busy) {
            return Some(Request::Preferences(action));
        }
        let busy = busy || self.appearance.dirty();
        match &self.subscription {
            Some(Ok(state)) => {
                let current = state.current.or_else(|| {
                    ty_plus_tiles::workspace::running()
                        .ok()
                        .map(|plugin| plugin.default_channel())
                });
                ui.heading(tr(ui, "Update channel")).w_fill();
                ui.text(format!(
                    "Using {}",
                    current.map(Channel::key).unwrap_or("the installed channel")
                ))
                .w_fill();
                ui.text(tr(
                    ui,
                    "Stable only, Beta and stable, or Insider and all earlier channels. Save a channel before checking.",
                ))
                .text_sm()
                .muted()
                .w_fill();
                ui.text(tr(
                    ui,
                    "Saving changes the preference, not the installed version.",
                ))
                .text_sm()
                .muted()
                .w_fill();
                ui.row().gap(2).w_fill().children(|ui| {
                    for channel in [Channel::Stable, Channel::Beta, Channel::Insider] {
                        let button = super::navigation::tab(
                            ui,
                            channel.key(),
                            Some(channel) == self.next_channel.or(current),
                            busy,
                        );
                        if button.clicked() {
                            self.offer = None;
                            self.next_channel = Some(channel);
                        }
                    }
                });
                if let Some(channel) = self.next_channel.filter(|&ch| Some(ch) != current) {
                    if ui
                        .button(tr(ui, "Save update channel"))
                        .small()
                        .w_fill()
                        .disabled(busy)
                        .clicked()
                    {
                        return Some(Request::Subscribe(state.clone(), channel));
                    }
                } else if let Some(channel) = current.filter(|_| cfg!(feature = "installed")) {
                    if let Some(review) = self.offer.as_deref() {
                        let (cancel, confirm, cancelled) = match review {
                            updates::Review::Download(download) => {
                                let candidate = download.candidate();
                                ui.text(format!(
                                    "Version {} · {} · {:?}",
                                    candidate.version(),
                                    download.channel(),
                                    candidate.target()
                                ))
                                .w_fill();
                                ui.text(candidate.url()).w_fill();
                                ui.text("SHA-256").w_fill();
                                for part in candidate.sha256().as_bytes().chunks(16) {
                                    ui.text(String::from_utf8_lossy(part).as_ref()).w_fill();
                                }
                                ui.text("Download and reserve this version? The updater must verify the publisher after AE and all writers stop.").w_fill();
                                (
                                    "Cancel update",
                                    "Download and reserve",
                                    "Cancelled. No archive downloaded.",
                                )
                            }
                            updates::Review::Quarantine(_) => {
                                ui.text("Keep the files for diagnosis and clear the damaged or expired reservation? You will need to review the update again.").w_fill();
                                (
                                    "Keep reservation",
                                    "Set aside reservation",
                                    "Reservation unchanged.",
                                )
                            }
                        };
                        if ui.button(cancel).w_fill().disabled(busy).clicked() {
                            self.offer = None;
                            self.status = cancelled.into();
                        } else if ui.button(confirm).w_fill().disabled(busy).clicked() {
                            return Some(Request::Update(updates::Action::Confirm(
                                self.offer.take()?,
                            )));
                        }
                    } else if ui.button("Check now").w_fill().disabled(busy).clicked() {
                        return Some(Request::Update(updates::Action::Check(channel)));
                    }
                }
            }
            Some(Err(error)) => {
                ui.text(format!("Update preference unavailable. {error}"))
                    .w_fill();
            }
            None => (),
        }
        if self.root.is_some()
            && ui
                .button(tr(ui, "Reload workspace"))
                .small()
                .disabled(busy)
                .clicked()
        {
            return Some(Request::Switch(self.number));
        }
        self.workspace_picker(ui, busy)
    }

    pub(super) fn workspace_picker(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        ui.heading(tr(ui, "Workspace")).w_fill();
        if let Some(path) = &self.root {
            ui.text(path.display().to_string())
                .text_sm()
                .muted()
                .w_fill();
        }
        if cfg!(feature = "installed") {
            ui.text("Using the active installation's workspace.")
                .w_fill();
            return None;
        }
        if !matches!((self.location)(), Ok(Location::Preferences(_))) {
            ui.text(tr(ui, "Test session · fixed folder"))
                .text_sm()
                .muted()
                .w_fill();
            return None;
        }
        if self.root.is_none()
            && ui
                .button(tr(ui, "Start empty"))
                .primary()
                .small()
                .w_fill()
                .disabled(busy)
                .clicked()
        {
            return Some(Request::Choose(Choice::StartEmpty));
        }
        self.location_controls(ui, busy)
    }

    pub(crate) fn location_controls(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        ui.text(tr(ui, "Open a native copy or copy a closed CEP workspace."))
            .text_sm()
            .muted()
            .w_fill();
        let source_hint = tr(ui, "Original or native folder");
        ui.text_input(&mut self.source)
            .placeholder(source_hint)
            .w_fill()
            .response();
        if ui
            .button(tr(ui, "Open native copy"))
            .small()
            .w_fill()
            .disabled(busy || self.source.is_empty())
            .clicked()
        {
            return Some(Request::Choose(Choice::Open(PathBuf::from(&self.source))));
        }
        ui.text(tr(
            ui,
            "Choose an empty folder for the new copy. The original stays in place.",
        ))
        .text_sm()
        .muted()
        .w_fill();
        let destination_hint = tr(ui, "Empty destination folder");
        ui.text_input(&mut self.destination)
            .placeholder(destination_hint)
            .w_fill()
            .response();
        let disabled = busy || self.destination.is_empty();
        if let Some(transfer) = self.backup_controls(ui, disabled) {
            return Some(transfer);
        }
        if ui
            .button(tr(ui, "Copy from original"))
            .small()
            .w_fill()
            .disabled(disabled || self.source.is_empty())
            .clicked()
        {
            return Some(Request::Choose(Choice::Import {
                source: Path::new(&self.source).to_owned(),
                destination: self.destination.clone().into(),
            }));
        }
        if ui
            .button(tr(ui, "Create empty workspace"))
            .small()
            .w_fill()
            .disabled(disabled)
            .clicked()
        {
            return Some(Request::Choose(Choice::New(
                self.destination.clone().into(),
            )));
        }
        ui.heading("Library pack").w_fill();
        ui.text("Transfer registrations, placements and managed presets to an empty folder. Includes scripts and images. Excludes preferences, plugin binaries and footage. Relink media after import.").w_fill();
        if ui
            .button("Export current library")
            .w_fill()
            .disabled(disabled || self.root.is_none())
            .clicked()
        {
            return Some(Request::Export(self.destination.clone().into()));
        }
        ui.text(
            "Import a trusted pack folder into a new workspace and open it. No preset will run.",
        )
        .w_fill();
        if ui
            .button("Import and open library")
            .w_fill()
            .disabled(disabled || self.source.is_empty())
            .clicked()
        {
            return Some(Request::Choose(Choice::ImportPack {
                source: self.source.clone().into(),
                destination: self.destination.clone().into(),
            }));
        }
        None
    }

    pub fn toolbar(&mut self, ui: &mut Ui<'_>, busy: bool, anchor: &str) -> Option<Request> {
        if self.editing_layout() || self.background_editing() {
            return None;
        }
        let Some(Ok(state)) = &self.toolbar else {
            if anchor == "bottom" && matches!(&self.toolbar, Some(Err(_))) {
                ui.text(tr(
                    ui,
                    "Cannot read toolbar settings. Repair the panel file, then reload.",
                ))
                .text_sm()
                .w_fill();
            }
            return None;
        };
        let c = state.controls;
        let location = if c.position.ends_with("-bottom") || c.position.starts_with("bottom-") {
            "bottom"
        } else if matches!(c.position, "left-center" | "right-center") {
            "middle"
        } else {
            "top"
        };
        if location != anchor {
            return None;
        }
        let right = c.position.starts_with("right-") || c.position.ends_with("-right");
        let centered = matches!(c.position, "top-center" | "bottom-center");
        let narrow = ui.available_width() < 220.;
        let mut next = c;
        let mut widget = false;
        let strip = if c.vertical || narrow {
            ui.column()
        } else {
            ui.row()
        };
        let strip = if right {
            strip.self_end()
        } else if centered {
            strip.self_center()
        } else {
            strip.self_start()
        };
        strip.gap(3).disabled(busy).children(|ui| {
            let toggle = if c.collapsed {
                "Show tools"
            } else {
                "Collapse"
            };
            if ui.button(tr(ui, toggle)).small().clicked() {
                next.collapsed = !c.collapsed;
            }
            if !c.collapsed {
                widget = ui.button(tr(ui, "Widgets")).small().clicked();
                if ui.button(tr(ui, "Toolbar")).small().clicked() && !busy {
                    self.toolbar_settings = !self.toolbar_settings;
                }
            }
        });
        if self.toolbar_settings && !c.collapsed {
            ui.text(tr(ui, "Toolbar position")).text_sm().w_fill();
            for positions in POSITIONS.chunks(if narrow { 1 } else { 2 }) {
                ui.row().gap(3).w_fill().disabled(busy).children(|ui| {
                    for &position in positions {
                        if super::navigation::tab(ui, position, position == c.position, busy)
                            .clicked()
                        {
                            next.position = position;
                        }
                    }
                });
            }
            let orientation = if c.vertical {
                "Use horizontal toolbar"
            } else {
                "Use vertical toolbar"
            };
            if ui
                .button(tr(ui, orientation))
                .small()
                .disabled(busy)
                .clicked()
            {
                next.vertical = !c.vertical;
            }
        }
        if !busy && next != c {
            return Some(Request::Toolbar(state.clone(), next));
        }
        if widget && !busy {
            let tab = self.tab();
            if tab.board.is_some() {
                tab.cancel_draft();
                tab.unlocked = true;
                tab.widget_picker = Some(Default::default());
                self.toolbar_settings = false;
                self.status.clear();
                ui.waker().wake();
            }
        }
        None
    }

    pub fn tabs(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        let locked = busy || self.dirty_layout() || self.tab().dragging();
        let next = super::navigation::panels(ui, self.number, locked)
            .0
            .map(Request::Switch);
        if next.is_some() {
            self.tab().cancel_drag();
        }
        ui.key(("search", self.number), |ui| {
            let tab = self.tab();
            let focus = std::mem::take(&mut tab.focus_search);
            super::navigation::search_input(ui, &mut tab.query, focus);
        });
        if self.tab().board.is_some() {
            let tab = self.tab();
            let label = if tab.unlocked { "Done" } else { "Edit layout" };
            if ui.button(tr(ui, label)).small().disabled(locked).clicked() {
                tab.cancel_draft();
                tab.widget_picker = None;
                tab.unlocked = !tab.unlocked;
                if tab.unlocked {
                    self.status.clear();
                } else if tab.chosen().is_some() {
                    self.status = "Check the selected preset and layers before applying.".into();
                }
            }
        }
        if ui
            .button(tr(ui, "Background"))
            .small()
            .ghost()
            .disabled(locked || self.tab().unlocked)
            .clicked()
        {
            self.background_edit =
                Some(edit::Editor::open(self.number, self.background_doc.clone()));
        }
        next
    }

    pub fn background_editing(&self) -> bool {
        self.background_edit.is_some()
    }

    fn clear_background_preview(&mut self) {
        self.preview_images.clear();
        self.preview_tried.clear();
        self.preview_pending = None;
        self.preview_cache = None;
    }

    /// Composite the editor's draft so layer edits are visible before saving.
    /// The UI thread does no file I/O; the worker decodes images through the
    /// same managed-file checks as the committed surface.
    fn background_preview(&mut self, ui: &Ui<'_>) -> Option<Bitmap> {
        const WIDTH: u32 = 640;
        const HEIGHT: u32 = 360;
        let editor = self.background_edit.as_ref()?;
        let root = self.root.as_ref()?;
        let empty = background::Images::new();
        let saved = self
            .background_data
            .as_ref()
            .map(|data| data.images())
            .unwrap_or(&empty);
        let paths: BTreeSet<_> = editor
            .doc
            .enabled()
            .filter(|layer| layer.image_source != Some(Source::Url))
            .filter_map(|layer| layer.image_path.as_deref().map(str::trim))
            .filter(|path| !path.is_empty())
            .collect();
        self.preview_tried
            .retain(|path| paths.contains(path.as_str()));
        self.preview_images
            .retain(|path, _| paths.contains(path.as_str()));
        if let Some(rx) = &self.preview_pending {
            match rx.try_recv() {
                Ok((path, image)) => {
                    self.preview_pending = None;
                    if paths.contains(path.as_str()) {
                        self.preview_tried.insert(path.clone());
                        if let Some(image) = image {
                            self.preview_images
                                .insert(path, (image.width, image.height, image.rgba));
                            self.preview_cache = None;
                        }
                    }
                }
                Err(TryRecvError::Disconnected) => self.preview_pending = None,
                Err(TryRecvError::Empty) => {}
            }
        }
        if self.preview_pending.is_none() && saved.len() + self.preview_images.len() < 16 {
            if let Some(path) = paths
                .into_iter()
                .find(|path| !saved.contains_key(*path) && !self.preview_tried.contains(*path))
            {
                let path = path.to_owned();
                self.preview_tried.insert(path.clone());
                let root = root.clone();
                let wake = ui.waker();
                let (send, recv) = channel();
                if std::thread::Builder::new()
                    .spawn(move || {
                        let image = preview::surface(&root, Path::new(&path)).ok();
                        if send.send((path, image)).is_ok() {
                            wake.wake();
                        }
                    })
                    .is_ok()
                {
                    self.preview_pending = Some(recv);
                }
            }
        }
        let theme = ui.theme();
        let base = [
            (theme.background.r * 255.).round() as u8,
            (theme.background.g * 255.).round() as u8,
            (theme.background.b * 255.).round() as u8,
        ];
        let signature = format!("{:?}:{base:?}", editor.doc);
        if let Some((cached, bitmap)) = &self.preview_cache {
            if *cached == signature {
                return Some(bitmap.clone());
            }
        }
        let extra = &self.preview_images;
        let lookup = |path: &str| {
            saved
                .get(path)
                .cloned()
                .or_else(|| extra.get(path).cloned())
        };
        let (w, h, rgba) = ty_plus_tiles::workspace::background::surface(
            &editor.doc,
            WIDTH,
            HEIGHT,
            1.0,
            base,
            &lookup,
        )?;
        let bitmap = Bitmap::from_rgba(w, h, rgba)?;
        self.preview_cache = Some((signature, bitmap.clone()));
        Some(bitmap)
    }

    /// Draw the open background editor. `Some` carries the request to start;
    /// closing the editor clears the state and returns `None`.
    pub fn background_ui(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        let preview = self.background_preview(ui);
        if self.preview_pending.is_some() {
            ui.text(tr(ui, "Loading image…")).text_sm().muted().w_fill();
        } else if self
            .preview_tried
            .iter()
            .any(|path| !self.preview_images.contains_key(path))
        {
            ui.text(tr(
                ui,
                "Check the image path in workspace assets or downloads.",
            ))
            .text_sm()
            .w_fill();
        }
        match self.background_edit.as_mut()?.ui(ui, busy, preview) {
            Some(edit::Outcome::Save(save)) => Some(Request::Background(save)),
            Some(edit::Outcome::Close) => {
                self.background_edit = None;
                self.clear_background_preview();
                None
            }
            None => None,
        }
    }

    pub fn query(&self) -> &str {
        &self.tabs[usize::from(self.number - 1)].query
    }

    pub fn grid(&mut self, ui: &mut Ui<'_>, busy: bool) -> Frame {
        let query = self.query().trim().to_lowercase();
        let operations = self
            .items
            .as_ref()
            .ok()
            .into_iter()
            .flat_map(|items| items.recipes.iter().enumerate())
            .filter(|(_, recipe)| {
                query.is_empty() || recipe.title().to_lowercase().contains(&query)
            })
            .filter_map(super::grid::Registration::operation);
        let registrations = self
            .items
            .as_ref()
            .ok()
            .into_iter()
            .flat_map(|items| items.matching(&query))
            .map(|(index, tile)| {
                use ty_plus_tiles::library::{destination, Destination};
                let entry = tile.entry();
                let kind = destination(entry);
                super::grid::Registration {
                    id: &entry.id,
                    placement: tile.placement_id(),
                    title: &entry.title,
                    revision: &entry.revision,
                    kind: match kind {
                        Ok(Destination::Group) => "Group",
                        Ok(Destination::Script) => "Review",
                        _ => &entry.kind,
                    },
                    item: super::grid::Item::Library(index),
                    reason: kind.err(),
                }
            });
        let frame = self.tabs[usize::from(self.number - 1)].show(
            ui,
            self.number,
            busy,
            &self.tiles,
            registrations.chain(operations),
        );
        if let Some(placement) = self.reveal.take() {
            if let Some(hit) = frame.hits.iter().find(|hit| hit.placement == placement) {
                ui.scroll_into_view(&hit.response);
            }
        }
        frame
    }

    pub fn chosen(&self) -> Option<&FfxTile> {
        self.tabs[usize::from(self.number - 1)].chosen()
    }

    pub fn empty(&self) -> bool {
        self.tabs[usize::from(self.number - 1)]
            .board
            .as_ref()
            .is_none_or(|board| board.cells().next().is_none())
    }

    pub fn picking_widget(&self) -> bool {
        self.editing_layout()
            && self.tabs[usize::from(self.number - 1)]
                .widget_picker
                .is_some()
    }

    pub(super) fn editing_layout(&self) -> bool {
        self.tabs[usize::from(self.number - 1)].unlocked
    }

    pub(super) fn dirty_layout(&self) -> bool {
        self.background_edit
            .as_ref()
            .is_some_and(edit::Editor::dirty)
            || (self.editing_layout() && self.tabs[usize::from(self.number - 1)].dirty())
    }

    pub fn cancel_drag(&mut self) {
        self.tab().cancel_drag();
    }

    pub fn layout(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        ui.key(("layout", self.number), |ui| {
            super::position::edit(ui, self.tab(), busy, |_, _| {}).map(Request::Edit)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{channel, preference_failure, Failure, Shelf};

    #[test]
    fn a_partial_or_unknown_save_does_not_report_an_ae_edit_or_no_change() {
        for (failure, expected) in [
            (Failure::DamagedCopyOnly, "Damaged file copied."),
            (
                Failure::BackupIncomplete,
                "Settings changed. Backup incomplete.",
            ),
            (
                Failure::Unknown(std::io::Error::other("readback")),
                "Cannot verify saved settings.",
            ),
        ] {
            let (send, receive) = channel();
            let mut shelf = Shelf {
                pending: Some(receive),
                ..Shelf::default()
            };
            assert!(send.send(Err(preference_failure(failure))).is_ok());
            assert!(shelf.poll().is_none());
            assert!(shelf.status.starts_with(expected));
            assert!(!shelf.status.contains("No changes"));
        }
    }

    #[test]
    fn losing_the_reader_releases_the_dock_and_preserves_the_current_tab() {
        let mut shelf = Shelf {
            number: 3,
            ..Shelf::default()
        };
        shelf.tabs[2].query = "字幕".into();
        let disconnect = shelf.hold_pending();
        assert!(shelf.poll().is_none());
        assert!(shelf.busy());
        disconnect();
        assert!(shelf.poll().is_none());
        assert!(!shelf.busy());
        assert!(shelf.status.contains("Workspace reader stopped."));
        assert_eq!(shelf.number, 3);
        assert_eq!(shelf.query(), "字幕");
    }
}
