mod alignment;
mod background;
use alignment::arrange;
mod animation;
use animation::{easing, motion};
pub(crate) mod actions;
pub(crate) mod details;
mod grid;
pub(crate) mod navigation;
mod position;
mod preferences;
mod quick;
mod shelf;

#[cfg(not(test))]
use crate::dock::Dock;
#[cfg(test)]
use crate::fixture::{AeContext, Dock};
use crate::host;
#[cfg(not(test))]
use aepic_core::{plugin::PluginState, AeContext};
#[cfg(not(test))]
use aepic_sys::AEGP_GlobalRefcon;
use cpui::{App, Ui};
use navigation::{labels::tr, Tool};
use shelf::{Request, Shelf};
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use ty_plus_tiles::{reason, workspace::Choice, Activation, Failed, FfxTile, Panel};

pub struct PanelApp {
    ctx: AeContext,
    dock: Dock,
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
    pending: Option<Receiver<Result<String, Failed>>>,
    initial: bool,
    #[cfg(test)]
    pub(crate) viewport_top: f32,
}

impl PanelApp {
    #[cfg(not(test))]
    pub fn new(refcon: AEGP_GlobalRefcon) -> Self {
        // SAFETY: aepic calls the create-panel hook with a live main-thread refcon.
        let ctx = unsafe { PluginState::from_global_refcon(refcon) }
            .context()
            .clone();
        #[cfg(feature = "e2e")]
        crate::probe::init(&ctx);
        Self::with_context(ctx)
    }

    #[cfg(test)]
    pub fn offscreen(ctx: AeContext) -> Self {
        Self::with_context(ctx)
    }

    #[cfg(test)]
    pub fn pending(&self) -> bool {
        self.busy() || self.catalog.busy() || self.refresh || self.initial
    }

    #[cfg(test)]
    pub(crate) fn hold_workspace(&mut self) -> impl FnOnce() {
        self.shelf.hold_pending()
    }

    fn new_shelf() -> Shelf {
        #[cfg(test)]
        return Shelf::with_location(|| Ok(crate::fixture::location()));
        #[cfg(not(test))]
        Shelf::default()
    }

    fn with_context(ctx: AeContext) -> Self {
        Self {
            ctx,
            dock: Dock::new(),
            editing: Default::default(),
            easing: Default::default(),
            motion: Default::default(),
            alignment: Default::default(),
            tool: Tool::Presets,
            rendered: None,
            panel: Panel::default(),
            shelf: Self::new_shelf(),
            library: Default::default(),
            catalog: Default::default(),
            refresh: false,
            pending: None,
            initial: true,
            #[cfg(test)]
            viewport_top: 0.,
        }
    }

    fn review(&mut self, ui: &mut Ui<'_>, choice: quick::Choice) {
        use ty_plus_tiles::library::Parameters;
        self.tool = match choice.parameters {
            Parameters::Fade(fade) => {
                self.motion.use_saved(fade);
                self.motion.draft.open(Some(choice.origin));
                Tool::Motion
            }
            Parameters::Easing(curve) => {
                self.easing.reuse(curve, choice.origin);
                Tool::Easing
            }
        };
        ui.waker().wake();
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
                let result = ty_plus_tiles::selected_root(&root)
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
                self.panel.cancel();
                self.library = Default::default();
                self.catalog = Default::default();
                self.refresh = false;
                self.editing = Default::default();
                self.motion = Default::default();
                self.easing = Default::default();
                self.alignment = Default::default();
            }
            self.editing.settings = Some(settings);
            if self.tool == Tool::Workspace && previous != self.shelf.root {
                self.tool = Tool::Presets;
            }
        } else if previous.is_some() && self.shelf.root.is_none() {
            self.panel.cancel();
            self.editing = Default::default();
            self.library = Default::default();
            self.catalog = Default::default();
            self.motion = Default::default();
            self.easing = Default::default();
            self.alignment = Default::default();
            self.refresh = false;
            self.tool = Tool::Workspace;
        }
        let Some(rx) = &self.pending else { return };
        let reply = match rx.try_recv() {
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown("Reader stopped.".into())),
            Ok(result) => result,
        };
        self.pending = None;
        let result = reply.unwrap_or_else(reason);
        self.shelf.status = format!("Last preset · {result}");
    }

    fn busy(&self) -> bool {
        self.pending.is_some() || self.shelf.busy() || self.editing.busy() || self.library.busy()
    }
}

impl App for PanelApp {
    fn close_requested(&mut self, _window: cpui::Window) -> bool {
        self.dock.close();
        self.panel.set_visible(false);
        true
    }

