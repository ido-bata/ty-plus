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
    workspace::{Board, Change, Choice, Location, Rect},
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
    Switch(u8),
    Choose(Choice),
    Edit(Change),
}

struct Page {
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
    let settings = Settings::read(&root);
    Ok(Page {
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
    pub root: Option<PathBuf>,
    pub tiles: Vec<FfxTile>,
    pub number: u8,
    pub status: String,
    pub widgets: Vec<(String, String)>,
    tabs: [Tab; 5],
    source: String,
    destination: String,
    pending: Option<Receiver<Result<Page, Failed>>>,
}

impl Default for Shelf {
    fn default() -> Self {
        Self {
            root: None,
            tiles: vec![],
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
            Request::Edit(_) => self.number,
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
                    if let Request::Edit(change) = other {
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
            Ok(page) => page,
        };
        if self.root.as_ref() != Some(&page.root) {
            self.tabs = Default::default();
            self.source.clear();
            self.destination.clear();
        }
        self.number = page.number;
        self.root = Some(page.root);
        self.tiles = page.tiles;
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
        ui.heading("Workspace").w_fill();
        if let Some(path) = &self.root {
            ui.text(path.display().to_string()).w_fill();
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
        let mut next = None;
        ui.row().gap(3).w_fill().children(|ui| {
            for panel in 1..=5 {
                let button = ui.button(panel.to_string()).disabled(busy).w_fill();
                let button = if panel == self.number {
                    button.primary()
                } else {
                    button
                };
                if button.clicked() {
                    next = Some(Request::Switch(panel));
                }
            }
        });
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
            if ui.button(title).w_fill().disabled(busy).clicked() {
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
