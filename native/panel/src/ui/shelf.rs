//! A tab has its own query, selection and layout history. All disk access runs off AE.
use super::grid::{Frame, Tab};
use crate::dock::Lease;
use cpui::Ui;
use std::{
    path::{Path, PathBuf},
    sync::{
        mpsc::{channel, Receiver, TryRecvError},
        Arc,
    },
};
use ty_plus_tiles::{
    load_ffx, reason,
    settings::Settings,
    updates,
    workspace::{Board, Change, Channel, Choice, Location, Subscription},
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
        .gap(6)
        .disabled(locked)
        .children(|ui| draw(ui, status_only));
}

pub enum Request {
    Subscribe(Subscription, Channel),
    Update(updates::Action<'static>),
    Switch(u8),
    Choose(Choice),
    Edit(Change),
}

enum Reply {
    Workspace(Box<Page>),
    Update(updates::Report<'static>),
}

struct Page {
    named: Result<Vec<ty_plus_tiles::library::Recipe>, Failed>,
    subscription: Result<Subscription, String>,
    items: Result<ty_plus_tiles::library::PanelItems, Failed>,
    root: PathBuf,
    number: u8,
    tiles: Vec<FfxTile>,
    settings: Settings,
    board: Option<Arc<Board>>,
    notice: String,
}

fn read(
    root: PathBuf,
    number: u8,
    previous: Option<Arc<Board>>,
    notice: String,
) -> Result<Page, Failed> {
    let root = ty_plus_tiles::selected_root(&root)?;
    let storage_error = |e: std::io::Error| Failed::Unchanged(e.to_string());
    let board = Tab::resume(previous, Board::read(&root, number).map_err(storage_error)?);
    let tiles = load_ffx(&root, number).map_err(storage_error)?;
    let items = ty_plus_tiles::library::panel_items(&root, number);
    let settings = Settings::read(&root);
    let subscription = Subscription::read(&root).map_err(|error| error.to_string());
    Ok(Page {
        named: ty_plus_tiles::library::named_recipes(&root),
        subscription,
        items,
        root,
        number,
        tiles,
        settings,
        board,
        notice,
    })
}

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

pub struct Shelf {
    pub operation_query: String,
    pub named: Result<Vec<ty_plus_tiles::library::Recipe>, Failed>,
    subscription: Option<Result<Subscription, String>>,
    next_channel: Option<Channel>,
    pub items: Result<ty_plus_tiles::library::PanelItems, Failed>,
    offer: Option<Box<updates::Review<'static>>>,
    pub root: Option<PathBuf>,
    pub tiles: Vec<FfxTile>,
    pub number: u8,
    pub status: String,
    pub(crate) tabs: [Tab; 5],
    source: String,
    destination: String,
    pending: Option<Receiver<Result<Reply, Failed>>>,
}

impl Default for Shelf {
    fn default() -> Self {
        Self {
            operation_query: String::new(),
            named: Ok(vec![]),
            subscription: None,
            next_channel: None,
            offer: None,
            root: None,
            tiles: vec![],
            items: Ok(Default::default()),
            number: 1,
            status: String::new(),
            tabs: Default::default(),
            source: String::new(),
            destination: String::new(),
            pending: None,
        }
    }
}

impl Shelf {
    fn tab(&mut self) -> &mut Tab {
        &mut self.tabs[usize::from(self.number - 1)]
    }

    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }

    pub fn start(&mut self, wake: cpui::Waker, lease: Lease, request: Request) {
        if self.busy() {
            return;
        }
        let root = self.root.clone();
        self.offer = None;
        self.status = match &request {
            Request::Update(updates::Action::Check(_)) => "Checking public releases…",
            Request::Update(updates::Action::Reserve(_)) => {
                "Checking the selected release and downloading…"
            }
            _ => "Checking workspace…",
        }
        .into();
        let number = match &request {
            Request::Switch(n @ 1..=5) => *n,
            Request::Switch(_) => return,
            Request::Choose(_) => 1,
            Request::Edit(_) if !self.tab().unlocked => return,
            Request::Edit(_) | Request::Subscribe(_, _) | Request::Update(_) => self.number,
        };
        let mut previous = if matches!(request, Request::Choose(_)) {
            None
        } else {
            self.tabs[usize::from(number - 1)].board.clone()
        };
        let (send, receive) = channel();
        let task = move || {
            let active = || lease.active();
            if !active() {
                return Err(Failed::Expired);
            }
            let mut notice = String::new();
            let root = match request {
                Request::Choose(choice) => {
                    let path = location()?.open(choice, active)?;
                    if cfg!(feature = "installed") {
                        notice = ty_plus_tiles::workspace::running()?
                            .update_notice()
                            .unwrap_or_default();
                    }
                    path
                }
                Request::Update(action) => {
                    return action
                        .run(root.as_deref().ok_or(Failed::Expired)?, active)
                        .map(Reply::Update);
                }
                other => {
                    let path =
                        root.ok_or_else(|| Failed::Unchanged("Choose a workspace first.".into()))?;
                    let path = ty_plus_tiles::selected_root(&path)?;
                    if let Request::Subscribe(settings, channel) = other {
                        settings
                            .save(&path, channel, active)
                            .map_err(|error| Failed::Unchanged(error.to_string()))?;
                        notice = format!(
                            "Saved the {} subscription. No update installed.",
                            channel.key()
                        );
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
                        notice = match board.edit(&path, change, active) {
                            Ok(true) => {
                                previous = Some(Arc::new(board));
                                success.into()
                            }
                            Ok(false) => "No change. Check placement, snapshot or history.".into(),
                            Err(error) => format!("Check the layout. {error}"),
                        };
                    }
                    path
                }
            };
            read(root, number, previous, notice)
                .map(Box::new)
                .map(Reply::Workspace)
        };
        if std::thread::Builder::new()
            .spawn(move || {
                if send.send(task()).is_ok() {
                    wake.wake();
                }
            })
            .is_ok()
        {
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
            Err(TryRecvError::Disconnected) => {
                Err(Failed::Unknown("Workspace reader stopped.".into()))
            }
            Ok(result) => result,
        };
        self.pending = None;
        let page = match result {
            Err(error) => {
                self.status = reason(error);
                return None;
            }
            Ok(Reply::Workspace(page)) => *page,
            Ok(Reply::Update(report)) => {
                self.offer = report.offer;
                self.status = report.message;
                return None;
            }
        };
        if self.root.as_ref() != Some(&page.root)
            || self.subscription.as_ref() != Some(&page.subscription)
        {
            self.next_channel = None;
        }
        self.subscription = Some(page.subscription);
        if self.root.as_ref() != Some(&page.root) {
            self.operation_query.clear();
            self.tabs = Default::default();
            self.source.clear();
            self.destination.clear();
        }
        self.number = page.number;
        self.named = page.named;
        self.root = Some(page.root);
        self.tiles = page.tiles;
        self.items = page.items;
        self.tabs[usize::from(self.number - 1)].install(page.board, &self.tiles);
        self.status = if !page.notice.is_empty() {
            page.notice
        } else if self.tiles.is_empty() {
            format!("Panel {}", self.number)
        } else {
            "Double-click a preset.".into()
        };
        Some(page.settings)
    }

