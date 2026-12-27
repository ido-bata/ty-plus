pub(crate) mod actions;
mod alignment;
mod curve_review;
mod easing;
mod fade;
mod motion;
pub(crate) mod navigation;
mod preferences;
mod shelf;

use crate::host;
use aepic_core::{plugin::PluginState, AeContext};
use aepic_sys::AEGP_GlobalRefcon;
use cpui::{App, Ui};
use navigation::{labels::tr, preset, Tool};
use shelf::{Request, Shelf};
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use ty_plus_tiles::{reason, search, workspace::Choice, Activation, Failed, FfxTile, Panel};

pub struct PanelApp {
    ctx: AeContext,
    dock: crate::dock::Dock,
    editing: crate::editing::Session,
    motion: motion::Editor,
    alignment: alignment::Editor,
    easing: easing::Editor,
    tool: Tool,
    rendered: Option<Tool>,
    panel: Panel,
    shelf: Shelf,
    library: crate::presets::Editor,
    catalog: crate::catalog::Editor,
    refresh: bool,
    chosen: Option<FfxTile>,
    pending: Option<Receiver<Result<String, Failed>>>,
    initial: bool,
}

impl PanelApp {
    pub fn new(refcon: AEGP_GlobalRefcon) -> Self {
        // SAFETY: aepic calls the create-panel hook with a live main-thread refcon.
        let ctx = unsafe { PluginState::from_global_refcon(refcon) }
            .context()
            .clone();
        #[cfg(feature = "e2e")]
        crate::probe::init(&ctx);
        Self {
            ctx,
            dock: crate::dock::Dock::new(),
            editing: Default::default(),
            easing: Default::default(),
            motion: Default::default(),
            alignment: Default::default(),
            tool: Tool::Presets,
            rendered: None,
            panel: Panel::default(),
            shelf: Shelf::default(),
            library: Default::default(),
            catalog: Default::default(),
            refresh: false,
            chosen: None,
            pending: None,
            initial: true,
        }
    }

    fn apply(&mut self, ui: &mut Ui<'_>, tile: &FfxTile) -> Result<(), Failed> {
        let root = self.shelf.root.clone().ok_or(Failed::Expired)?;
        let Some(action) = Activation::input(&mut self.panel, tile, true, || {
            self.ctx
                .call(|ae| Ok(host::selection(ae)))
                .map_err(|_| Failed::NoTarget)?
        })?
        else {
            return Ok(());
        };
        let wake = ui.waker();
        let (send, recv) = channel();
        let ctx = self.ctx.clone();
        let lease = self.dock.lease.clone();
        std::thread::Builder::new()
            .spawn(move || {
                let result = ty_plus_tiles::test_copy(&root)
                    .and_then(|path| action.run(&path, |ready| host::apply(&ctx, lease, ready)));
                if send.send(result).is_ok() {
                    wake.wake();
                }
            })
            .map_err(|_| Failed::Unchanged("Cannot start reader. Retry.".into()))?;
        self.pending = Some(recv);
        self.shelf.status = "Checking preset…".into();
        Ok(())
    }

