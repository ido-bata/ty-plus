//! Resolve fresh typed host objects within one main-thread dispatch.
#[cfg(test)]
use crate::fixture::{Ae, AeContext};
#[cfg(not(test))]
use crate::generated::scripts;
use crate::{dock::Lease, host, ui::navigation::labels::tr};
#[cfg(not(test))]
use aepic_core::{Ae, AeContext, Comp, Layer, ScriptContext};
#[cfg(not(test))]
use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use ty_plus_operations::{selection::Selection, Definition};
pub use ty_plus_tiles::Failed;
use ty_plus_tiles::{reason, settings::Settings, Panel, Request};

pub struct Host<'a> {
    pub ae: &'a Ae,
    #[cfg(not(test))]
    pub ctx: &'a AeContext,
    #[cfg(not(test))]
    pub comp: Comp,
    pub target: Selection,
    #[cfg(not(test))]
    pub layers: BTreeMap<u32, Layer>,
}

pub fn unchanged(message: &str) -> Failed {
    Failed::Unchanged(message.to_owned())
}

impl<'a> Host<'a> {
    pub(crate) fn current(ae: &'a Ae, _ctx: &'a AeContext) -> Result<Self, Failed> {
        let current = host::selection(ae)?;
        let target =
            Selection::new(current.project, current.comp, &current.layers).map_err(unchanged)?;
        #[cfg(test)]
        let host = Self { ae, target };
        #[cfg(not(test))]
        let host = Self::resolve_current(ae, _ctx, target)?;
        Ok(host)
    }

    #[cfg(not(test))]
    fn resolve_current(ae: &'a Ae, ctx: &'a AeContext, target: Selection) -> Result<Self, Failed> {
        let comp = ctx.active_comp().map_err(|_| Failed::NoTarget)?;
        let mut host = Self {
            ae,
            ctx,
            comp,
            target,
            layers: BTreeMap::new(),
        };
        host.layers = host.resolve(&host.target.layers)?;
        // A key or property selection need not be returned as a layer collection item.
        // Any explicit layer item must nevertheless agree with the viewer.
        let selected = host
            .comp
            .selected_layers(ctx)
            .map_err(|_| Failed::NoTarget)?;
        let indices: BTreeSet<_> = host
            .layers
            .values()
            .map(|layer| layer.index(ctx))
            .collect::<Result<_, _>>()
            .map_err(|_| Failed::Changed)?;
        for layer in selected {
            if !indices.contains(&layer.index(ctx).map_err(|_| Failed::Changed)?) {
                return Err(Failed::Changed);
            }
        }
        Ok(host)
    }

    #[cfg(not(test))]
    pub(crate) fn resolve(&self, ids: &BTreeSet<u32>) -> Result<BTreeMap<u32, Layer>, Failed> {
        let (width, height) = self
            .comp
            .dimensions(self.ctx)
            .map_err(|_| Failed::NoTarget)?;
        let indices = scripts::layer_indices(
            &ScriptContext::new(self.ae),
            f64::from(self.target.comp.id),
            self.comp.name(self.ctx).map_err(|_| Failed::NoTarget)?,
            f64::from(width), f64::from(height), ids.iter().copied().map(f64::from).collect(),
        ).map_err(|_| unchanged("Cannot match all layers to one open composition. Check the viewer and duplicate comp names."))?;
        if indices.len() != ids.len() {
            return Err(Failed::Changed);
        }
        let mut seen = BTreeSet::new();
        let mut layers = BTreeMap::new();
        for (&id, index) in ids.iter().zip(indices) {
            let position = index as i32;
            if position < 0 || f64::from(position) != index || !seen.insert(position) {
                return Err(Failed::Changed);
            }
            let layer = self
                .comp
                .layer(self.ctx, position)
                .map_err(|_| Failed::Changed)?;
            layers.insert(id, layer);
        }
        Ok(layers)
    }
}