    pub fn chooser(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        match &self.subscription {
            Some(Ok(state)) => {
                let current = state.current.or_else(|| {
                    ty_plus_tiles::workspace::running()
                        .ok()
                        .map(|plugin| plugin.default_channel())
                });
                ui.heading("Update channel").w_fill();
                ui.text(format!(
                    "Using {}",
                    current.map(Channel::key).unwrap_or("the installed channel")
                ))
                .w_fill();
                ui.text("Stable only, Beta and stable, or Insider and all earlier channels. Save a channel before checking.").w_fill();
                ui.row().gap(4).w_fill().children(|ui| {
                    for channel in [Channel::Stable, Channel::Beta, Channel::Insider] {
                        let button = ui.button(channel.key()).disabled(busy).w_fill();
                        let button = if Some(channel) == self.next_channel.or(current) {
                            button.primary()
                        } else {
                            button
                        };
                        if button.clicked() {
                            self.offer = None;
                            self.next_channel = Some(channel);
                        }
                    }
                });
                if let Some(channel) = self.next_channel.filter(|&ch| Some(ch) != current) {
                    if ui
                        .button("Save update channel")
                        .w_fill()
                        .disabled(busy)
                        .clicked()
                    {
                        return Some(Request::Subscribe(state.clone(), channel));
                    }
                } else if let Some(channel) = current.filter(|_| cfg!(feature = "installed")) {
                    if let Some(review) = &self.offer {
                        let candidate = review.candidate();
                        ui.text(format!(
                            "Version {} · {} · {:?}",
                            candidate.version(),
                            review.channel(),
                            candidate.target()
                        ))
                        .w_fill();
                        ui.text(candidate.url()).w_fill();
                        ui.text("SHA-256").w_fill();
                        for part in candidate.sha256().as_bytes().chunks(16) {
                            ui.text(String::from_utf8_lossy(part).as_ref()).w_fill();
                        }
                        ui.text("Download and reserve this version? The updater must verify the publisher after AE and all writers stop.").w_fill();
                        if ui.button("Cancel update").w_fill().disabled(busy).clicked() {
                            self.offer = None;
                            self.status = "Cancelled. No archive downloaded.".into();
                        } else if ui
                            .button("Download and reserve")
                            .w_fill()
                            .disabled(busy)
                            .clicked()
                        {
                            return Some(Request::Update(updates::Action::Reserve(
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
        ui.heading("Workspace").w_fill();
        if let Some(path) = &self.root {
            ui.text(path.display().to_string()).w_fill();
        }
        if cfg!(feature = "installed") {
            ui.text("Using the active installation's workspace.")
                .w_fill();
            return None;
        }
        if !matches!(location(), Ok(Location::Preferences(_))) {
            ui.text("Test session · fixed folder").w_fill();
            return None;
        }
        ui.text("Open a native copy or copy a closed CEP workspace.")
            .w_fill();
        ui.text_input(&mut self.source)
            .placeholder("Original or native folder")
            .w_fill()
            .response();
        if ui
            .button("Open native copy")
            .w_fill()
            .disabled(busy || self.source.is_empty())
            .clicked()
        {
            return Some(Request::Choose(Choice::Open(PathBuf::from(&self.source))));
        }
        ui.text("Choose an empty folder for the new copy. The original stays in place.")
            .w_fill();
        ui.text_input(&mut self.destination)
            .placeholder("Empty destination folder")
            .w_fill()
            .response();
        let disabled = busy || self.destination.is_empty();
        if ui
            .button("Copy from original")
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
            .button("Create empty workspace")
            .w_fill()
            .disabled(disabled)
            .clicked()
        {
            return Some(Request::Choose(Choice::New(
                self.destination.clone().into(),
            )));
        }
        None
    }

    pub fn tabs(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        let mut next = super::navigation::panels(ui, self.number, busy)
            .0
            .map(Request::Switch);
        ui.key(("search", self.number), |ui| {
            let tab = self.tab();
            let focus = std::mem::take(&mut tab.focus_search);
            super::navigation::search_input(ui, &mut tab.query, focus);
        });
        if ui
            .button("Reload workspace")
            .small()
            .disabled(busy)
            .w_fill()
            .clicked()
        {
            next = Some(Request::Switch(self.number));
        }
        if self.tab().board.is_some() {
            let label = if self.tab().unlocked {
                "Editing layout"
            } else {
                "Edit layout"
            };
            ui.checkbox(&mut self.tab().unlocked, label).disabled(busy);
        }
        next
    }

    pub fn query(&self) -> &str {
        &self.tabs[usize::from(self.number - 1)].query
    }

    pub fn grid(&mut self, ui: &mut Ui<'_>, busy: bool) -> Frame {
        let registrations = self
            .items
            .as_ref()
            .ok()
            .into_iter()
            .flat_map(|items| items.matching(""))
            .map(|(index, tile)| {
                use ty_plus_tiles::library::{destination, Destination};
                let entry = tile.entry();
                let kind = destination(entry);
                super::grid::Registration {
                    id: &entry.id,
                    title: &entry.title,
                    revision: &entry.revision,
                    kind: match kind {
                        Ok(Destination::Group) => "Group",
                        Ok(Destination::Script) => "Review",
                        _ => &entry.kind,
                    },
                    index,
                    reason: kind.err(),
                }
            });
        self.tabs[usize::from(self.number - 1)].show(
            ui,
            self.number,
            busy,
            &self.tiles,
            registrations,
        )
    }

    pub fn chosen(&self) -> Option<&FfxTile> {
        self.tabs[usize::from(self.number - 1)].chosen()
    }

    pub fn layout(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        ui.key(("layout", self.number), |ui| {
            super::position::edit(ui, self.tab(), busy, |_, _| {}).map(Request::Edit)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::Shelf;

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
