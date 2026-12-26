use crate::host;
use aepic_core::{plugin::PluginState, AeContext};
use aepic_sys::AEGP_GlobalRefcon;
use cpui::{App, Ui};
use std::{
    path::PathBuf,
    sync::mpsc::{channel, Receiver, TryRecvError},
};
use ty_plus_tiles::{load_ffx, reason, search, Activation, Failed, FfxTile, Panel};

enum Outcome {
    Loaded(Vec<FfxTile>, ty_plus_tiles::settings::Settings),
    Applied(String),
}
type Reply = Result<Outcome, Failed>;

#[derive(Clone, Copy, PartialEq)]
enum Tool {
    Easing,
    Motion,
    Layers,
    Presets,
}

impl Tool {
    fn choose(&mut self, ui: &mut Ui<'_>, tool: Self, title: &str) {
        let button = ui.button(title).w_fill();
        let button = if tool == *self {
            button.primary()
        } else {
            button
        };
        if button.response().clicked() {
            *self = tool;
        }
    }
}

pub struct PanelApp {
    ctx: AeContext,
    dock: crate::dock::Dock,
    editing: crate::editing::Session,
    easing: crate::easing::Editor,
    motion: crate::motion::Editor,
    tool: Tool,
    panel: Panel,
    tiles: Vec<FfxTile>,
    status: String,
    pending: Option<Receiver<Reply>>,
    initial: bool,
    query: String,
}

impl PanelApp {
    pub fn new(refcon: AEGP_GlobalRefcon) -> Self {
        // SAFETY: only called by aepic's create-panel hook with a live main-thread refcon.
        let ctx = unsafe { PluginState::from_global_refcon(refcon) }
            .context()
            .clone();
        #[cfg(feature = "e2e")]
        crate::probe::init(&ctx);
        Self {
            ctx,
            dock: crate::dock::Dock::new(),
            editing: crate::editing::Session::default(),
            easing: crate::easing::Editor::default(),
            motion: crate::motion::Editor::default(),
            tool: Tool::Presets,
            panel: Panel::default(),
            tiles: vec![],
            status: String::new(),
            pending: None,
            initial: true,
            query: String::new(),
        }
    }

    fn start(&mut self, ui: &mut Ui<'_>, activation: Option<Activation>) {
        let Some(root) = std::env::var_os("TY_PLUS_NATIVE_ROOT")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
        else {
            self.status = "Choose an isolated test workspace.".into();
            return;
        };
        let wake = ui.waker();
        let (send, recv) = channel();
        self.status = "Checking workspace…".into();
        let ctx = self.ctx.clone();
        let lease = self.dock.lease.clone();
        let started = std::thread::Builder::new().spawn(move || {
            let reply = ty_plus_tiles::test_copy(&root).and_then(|root| match activation {
                Some(action) => action
                    .run(&root, |ready| host::apply(&ctx, lease, ready))
                    .map(Outcome::Applied),
                None => load_ffx(&root, 1)
                    .map(|tiles| {
                        Outcome::Loaded(tiles, ty_plus_tiles::settings::Settings::read(&root))
                    })
                    .map_err(|e| Failed::Unchanged(e.to_string())),
            });
            if send.send(reply).is_ok() {
                wake.wake();
            }
        });
        if started.is_ok() {
            self.pending = Some(recv);
        } else {
            self.status = "Cannot start reader. Retry.".into();
        }
    }

    fn poll(&mut self) {
        let Some(rx) = &self.pending else { return };
        let reply = match rx.try_recv() {
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown("Reader stopped.".into())),
            Ok(result) => result,
        };
        self.pending = None;
        self.status = match reply {
            Err(error) => reason(error),
            Ok(Outcome::Loaded(tiles, settings)) => {
                self.editing.settings = Some(settings);
                self.tiles = tiles;
                if self.tiles.is_empty() {
                    "No animation presets here."
                } else {
                    "Double-click a preset."
                }
                .into()
            }
            Ok(Outcome::Applied(status)) => status,
        };
    }
}

impl App for PanelApp {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        let visible = self.ctx.call(|ae| Ok(host::visible(ae))).unwrap_or(false);
        if !visible || !self.dock.lease.active() {
            self.dock.close();
            self.panel.set_visible(false);
            self.pending = None;
            self.initial = true;
            self.editing = crate::editing::Session::default();
            self.easing = crate::easing::Editor::default();
            self.motion = crate::motion::Editor::default();
            if !visible || !self.dock.watch(self.ctx.clone(), ui.waker()) {
                return;
            }
        }
        self.panel.set_visible(true);
        self.poll();
        let previous = self.tool;
        ui.row().gap(4).w_fill().children(|ui| {
            self.tool.choose(ui, Tool::Easing, "Easing");
            self.tool.choose(ui, Tool::Motion, "Fade");
        });
        ui.row().gap(4).w_fill().children(|ui| {
            self.tool.choose(ui, Tool::Layers, "Layers");
            self.tool.choose(ui, Tool::Presets, "Presets");
        });
        let reload =
            self.tool == Tool::Presets && ui.button("Reload workspace").response().clicked();
        if self.initial || (reload && self.pending.is_none() && !self.editing.busy()) {
            self.initial = false;
            self.editing.settings = None;
            self.tiles.clear();
            self.start(ui, None);
        }
        if self.tool == Tool::Presets {
            ui.text(&self.status).w_fill();
            ui.text_input(&mut self.query)
                .placeholder("Search presets")
                .response();
        }
        let mut action = Ok(None);
        #[cfg(feature = "e2e")]
        let mut regions = Vec::new();
        ui.scroll().fill().children(|ui| {
            {
                let mut controls = self.editing.controls(
                    &self.ctx,
                    &mut self.panel,
                    &self.dock.lease,
                    ui.waker(),
                    previous != self.tool,
                );
                controls.show(ui);
                match self.tool {
                    Tool::Easing => return self.easing.ui(ui, &mut controls),
                    Tool::Motion => return self.motion.ui(ui, &mut controls),
                    Tool::Layers => return controls.layers(ui),
                    Tool::Presets => {}
                }
            }
            ui.text("Animation presets");
            for tile in search(&self.tiles, &self.query) {
                let response = ui.button(&tile.title).w_fill().response();
                #[cfg(feature = "e2e")]
                regions.push(crate::probe::region(tile, response.rect()));
                if let Some(reason) = &tile.unavailable {
                    ui.text(reason);
                }
                if self.pending.is_none() && !self.editing.busy() && matches!(action, Ok(None)) {
                    action =
                        Activation::input(&mut self.panel, tile, response.double_clicked(), || {
                            self.ctx
                                .call(|ae| Ok(host::selection(ae)))
                                .map_err(|_| Failed::NoTarget)?
                        });
                }
            }
        });
        match action {
            Ok(Some(input)) => self.start(ui, Some(input)),
            Err(error) => self.status = reason(error),
            Ok(None) => {}
        }
        #[cfg(feature = "e2e")]
        {
            crate::probe::editing("busy", serde_json::json!(self.editing.busy()));
            crate::probe::editing("status", serde_json::json!(self.editing.status));
            crate::probe::publish(regions, &self.status, self.pending.is_some());
        }
    }
}