    fn ui(&mut self, ui: &mut Ui<'_>) {
        let visible = self.ctx.call(|ae| Ok(host::visible(ae))).unwrap_or(false);
        if !visible || !self.dock.lease.active() {
            self.dock.close();
            self.panel.set_visible(false);
            self.pending = None;
            self.initial = true;
            self.rendered = None;
            self.shelf = Self::new_shelf();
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
        let _tools = self.tool.navigation(ui, self.shelf.dirty_layout());
        #[cfg(test)]
        {
            self.viewport_top = _tools.iter().map(|r| r.y + r.h).fold(0., f32::max);
        }
        self.shelf.transfer_status(ui);
        let switched = self.rendered.replace(self.tool) != Some(self.tool);
        if switched {
            self.shelf.cancel_drag();
            if !self.editing.busy() {
                self.editing.status.clear();
            }
        }
        let mut request = None;
        let mut activate = None;
        #[cfg(all(not(test), feature = "e2e"))]
        let mut regions = Vec::new();
        let busy = self.busy();
        let workspace_busy = self.shelf.busy() || self.pending.is_some();
        ui.key(self.tool, |ui| {
            let mut review = None;
            let mut controls = self.editing.controls(
                &self.ctx,
                &mut self.panel,
                &self.dock.lease,
                ui.waker(),
                resuming || switched,
                workspace_busy,
            );
            let editor = matches!(self.tool, Tool::Motion | Tool::Easing);
            let pinned = editor || (self.tool == Tool::Presets && self.shelf.root.is_some());
            let long_notice = self.shelf.status.chars().count() > 84;
            if pinned {
                let (_, _feedback) = ui.column().w_fill().px(8).py(4).gap(3).children_with_response(|ui| {
                    controls.show(ui, true, false, true);
                    if editor && !workspace_busy {
                        return;
                    }
                    if long_notice {
                        ui.text(tr(ui, "Check the full message above the panel tabs.")).text_sm().muted().w_fill();
                    } else if !self.shelf.status.is_empty() {
                        ui.text(tr(ui, &self.shelf.status)).text_sm().muted().w_fill();
                    }
                    if self.tool == Tool::Presets && self.shelf.editing_layout() && !self.shelf.picking_widget() && !workspace_busy {
                        let tip = if self.shelf.dirty_layout() {
                            "Save or cancel before leaving."
                        } else {
                            "Drag to move. Resize at a corner."
                        };
                        ui.text(tr(ui, tip)).text_sm().muted().w_fill();
                    }
                });
                #[cfg(test)]
                {
                    let bounds = _feedback.rect();
                    self.viewport_top = bounds.y + bounds.h;
                }
            }
            shelf::workspace_body(ui, self.tool, workspace_busy, |ui, status_only| {
                if request.is_some() {
                    return;
                }
                {
                    if !pinned {
                        let adjusts = matches!(self.tool, Tool::Motion | Tool::Easing | Tool::Alignment | Tool::Layers);
                        controls.show(ui, adjusts, adjusts, false);
                    } else {
                        controls.details(ui);
                    }
                    if workspace_busy {
                        if (!pinned || long_notice) && !self.shelf.status.is_empty() {
                            ui.text(tr(ui, &self.shelf.status)).text_sm().muted().w_fill();
                        }
                        if status_only {
                            return;
                        }
                    }
                    if self.library.busy() && self.tool != Tool::Library && !workspace_busy {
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
                            if let (Some((id, source)), Some(root)) = (self.catalog.take_registration(), self.shelf.root.as_deref()) {
                                self.library.bind(&self.ctx, &self.dock.lease);
                                self.library.open_registration(ui, root, id, source);
                                self.tool = Tool::Library;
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
                            if let Some((panel, entry)) = self.library.take_panel() {
                                request = Some(Request::Show(panel, Box::new(entry)));
                                self.tool = Tool::Presets;
                                ui.waker().wake();
                            }
                            return;
                        }
                        Tool::Motion => return self.motion.ui(ui, &mut controls),
                        Tool::Easing => return self.easing.ui(ui, &mut controls),
                        Tool::Alignment => return self.alignment.ui(ui, &mut controls, self.shelf.appearance.gestures()),
                        Tool::Layers => {
                            if let Some(choice) = quick::saved(
                                ui, controls.settings(), true, busy, |_, _| {},
                            ) {
                                review = Some(choice);
                                return;
                            }
                                quick::search(ui, self.shelf.named.as_deref(), &mut self.shelf.operation_query);
                                if let Some(choice) = quick::named(
                                    ui, self.shelf.named.as_deref(), &self.shelf.operation_query, busy, |_, _| {},
                                ) {
                                    review = Some(choice);
                                    return;
                                }
                                controls.layers(ui);
                                return;
                        }
                        Tool::Workspace | Tool::Presets => {}
                    }
                }
                if !workspace_busy && (!pinned || long_notice) && !self.shelf.status.is_empty() {
                    ui.text(tr(ui, &self.shelf.status)).text_sm().muted().w_fill();
                }
                if self.tool == Tool::Workspace || self.shelf.root.is_none() {
                    if self.catalog.busy() {
                        ui.text(tr(ui, "A catalog request is in progress. Finish or cancel it before switching workspaces.")).w_fill();
                    }
                    let locked = busy || self.catalog.busy();
                    request = if self.tool == Tool::Workspace {
                        self.shelf.chooser(ui, locked)
                    } else {
                        self.shelf.workspace_picker(ui, locked)
                    };
                    return;
                }
                if self.shelf.background_editing() {
                    request = self.shelf.background_ui(ui, busy);
                    return;
                }
                let chosen = self.shelf.chosen().cloned();
                let layout = self.shelf.editing_layout();
                let title = if layout {
                    tr(ui, "Editing layout")
                } else {
                    chosen.as_ref().map_or(tr(ui, "Select a preset to apply"), |tile| tile.title.as_str())
                };
                ui.text(title)
                    .text_sm().truncate().w_fill();
                if self.shelf.picking_widget() {
                    request = self.shelf.layout(ui, busy);
                    return;
                }
                request = self.shelf.tabs(ui, busy);
                if request.is_some() {
                    return;
                }
                if !self.shelf.editing_layout() && navigation::apply_selected(ui, busy || chosen.is_none()).clicked() {
                    activate = chosen;
                }
                if self.shelf.empty() && !self.shelf.editing_layout() {
                    ui.text(tr(ui, "This board is empty.")).text_sm().muted().w_fill();
                    ui.row().gap(4).w_fill().children(|ui| {
                        if ui.button(tr(ui, "Browse online")).small().w_fill().disabled(busy).clicked() {
                            self.tool = Tool::Online;
                            ui.waker().wake();
                        }
                        if ui.button(tr(ui, "Open library")).small().w_fill().disabled(busy).clicked() {
                            self.tool = Tool::Library;
                            ui.waker().wake();
                        }
                    });
                }
                request = self.shelf.toolbar(ui, busy, "top");
                if request.is_some() || self.shelf.picking_widget() {
                    activate = None;
                    return;
                }
                let grid = self.shelf.grid(ui, busy);
                #[cfg(all(not(test), feature = "e2e"))]
                for hit in &grid.hits {
                    if let grid::Item::Ffx(index) = hit.item {
                        let tile = &self.shelf.tiles[index];
                        regions.push(crate::probe::region(tile, hit.response.rect()));
                    }
                }
                match grid.intent {
                    Some(grid::Intent::Apply(index)) => {
                        activate = self.shelf.tiles.get(index).cloned();
                    }
                    Some(grid::Intent::Open(item)) => {
                        self.tool = match item {
                            grid::Item::Align => {
                                self.alignment.open(arrange::Mode::Position);
                                Tool::Alignment
                            }
                            grid::Item::Anchor => {
                                self.alignment.open(arrange::Mode::Anchor);
                                Tool::Alignment
                            }
                            grid::Item::Info | grid::Item::Quick => Tool::Layers,
                            grid::Item::Easing => Tool::Easing,
                            grid::Item::Folders => {
                                self.library.open_folders();
                                Tool::Library
                            }
                            grid::Item::Recipe(index) => {
                                let Some(recipe) = self.shelf.items.as_ref().ok()
                                    .and_then(|items| items.recipes.get(index))
                                else {
                                    return;
                                };
                                match quick::Choice::from_recipe(recipe) {
                                    Ok(choice) => review = Some(choice),
                                    Err(error) => self.shelf.status = reason(error),
                                }
                                return;
                            }
                            grid::Item::Library(index) => {
                                let Some(tile) = self.shelf.items.as_ref().ok()
                                    .and_then(|items| items.other.get(index))
                                else {
                                    return;
                                };
                                self.library.bind(&self.ctx, &self.dock.lease);
                                match self.library.open_placement(ui, tile) {
                                    Ok(()) => Tool::Library,
                                    Err(error) => {
                                        self.shelf.status = reason(error);
                                        return;
                                    }
                                }
                            }
                            _ => return,
                        };
                        ui.waker().wake();
                        return;
                    }
                    _ => {}
                }
                if self.shelf.editing_layout() {
                    request = self.shelf.layout(ui, busy);
                    activate = None;
                    return;
                }
                request = self.shelf.toolbar(ui, busy, "middle");
                if request.is_some() || self.shelf.picking_widget() {
                    activate = None;
                    return;
                }
                if let Some(choice) = quick::saved(
                    ui, controls.settings(), false, busy, |_, _| {},
                ) {
                    review = Some(choice);
                    return;
                }
                if let Some(choice) = quick::named(
                    ui, self.shelf.items.as_ref().map(|items| items.recipes.as_slice()), self.shelf.query(), busy, |_, _| {},
                ) {
                    review = Some(choice);
                }
                if review.is_none() && activate.is_none() {
                    request = self.shelf.toolbar(ui, busy, "bottom");
                }
            });
            if let Some(choice) = review {
                self.review(ui, choice);
            }
        });
        if !self.busy() {
            if let Some(request) = request {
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
        #[cfg(all(not(test), feature = "e2e"))]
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
