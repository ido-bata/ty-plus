//! A tab has its own query, selection and layout history. All disk access runs off AE.
use super::{
    navigation::labels::tr,
    preferences::{Action, Editor},
};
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
    load_ffx,
    preferences::Snapshot,
    reason,
    settings::Settings,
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
    Preferences(Action),
    Subscribe(Subscription, Channel),
    Switch(u8),
    Choose(Choice),
    Edit(Change),
}

enum Load {
    Workspace(Box<Page>, Snapshot, bool),
    Recover(Snapshot),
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
    let root = ty_plus_tiles::test_copy(&root)?;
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
    pub appearance: Editor,
    subscription: Option<Result<Subscription, String>>,
    next_channel: Option<Channel>,
    pub items: Result<ty_plus_tiles::library::PanelItems, Failed>,
    pub root: Option<PathBuf>,
    pub tiles: Vec<FfxTile>,
    pub number: u8,
    pub status: String,
    pub widgets: Vec<(String, String)>,
    tabs: [Tab; 5],
    source: String,
    destination: String,
    pending: Option<Receiver<Result<Load, Failed>>>,
}

impl Default for Shelf {
    fn default() -> Self {
        Self {
            appearance: Editor::default(),
            subscription: None,
            next_channel: None,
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
        let number = match &request {
            Request::Switch(n @ 1..=5) => *n,
            Request::Switch(_) => return,
            Request::Choose(_) => 1,
            Request::Edit(_) if !self.tab().unlocked => return,
            Request::Edit(_) | Request::Subscribe(_, _) | Request::Preferences(_) => self.number,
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
            let resume = matches!(
                request,
                Request::Choose(Choice::Resume) | Request::Preferences(_)
            );
            let root = match request {
                Request::Preferences(action) => {
                    let path = location()?.settings_root()?;
                    if root.as_ref().is_some_and(|current| *current != path) {
                        return Err(Failed::Expired);
                    }
                    if let Action::Save(edit) = action {
                        let restored = edit.is_restore();
                        edit.apply(&path, || {
                            active()
                                && location()
                                    .and_then(|l| l.settings_root())
                                    .is_ok_and(|p| p == path)
                        })
                        .map_err(|e| Failed::Unchanged(e.to_string()))?;
                        notice = if restored {
                            "Settings restored."
                        } else {
                            "Settings saved."
                        }
                        .into();
                    }
                    path
                }
                Request::Choose(Choice::Resume) => location()?.settings_root()?,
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
            let preferences =
                Snapshot::read(&root).map_err(|e| Failed::Unchanged(e.to_string()))?;
            if preferences.current().is_none() {
                return Ok(Load::Recover(preferences));
            }
            if resume && location()?.open(Choice::Resume, active)? != root {
                return Err(Failed::Expired);
            }
            read(root, number, previous, notice)
                .map(|page| Load::Workspace(Box::new(page), preferences, resume))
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
            Err(error) => {
                self.status = reason(error);
                return None;
            }
            Ok(Load::Recover(snapshot)) => {
                *self = Self::default();
                self.appearance.bind(snapshot);
                self.status = "Check settings/app.json. No changes were made.".into();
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
        if let Some(action) = self.appearance.ui(ui, busy).0 {
            return Some(Request::Preferences(action));
        }
        let busy = busy || self.appearance.dirty();
        match &self.subscription {
            Some(Ok(state)) => {
                ui.heading(tr(ui, "Update channel")).w_fill();
                ui.text(format!(
                    "Using {}",
                    state
                        .current
                        .map(Channel::key)
                        .unwrap_or("the installed channel")
                ))
                .w_fill();
                ui.text(tr(ui, "Stable only, Beta and stable, or Insider and all earlier channels. This only saves a preference.")).w_fill();
                ui.row().gap(4).w_fill().children(|ui| {
                    for channel in [Channel::Stable, Channel::Beta, Channel::Insider] {
                        let button = ui.button(channel.key()).disabled(busy).w_fill();
                        let button = if Some(channel) == self.next_channel.or(state.current) {
                            button.primary()
                        } else {
                            button
                        };
                        if button.clicked() {
                            self.next_channel = Some(channel);
                        }
                    }
                });
                if let Some(channel) = self.next_channel.filter(|&ch| Some(ch) != state.current) {
                    if ui
                        .button(tr(ui, "Save update channel"))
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
        ui.heading(tr(ui, "Workspace")).w_fill();
        if let Some(path) = &self.root {
            ui.text(path.display().to_string()).w_fill();
        }
        if !matches!(location(), Ok(Location::Preferences(_))) {
            ui.text(tr(ui, "Test session · fixed folder")).w_fill();
            return None;
        }
        ui.text(tr(ui, "Open a native copy or copy a closed CEP workspace."))
            .w_fill();
        let source_hint = tr(ui, "Original or native folder");
        ui.text_input(&mut self.source)
            .placeholder(source_hint)
            .w_fill()
            .response();
        if ui
            .button(tr(ui, "Open native copy"))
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
        .w_fill();
        let destination_hint = tr(ui, "Empty destination folder");
        ui.text_input(&mut self.destination)
            .placeholder(destination_hint)
            .w_fill()
            .response();
        let disabled = busy || self.destination.is_empty();
        if ui
            .button(tr(ui, "Copy from original"))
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
            .button(tr(ui, "Reload workspace"))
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
        ui.checkbox(&mut tab.unlocked, tr(ui, "Edit layout"));
        if !tab.unlocked {
            return None;
        }
        let mut edit = None;
        ui.row().gap(4).w_fill().children(|ui| {
            if ui
                .button(tr(ui, "Undo layout"))
                .disabled(busy)
                .w_fill()
                .clicked()
            {
                edit = Some(Change::Undo);
            }
            if ui
                .button(tr(ui, "Redo layout"))
                .disabled(busy)
                .w_fill()
                .clicked()
            {
                edit = Some(Change::Redo);
            }
        });
        ui.text(tr(
            ui,
            "One position snapshot per panel. Saving replaces the previous snapshot.",
        ))
        .w_fill();
        if ui
            .button(tr(ui, "Save position snapshot"))
            .w_fill()
            .disabled(busy)
            .clicked()
        {
            edit = Some(Change::SaveSnapshot);
        }
        if ui
            .button(tr(ui, "Restore positions"))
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
                .button(tr(ui, "Save position and size"))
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