type Resolve<P> = fn(&Host<'_>, &P) -> Result<P, Failed>;
type Apply<P> = fn(&Host<'_>, P) -> Result<String, Failed>;

pub(crate) fn dispatch<P: PartialEq>(
    request: Request<P>,
    host: &Host<'_>,
    resolve: Resolve<P>,
    apply: Apply<P>,
) -> Result<String, Failed> {
    request.try_dispatch(|previous| resolve(host, previous), |plan| apply(host, plan))
}

mod draft;
pub use draft::Draft;

enum Completion {
    Applied(String),
    Saved(Settings, std::sync::mpsc::Sender<Settings>),
}
type Reply = Result<Completion, Failed>;

#[derive(Default)]
pub(crate) struct Session {
    pub settings: Option<Settings>,
    pub status: String,
    info: Option<String>,
    show_times: bool,
    pending: Option<Receiver<Reply>>,
    can_cancel: bool,
    previous_target: bool,
    last: Option<host::Observation>,
}

impl Session {
    fn poll(&mut self) -> bool {
        let Some(rx) = &self.pending else {
            return false;
        };
        let result = match rx.try_recv() {
            Err(TryRecvError::Empty) => return false,
            Err(TryRecvError::Disconnected) => Err(Failed::Unknown("Operation stopped.".into())),
            Ok(result) => result,
        };
        self.pending = None;
        self.status = match result {
            Ok(Completion::Applied(message)) if self.previous_target => {
                format!("Previous selection · {message}")
            }
            Ok(Completion::Applied(message)) => message,
            Ok(Completion::Saved(settings, editor)) => {
                let _ = editor.send(settings.clone());
                self.settings = Some(settings);
                "Saved to this workspace.".into()
            }
            Err(error) => reason(error),
        };
        true
    }

    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }

    pub fn controls<'a>(
        &'a mut self,
        ctx: &'a AeContext,
        panel: &'a mut Panel,
        lease: &'a Lease,
        wake: cpui::Waker,
        switched: bool,
        workspace_busy: bool,
    ) -> Controls<'a> {
        let current = lease.target();
        let target_changed = self.last != current;
        if target_changed && self.busy() {
            self.previous_target = true;
        }
        if target_changed && !self.busy() {
            self.status.clear();
        }
        let changed = self.poll() || switched || target_changed;
        self.last = current;
        Controls {
            ctx,
            panel,
            lease,
            wake,
            session: self,
            changed,
            workspace_busy,
        }
    }
}

pub struct Controls<'a> {
    ctx: &'a AeContext,
    panel: &'a mut Panel,
    lease: &'a Lease,
    wake: cpui::Waker,
    session: &'a mut Session,
    changed: bool,
    workspace_busy: bool,
}

