//! A tab has its own query, selection and layout history. All disk access runs off AE.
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
    workspace::{Board, Change, Channel, Choice, Location, Rect, Subscription},
    Failed, FfxTile,
};

#[derive(Default)]
struct Tab {
    query: String,
    selected: Option<(String, Rect)>,
    unlocked: bool,
    board: Option<Arc<Board>>,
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
    let mut board = Board::read(&root, number)
        .map_err(storage_error)?
        .map(Arc::new);
    if let (Some(old), Some(new)) = (previous, board.as_ref()) {
        if old.same_source(new) {
            board = Some(old);
        }
    }
    let tiles = load_ffx(&root, number).map_err(storage_error)?;
    let items = ty_plus_tiles::library::panel_items(&root, number);
    let settings = Settings::read(&root);
    let subscription = Subscription::read(&root).map_err(|error| error.to_string());
    Ok(Page {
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
    subscription: Option<Result<Subscription, String>>,
    next_channel: Option<Channel>,
    pub items: Result<ty_plus_tiles::library::PanelItems, Failed>,
    offer: Option<Box<updates::Review<'static>>>,
    pub root: Option<PathBuf>,
    pub tiles: Vec<FfxTile>,
    pub number: u8,
    pub status: String,
    pub widgets: Vec<(String, String)>,
    tabs: [Tab; 5],
    source: String,
    destination: String,
    pending: Option<Receiver<Result<Reply, Failed>>>,
}

impl Default for Shelf {
    fn default() -> Self {
        Self {
            subscription: None,
            next_channel: None,
            offer: None,
            root: None,
            tiles: vec![],
            items: Ok(Default::default()),
            number: 1,
            status: String::new(),
            widgets: Vec::new(),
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
                Request::Choose(choice) => location()?.open(choice, active)?,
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
                        let snapshot = matches!(change, Change::SaveSnapshot);
                        notice = match board.edit(&path, change, active) {
                            Ok(true) => {
                                previous = Some(Arc::new(board));
                                if snapshot {
                                    "Panel snapshot saved."
                                } else {
                                    "Layout saved."
                                }
                                .into()
                            }
                            Ok(false) => "No change. Check for overlap or empty history.".into(),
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
            self.tabs = Default::default();
            self.source.clear();
            self.destination.clear();
        }
        self.number = page.number;
        self.root = Some(page.root);
        self.tiles = page.tiles;
        self.items = page.items;
        self.widgets = page
            .board
            .as_ref()
            .map(|board| {
                board
                    .widgets()
                    .into_iter()
                    .map(|(id, kind)| (id.to_owned(), kind.to_owned()))
                    .collect()
            })
            .unwrap_or_default();
        let tab = self.tab();
        if !matches!((&tab.board,&page.board),(Some(before),Some(after)) if Arc::ptr_eq(before,after))
        {
            tab.selected = None;
        }
        tab.board = page.board;
        self.status = if !page.notice.is_empty() {
            page.notice
        } else if self.tiles.is_empty() {
            "No animation presets here.".into()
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
        super::navigation::search_input(ui, &mut self.tab().query);
        if ui
            .button("Reload workspace")
            .disabled(busy)
            .w_fill()
            .clicked()
        {
            next = Some(Request::Switch(self.number));
        }
        next
    }

    pub fn query(&self) -> &str {
        &self.tabs[usize::from(self.number - 1)].query
    }

    pub fn layout(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Request> {
        let tab = self.tab();
        let board = tab.board.as_ref()?;
        ui.checkbox(&mut tab.unlocked, "Edit layout");
        if !tab.unlocked {
            return None;
        }
        let mut edit = None;
        ui.row().gap(4).w_fill().children(|ui| {
            if ui.button("Undo layout").disabled(busy).w_fill().clicked() {
                edit = Some(Change::Undo);
            }
            if ui.button("Redo layout").disabled(busy).w_fill().clicked() {
                edit = Some(Change::Redo);
            }
        });
        ui.text("One position snapshot per panel. Saving replaces the previous snapshot.")
            .w_fill();
        if ui
            .button("Save position snapshot")
            .w_fill()
            .disabled(busy)
            .clicked()
        {
            edit = Some(Change::SaveSnapshot);
        }
        if ui
            .button("Restore positions")
            .w_fill()
            .disabled(busy)
            .clicked()
        {
            edit = Some(Change::RestoreSnapshot);
        }
        for (id, rect) in board.cells() {
            let title = format!(
                "{id} · {},{} · {}×{}",
                rect.x, rect.y, rect.width, rect.height
            );
            let selected = tab
                .selected
                .as_ref()
                .is_some_and(|(current, _)| current == id);
            if super::navigation::preset(ui, &title, selected, busy).clicked() {
                tab.selected = Some((id.to_string(), rect));
            }
        }
        if let Some((id, rect)) = &mut tab.selected {
            ui.text(format!("Position and size · {id}")).w_fill();
            for (label, value, min) in [
                ("X", &mut rect.x, 0),
                ("Y", &mut rect.y, 0),
                ("Width", &mut rect.width, 1),
                ("Height", &mut rect.height, 1),
            ] {
                ui.row().gap(4).w_fill().children(|ui| {
                    ui.text(label);
                    ui.number_input(value, min..=u32::MAX).small().w_fill();
                });
            }
            if ui
                .button("Save position and size")
                .w_fill()
                .disabled(busy)
                .clicked()
            {
                edit = Some(Change::Place {
                    id: id.clone(),
                    rect: *rect,
                });
            }
        }
        edit.map(Request::Edit)
    }
}