    fn poll(&mut self) {
        self.refresh |= self.library.poll();
        if self.catalog.poll() {
            self.library.invalidate_listing();
            self.refresh = true;
        }
        let previous = self.shelf.root.clone();
        if let Some(settings) = self.shelf.poll() {
            if previous.is_some() && previous != self.shelf.root {
                self.library = Default::default();
                self.catalog = Default::default();
                self.refresh = false;
                self.editing = Default::default();
                self.motion = Default::default();
                self.easing = Default::default();
                self.alignment = Default::default();
            }
            self.editing.settings = Some(settings);
            self.chosen = None;
            if self.tool == Tool::Workspace && previous != self.shelf.root {
                self.tool = Tool::Presets;
            }
        } else if previous.is_some() && self.shelf.root.is_none() {
            self.editing = Default::default();
            self.library = Default::default();
            self.catalog = Default::default();
            self.motion = Default::default();
            self.easing = Default::default();
            self.alignment = Default::default();
            self.refresh = false;
            self.chosen = None;
            self.tool = Tool::Workspace;
        }
        let Some(rx) = &self.pending else { return };
        let reply = match rx.try_recv() {
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown("Reader stopped.".into())),
            Ok(result) => result,
        };
        self.pending = None;
        self.shelf.status = reply.unwrap_or_else(reason);
    }

    fn busy(&self) -> bool {
        self.pending.is_some() || self.shelf.busy() || self.editing.busy() || self.library.busy()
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
            self.rendered = None;
            self.chosen = None;
            self.shelf = Shelf::default();
            self.library = Default::default();
            self.catalog = Default::default();
            self.refresh = false;
            self.editing = Default::default();
            self.motion = Default::default();
            self.alignment = Default::default();
            self.easing = Default::default();
            if !visible || !self.dock.watch(self.ctx.clone(), ui.waker()) {
                return;
            }
        }
        self.panel.set_visible(true);
        let resuming = self.shelf.busy() || self.pending.is_some();
        self.poll();
        if self.refresh && !self.busy() {
            self.refresh = false;
            self.chosen = None;
            self.shelf.start(
                ui.waker(),
                self.dock.lease.clone(),
                Request::Switch(self.shelf.number),
            );
        }
        if self.initial {
            self.initial = false;
            self.shelf.start(
                ui.waker(),
                self.dock.lease.clone(),
                Request::Choose(Choice::Resume),
            );
        }
        self.shelf.appearance.apply(ui);
        let _tools = self.tool.navigation(ui);
        let switched = self.rendered.replace(self.tool) != Some(self.tool);
        if switched {
            self.chosen = None;
        }
        let mut request = None;
        let mut activate = None;
        #[cfg(feature = "e2e")]
        let mut regions = Vec::new();
        let busy = self.busy();
        ui.key(self.tool, |ui| {
            ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
                {
                    let mut controls = self.editing.controls(
                        &self.ctx,
                        &mut self.panel,
                        &self.dock.lease,
                        ui.waker(),
                        resuming || switched,
                    );
                    controls.show(ui);
                    if self.shelf.busy() || self.pending.is_some() {
                        ui.text(tr(ui, &self.shelf.status)).w_fill();
                        return;
                    }
                    if self.library.busy() && self.tool != Tool::Library {
                        ui.text(tr(ui, "Finishing a library operation…")).w_fill();
                        return;
                    }
                    match self.tool {
                        Tool::Online => {
                            if self.catalog.ui(ui,self.shelf.root.as_deref(),ty_plus_tiles::library::register_download) {
                                self.library.invalidate_listing();
                                self.refresh = true;
                                ui.waker().wake();
                            }
                            return;
                        }
                        Tool::Library => {
                            if controls.busy() {
                                ui.text(tr(ui, "Wait for the edit to finish.")).w_fill();
                                return;
                            }
                            self.library.bind(&self.ctx,&self.dock.lease);
                            if self.library.ui(ui,self.shelf.root.as_deref(),self.shelf.number) {
                                self.refresh = true;
                                ui.waker().wake();
                            }
                            return;
                        }
                        Tool::Motion => return self.motion.ui(ui, &mut controls),
                        Tool::Easing => return self.easing.ui(ui, &mut controls),
                        Tool::Layers => return controls.layers(ui),
                        Tool::Alignment => return self.alignment.ui(ui, &mut controls),
                        Tool::Presets => {
                            if let Ok(saved) = controls.load::<ty_plus_operations::motion::Motion>()
                            {
                                let label = format!(
                                    "Fade · {} f apart · {} f long",
                                    saved.interval, saved.duration
                                );
                                if ui.button(label).w_fill().disabled(busy).clicked() {
                                    self.motion.use_saved(saved);
                                    self.tool = Tool::Motion;
                                    ui.waker().wake();
                                    return;
                                }
                            }
                            if let Ok(saved) = controls.load::<ty_plus_operations::easing::Curve>()
                            {
                                if ui
                                    .button(tr(ui, "Review saved easing"))
                                    .w_fill()
                                    .disabled(busy)
                                    .clicked()
                                {
                                    self.easing.use_curve(saved, "Saved curve".into());
                                    self.tool = Tool::Easing;
                                    ui.waker().wake();
                                    return;
                                }
                            }
                        }
                        Tool::Workspace => {}
                    }
                }
                ui.text(tr(ui, &self.shelf.status)).w_fill();
                if self.tool == Tool::Workspace || self.shelf.root.is_none() {
                    if self.catalog.busy() {
                        ui.text(tr(ui, "A catalog request is in progress. Finish or cancel it before switching workspaces.")).w_fill();
                    }
                    request = self.shelf.chooser(ui, busy || self.catalog.busy());
                    return;
                }
                request = self.shelf.tabs(ui, busy);
                if request.is_some() {
                    return;
                }
                if self.shelf.query().is_empty() {
                    for (id, kind) in &self.shelf.widgets {
                        let (label, tool) = match kind.as_str() {
                            "align" => ("Align time", Tool::Alignment),
                            "info" => ("Project and layer info", Tool::Layers),
                            "easing" => ("Capture or paste easing", Tool::Easing),
                            "quick-actions" => ("Remember or recall layers", Tool::Layers),
                            "search" | "layout-lock" => continue,
                            _ => {
                                ui.text(format!("{kind} · unavailable here")).w_fill();
                                continue;
                            }
                        };
                        if ui.key(id, |ui| ui.button(tr(ui, label)).w_fill().disabled(busy).clicked()) {
                            self.tool = tool;
                            self.chosen = None;
                            ui.waker().wake();
                            return;
                        }
                    }
                }
                match &self.shelf.items {
                    Ok(items) => {
                        for (index, tile) in items.matching(self.shelf.query()) {
                            use ty_plus_tiles::library::{destination, Destination};
                            let entry = tile.entry();
                            let action = match destination(entry) {
                                Ok(Destination::Group) => "Expand group",
                                Ok(Destination::Script) => "Review script",
                                Err(message) => {
                                    ui.text(format!("{} · {} · {message}", entry.title, entry.kind)).w_fill();
                                    continue;
                                }
                                _ => continue,
                            };
                            let label = format!("{action} · {}", entry.title);
                            let response = ui.key((index, &entry.id, &entry.revision), |ui| preset(ui, &label, false, busy));
                            if response.clicked() && !busy {
                                self.library.bind(&self.ctx, &self.dock.lease);
                                match self.library.open_placement(ui, tile) {
                                    Ok(()) => self.tool = Tool::Library,
                                    Err(error) => self.shelf.status = reason(error),
                                }
                                ui.waker().wake();
                                return;
                            }
                        }
                        let needle=self.shelf.query().trim().to_lowercase();
                        for (index,recipe) in items.recipes.iter().enumerate().filter(|(_,p)|p.visible() && p.title().to_lowercase().contains(&needle)) {
                            let label=format!("Review · {}",recipe.title());
                            let response=ui.key((index,recipe.identity()),|ui|preset(ui,&label,false,busy));
                            if response.clicked() && !busy {
                                use ty_plus_tiles::library::Parameters;
                                match recipe.parameters() {
                                    Ok(Parameters::Fade(parameters))=>{
                                        self.motion.use_saved(parameters);
                                        self.motion.binding=Some(recipe.clone());
                                        self.tool=Tool::Motion;
                                    }
                                    Ok(Parameters::Easing(parameters))=>{
                                        self.easing.use_curve(parameters,recipe.title().to_owned());
                                        self.easing.binding=Some(recipe.clone());
                                        self.tool=Tool::Easing;
                                    }
                                    Err(error)=>self.shelf.status=reason(error),
                                }
                                ui.waker().wake();
                                return;
                            }
                        }
                    }
                    Err(error)=>{ui.text(reason(error.clone())).w_fill();}
                }
                ui.heading(tr(ui, "Animation presets")).w_fill();
                let mut found = false;
                let mut selected = None;
                for tile in search(&self.shelf.tiles, self.shelf.query()) {
                    found = true;
                    let identity = (tile.panel, &tile.placement_id, &tile.revision);
                    let response = ui.key(identity, |ui| {
                        preset(
                            ui,
                            &tile.title,
                            self.chosen.as_ref() == Some(tile),
                            busy || tile.unavailable.is_some(),
                        )
                    });
                    #[cfg(feature = "e2e")]
                    regions.push(crate::probe::region(tile, response.rect()));
                    if let Some(message) = &tile.unavailable {
                        ui.text(message).w_fill();
                    } else if !busy {
                        if response.clicked() {
                            self.chosen = Some(tile.clone());
                        }
                        if response.double_clicked() {
                            activate = Some(tile.clone());
                        }
                    }
                    if self.chosen.as_ref() == Some(tile) {
                        selected = Some(tile);
                    }
                }
                if !found {
                    ui.text(tr(ui, "No matching animation presets.")).w_fill();
                }
                if selected.is_none() {
                    self.chosen = None;
                }
                if let Some(tile) = selected.filter(|tile| self.chosen.as_ref() == Some(*tile)) {
                    ui.text(&tile.title).w_fill();
                    if navigation::apply_selected(ui, busy).clicked() {
                        activate = Some(tile.clone());
                    }
                }
                if let Some(edit) = self.shelf.layout(ui, busy) {
                    request = Some(edit);
                }
            })
        });
        if !self.busy() {
            if let Some(request) = request {
                self.chosen = None;
                self.shelf
                    .start(ui.waker(), self.dock.lease.clone(), request);
            } else if let Some(tile) = activate {
                if let Err(error) = self.apply(ui, &tile) {
                    self.shelf.status = reason(error);
                }
            }
        }
        // The editor can finish a pending operation during controls.show().
        if self.refresh && !self.busy() {
            ui.waker().wake();
        }
        #[cfg(feature = "e2e")]
        {
            crate::probe::editing("tool", serde_json::json!(format!("{:?}", self.tool)));
            crate::probe::editing(
                "navigation",
                serde_json::json!(_tools.map(|r| [r.x, r.y, r.w, r.h])),
            );
            crate::probe::editing("busy", serde_json::json!(self.editing.busy()));
            crate::probe::editing("status", serde_json::json!(self.editing.status));
            crate::probe::publish(
                regions,
                &self.shelf.status,
                self.pending.is_some()
                    || self.shelf.busy()
                    || self.library.busy()
                    || self.refresh
                    || self.catalog.busy(),
            );
        }
    }
}