impl Controls<'_> {
    pub fn busy(&self) -> bool {
        self.session.busy() || self.workspace_busy
    }

    pub fn changed(&self) -> bool {
        self.changed
    }

    pub fn inspect<T: Send + 'static>(
        &self,
        read: impl FnOnce(&Host<'_>) -> Result<T, Failed> + Send + 'static,
    ) -> Result<T, Failed> {
        let ctx = self.ctx.clone();
        let lease = self.lease.clone();
        self.ctx
            .call(move |ae| {
                if !lease.observe(ae) {
                    return Ok(Err(Failed::Hidden));
                }
                Ok(Host::current(ae, &ctx).and_then(|host| read(&host)))
            })
            .map_err(|_| Failed::NoTarget)?
    }

    fn schedule(
        &mut self,
        can_cancel: bool,
        task: impl FnOnce() -> Reply + Send + 'static,
    ) -> Result<(), Failed> {
        if self.busy() {
            return Err(Failed::Busy);
        }
        let (send, recv) = channel();
        let wake = self.wake.clone();
        std::thread::Builder::new()
            .spawn(move || {
                if send.send(task()).is_ok() {
                    wake.wake();
                }
            })
            .map_err(|_| unchanged("Cannot start the operation."))?;
        self.session.pending = Some(recv);
        self.session.can_cancel = can_cancel;
        self.session.previous_target = false;
        self.session.status = "Working…".into();
        Ok(())
    }

    pub fn submit<P: PartialEq + Send + 'static>(
        &mut self,
        plan: P,
        resolve: Resolve<P>,
        apply: Apply<P>,
    ) -> Result<(), Failed> {
        self.submit_from(None, plan, resolve, apply)
    }

    pub fn submit_from<P: PartialEq + Send + 'static>(
        &mut self,
        origin: Option<ty_plus_tiles::reuse::Origin>,
        plan: P,
        resolve: Resolve<P>,
        apply: Apply<P>,
    ) -> Result<(), Failed> {
        if self.busy() {
            return Err(Failed::Busy);
        }
        let request = self.panel.begin(plan)?;
        let ctx = self.ctx.clone();
        let lease = self.lease.clone();
        self.schedule(true, move || {
            ty_plus_tiles::reuse::submit(origin, request, |request| {
                let main = ctx.clone();
                ctx.call(move |ae| {
                    if let Err(error) = request.check_active() {
                        return Ok(Err(error));
                    }
                    if !lease.observe(ae) {
                        return Ok(Err(Failed::Hidden));
                    }
                    Ok(Host::current(ae, &main)
                        .and_then(|host| dispatch(request, &host, resolve, apply)))
                })
                .map_err(|_| Failed::Unknown("Host unavailable.".into()))?
                .map(Completion::Applied)
            })
        })
    }

    pub(crate) fn settings(&self) -> Result<&Settings, Failed> {
        self.session
            .settings
            .as_ref()
            .ok_or_else(|| unchanged("Choose a workspace first."))
    }

    pub fn load<D: Definition>(&self) -> Result<D, Failed> {
        let bytes = self
            .settings()?
            .get(D::OPERATION)?
            .ok_or_else(|| unchanged("No saved settings yet."))?;
        D::load(bytes).map_err(unchanged)
    }

    fn long_result(&self) -> bool {
        self.session.status.chars().count() > 84 || self.session.status.contains('\n')
    }

    pub(crate) fn details(&self, ui: &mut cpui::Ui<'_>) {
        if self.long_result() {
            ui.text(&self.session.status).w_fill();
        }
    }

    pub(crate) fn show(
        &mut self,
        ui: &mut cpui::Ui<'_>,
        target_relevant: bool,
        editor_relevant: bool,
        pinned: bool,
    ) {
        if target_relevant {
            if let Some(target) = &self.session.last {
                let count = target.target.layers.len();
                let layers = if ui.locale() == cpui::Locale::ja() {
                    format!("選択中のレイヤー: {count}")
                } else if count == 1 {
                    "1 selected layer".into()
                } else {
                    format!("{count} selected layers")
                };
                ui.text(format!("{} · {layers}", target.label))
                    .text_sm()
                    .muted()
                    .w_fill();
            } else {
                ui.text(tr(ui, "Open a composition to edit layers."))
                    .text_sm()
                    .muted();
            }
        }
        if self.session.busy()
            && self.session.can_cancel
            && ui
                .button(tr(ui, "Cancel pending edit"))
                .small()
                .response()
                .clicked()
        {
            self.panel.cancel();
            self.session.can_cancel = false;
        }
        if (editor_relevant || self.session.busy() || pinned) && !self.session.status.is_empty() {
            if pinned && self.long_result() {
                let notice = if self.session.status.starts_with("Some layers changed.") {
                    "Some layers changed. Check details or use Undo in AE."
                } else {
                    "Review the full result at the top of the editor."
                };
                ui.text(tr(ui, notice)).w_fill();
            } else {
                ui.text(tr(ui, &self.session.status))
                    .text_sm()
                    .muted()
                    .w_fill();
            }
        }
    }

    pub(crate) fn layers(&mut self, ui: &mut cpui::Ui<'_>) {
        ui.heading(tr(ui, "Project and layers")).w_fill();
        let busy = self.busy();
        let previous = self.session.show_times;
        ui.checkbox(
            &mut self.session.show_times,
            tr(ui, "Show selected layer times"),
        )
        .disabled(busy);
        let show_times = self.session.show_times;
        let refresh = ui
            .button(tr(ui, "Refresh info"))
            .small()
            .w_fill()
            .disabled(busy)
            .clicked();
        if !busy
            && (refresh || previous != show_times || self.changed() || self.session.info.is_none())
        {
            self.session.info = Some(
                self.inspect(move |host| {
                    #[cfg(test)]
                    let details = crate::fixture::details(host, show_times);
                    #[cfg(not(test))]
                    let details = {
                        use crate::ui::details::{Composition, Layer};
                        let ctx = host.ctx;
                        let unreadable = |_| unchanged("Cannot read project details.");
                        let mut selected = Vec::new();
                        if show_times {
                            for (&id, layer) in &host.layers {
                                selected.push(Layer {
                                    id,
                                    name: layer.name(ctx).map_err(unreadable)?,
                                    index: layer.index(ctx).map_err(unreadable)?,
                                    start: layer.in_point_secs(ctx).map_err(unreadable)?,
                                    duration: layer.duration_secs(ctx).map_err(unreadable)?,
                                    locked: layer.locked(ctx).map_err(unreadable)?,
                                });
                            }
                        }
                        Composition {
                            project: ctx
                                .project()
                                .and_then(|project| project.name(ctx))
                                .map_err(unreadable)?,
                            name: host.comp.name(ctx).map_err(unreadable)?,
                            id: host.target.comp.id,
                            dimensions: host.comp.dimensions(ctx).map_err(unreadable)?,
                            fps: host.comp.fps(ctx).map_err(unreadable)?,
                            seconds: host.comp.duration_secs(ctx).map_err(unreadable)?,
                            count: host.comp.num_layers(ctx).map_err(unreadable)?,
                            selected,
                        }
                    };
                    details.summary().map_err(unchanged)
                })
                .unwrap_or_else(reason),
            );
        }
        if let Some(info) = &self.session.info {
            ui.text(info).w_fill();
        }
        ui.text(tr(
            ui,
            "Recall replaces the layer selection. Key and property selections are not restored.",
        ))
        .w_fill();
        for (command, label) in [
            (
                crate::bookmark::Command::Remember,
                "Remember selected layers",
            ),
            (crate::bookmark::Command::Recall, "Recall layers only"),
        ] {
            let disabled = self.session.busy()
                || self.session.last.as_ref().is_none_or(|view| {
                    command == crate::bookmark::Command::Remember && view.target.layers.is_empty()
                });
            if ui
                .button(tr(ui, label))
                .w_fill()
                .disabled(disabled)
                .response()
                .clicked()
            {
                if let Err(error) = crate::bookmark::from_panel(self, command) {
                    self.session.status = reason(error);
                }
            }
        }
    }
}
