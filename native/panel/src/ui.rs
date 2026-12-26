use crate::{
    generated::scripts,
    logic::{self, Activation, Tile},
};
use aepic_core::{plugin::PluginState, script::ScriptContext};
use aepic_sys::AEGP_GlobalRefcon;
use cpui::{App, Ui};
use std::{
    path::PathBuf,
    sync::mpsc::{channel, Receiver, TryRecvError},
};

enum Outcome {
    Loaded(Vec<Tile>),
    Apply(String),
}
type Reply = Result<Outcome, String>;

pub struct PanelApp {
    refcon: AEGP_GlobalRefcon,
    tiles: Vec<Tile>,
    status: String,
    pending: Option<Receiver<Reply>>,
    initial: bool,
    query: String,
}

impl PanelApp {
    pub fn new(refcon: AEGP_GlobalRefcon) -> Self {
        Self {
            refcon,
            tiles: vec![],
            status: String::new(),
            pending: None,
            initial: true,
            query: String::new(),
        }
    }
    fn start(&mut self, ui: &mut Ui<'_>, tile: Option<Tile>) {
        let Some(root) = std::env::var_os("TY_PLUS_NATIVE_ROOT")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
        else {
            self.status = "Set TY_PLUS_NATIVE_ROOT to an absolute test folder.".into();
            return;
        };
        let wake = ui.waker();
        let (send, recv) = channel();
        self.status = "Reading workspace…".into();
        let started = std::thread::Builder::new().spawn(move || {
            let reply = match tile {
                Some(tile) => logic::resolve(&root, &tile).map(Outcome::Apply),
                None => logic::load(&root).map(Outcome::Loaded),
            };
            if send.send(reply).is_ok() {
                wake.wake()
            }
        });
        if started.is_ok() {
            self.pending = Some(recv)
        } else {
            self.status = "Cannot start reader. Retry.".into()
        }
    }
    fn poll(&mut self) {
        let Some(rx) = &self.pending else { return };
        let reply = match rx.try_recv() {
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => Err("Reader stopped. Retry.".into()),
            Ok(result) => result,
        };
        self.pending = None;
        self.status = match reply {
            Err(reason) => reason,
            Ok(Outcome::Loaded(tiles)) => {
                self.tiles = tiles;
                if self.tiles.is_empty() {
                    "No presets in this workspace."
                } else {
                    "Double-click a preset."
                }
                .into()
            }
            Ok(Outcome::Apply(path)) => {
                // SAFETY: the host owns this refcon for the panel lifetime, on the AE thread.
                let state = unsafe { PluginState::from_global_refcon(self.refcon) };
                scripts::apply_animation(&ScriptContext::new(state.ae()), path)
                    .unwrap_or_else(|_| "Check the result in AE before retrying.".into())
            }
        };
    }
}
impl App for PanelApp {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        self.poll();
        let reload = ui.button("Reload workspace").response().clicked();
        if self.initial || (reload && self.pending.is_none()) {
            self.initial = false;
            self.tiles.clear();
            self.start(ui, None);
        }
        ui.text(&self.status);
        ui.text_input(&mut self.query)
            .placeholder("Search presets")
            .response();
        let query = self.query.to_lowercase();
        let mut action = Activation::default();
        ui.scroll().fill().children(|ui| {
            for (i, tile) in self.tiles.iter().enumerate() {
                if tile.title.to_lowercase().contains(&query) {
                    let response = ui.button(&tile.title).response();
                    action.input(i, response.double_clicked());
                }
            }
        });
        if self.pending.is_none() {
            if let Some(i) = action.take() {
                self.start(ui, Some(self.tiles[i].clone()));
            }
        }
    }
}
