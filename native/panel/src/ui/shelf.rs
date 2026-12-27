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
    workspace::{Board, Change, Channel, Choice, Location, Subscription},
    Failed, FfxTile,
};

pub enum Request {
    Subscribe(Subscription, Channel),
    Switch(u8),
    Choose(Choice),
    Edit(Change),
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
    let root = ty_plus_tiles::test_copy(&root)?;
    let storage_error = |e: std::io::Error| Failed::Unchanged(e.to_string());
    let board = Tab::resume(
        previous,
        Some(Board::read_or_empty(&root, number).map_err(storage_error)?),
    );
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
    pub root: Option<PathBuf>,
    pub tiles: Vec<FfxTile>,
    pub number: u8,
    pub status: String,
    tabs: [Tab; 5],
    location: fn() -> Result<Location, Failed>,
    source: String,
    destination: String,
    pending: Option<Receiver<Result<Page, Failed>>>,
}

impl Default for Shelf {
    fn default() -> Self {
        Self {
            operation_query: String::new(),
            named: Ok(vec![]),
            subscription: None,
            next_channel: None,
            root: None,
            tiles: vec![],
            items: Ok(Default::default()),
            number: 1,
            status: String::new(),
            tabs: Default::default(),
            location,
            source: String::new(),
            destination: String::new(),
            pending: None,
        }
    }
}

impl Shelf {
    #[cfg(test)]
    pub(super) fn with_location(location: fn() -> Result<Location, Failed>) -> Self {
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
        if self.busy() {
            return;
        }
        let root = self.root.clone();
        let location = self.location;
        let number = match &request {
            Request::Switch(n) if *n != self.number && self.dirty_layout() => return,
            Request::Switch(n @ 1..=5) => *n,
            Request::Switch(_) => return,
            Request::Choose(_) if self.dirty_layout() => return,
            Request::Choose(_) => 1,
            Request::Edit(_) if !self.tab().unlocked => return,
            Request::Edit(change)
                if self.dirty_layout() && !matches!(change, Change::Place { .. }) =>
            {
                return
            }
            Request::Edit(_) | Request::Subscribe(_, _) => self.number,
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
                Request::Choose(choice) => location()?.open(choice, active)?,
                other => {
                    let path =
                        root.ok_or_else(|| Failed::Unchanged("Choose a workspace first.".into()))?;
                    let path = ty_plus_tiles::test_copy(&path)?;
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
        };
        self.status = "Checking workspace…".into();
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
            Err(Failed::NoTarget) if self.root.is_none() => {
                self.status.clear();
                return None;
            }
            Err(error) => {
                self.status = reason(error);
                return None;
            }
            Ok(page) => page,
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
        } else {
            String::new()
        };
        Some(page.settings)
    }

    fn subscription(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        match &self.subscription {
            Some(Ok(state)) => {
                ui.heading("Update channel").w_fill();
                ui.text(format!(
                    "Using {}",
                    state
                        .current
                        .map(Channel::key)
                        .unwrap_or("the installed channel")
                ))
                .w_fill();
                ui.text("Saving changes the preference, not the installed version.")
                    .text_sm()
                    .muted()
                    .w_fill();
                ui.row().gap(2).w_fill().children(|ui| {
                    for channel in [Channel::Stable, Channel::Beta, Channel::Insider] {
                        let button = super::navigation::tab(
                            ui,
                            channel.key(),
                            Some(channel) == self.next_channel.or(state.current),
                            busy,
                        );
                        if button.clicked() {
                            self.next_channel = Some(channel);
                        }
                    }
                });
                if let Some(channel) = self.next_channel.filter(|&ch| Some(ch) != state.current) {
                    if ui
                        .button("Save update channel")
                        .small()
                        .w_fill()
                        .disabled(busy)
                        .clicked()
                    {
                        return Some(Request::Subscribe(state.clone(), channel));
                    }
                }
            }
            Some(Err(error)) => {
                ui.text(format!("Update preference unavailable. {error}"))
                    .w_fill();
            }
            None => (),
        }
        None
    }

    pub fn chooser(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        ui.heading("Workspace").w_fill();
        if let Some(path) = &self.root {
            ui.text(path.display().to_string())
                .text_sm()
                .muted()
                .w_fill();
            if ui
                .button("Reload workspace")
                .small()
                .disabled(busy)
                .clicked()
            {
                return Some(Request::Switch(self.number));
            }
        }
        if !matches!((self.location)(), Ok(Location::Preferences(_))) {
            ui.text("Test session · fixed folder")
                .text_sm()
                .muted()
                .w_fill();
            return self.subscription(ui, busy);
        }
        if self.root.is_none()
            && ui
                .button("Start empty")
                .primary()
                .small()
                .w_fill()
                .disabled(busy)
                .clicked()
        {
            return Some(Request::Choose(Choice::StartEmpty));
        }
        ui.text("Open a native copy or copy a closed CEP workspace.")
            .text_sm()
            .muted()
            .w_fill();
        ui.text_input(&mut self.source)
            .placeholder("Original or native folder")
            .w_fill()
            .response();
        if ui
            .button("Open native copy")
            .small()
            .w_fill()
            .disabled(busy || self.source.is_empty())
            .clicked()
        {
            return Some(Request::Choose(Choice::Open(PathBuf::from(&self.source))));
        }
        ui.text("Choose an empty folder for the new copy. The original stays in place.")
            .text_sm()
            .muted()
            .w_fill();
        ui.text_input(&mut self.destination)
            .placeholder("Empty destination folder")
            .w_fill()
            .response();
        let disabled = busy || self.destination.is_empty();
        if ui
            .button("Copy from original")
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
            .button("Create empty workspace")
            .small()
            .w_fill()
            .disabled(disabled)
            .clicked()
        {
            return Some(Request::Choose(Choice::New(
                self.destination.clone().into(),
            )));
        }
        self.subscription(ui, busy)
    }

    pub(super) fn tabs(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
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
            if ui.button(label).small().ghost().disabled(locked).clicked() {
                tab.cancel_draft();
                tab.choosing_widget = false;
                tab.unlocked = !tab.unlocked;
            }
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

    pub(super) fn clear_search(&mut self, panel: u8) {
        if let Some(tab) = panel
            .checked_sub(1)
            .and_then(|index| self.tabs.get_mut(usize::from(index)))
        {
            tab.query.clear();
        }
    }

    pub(super) fn empty(&self) -> bool {
        self.tabs[usize::from(self.number - 1)]
            .board
            .as_ref()
            .is_none_or(|board| board.cells().next().is_none())
    }

    pub(super) fn editing_layout(&self) -> bool {
        self.tabs[usize::from(self.number - 1)].unlocked
    }

    pub(super) fn dirty_layout(&self) -> bool {
        self.editing_layout() && self.tabs[usize::from(self.number - 1)].dirty()
    }

    pub(super) fn cancel_drag(&mut self) {
        self.tab().cancel_drag();
    }

    pub fn layout(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        ui.key(("layout", self.number), |ui| {
            super::position::edit(ui, self.tab(), busy, |_, _| {}).map(Request::Edit)
        })
    }
}
