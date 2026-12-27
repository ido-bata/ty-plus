//! Read AE once for the preview, edit locally, then bind a fresh plan at dispatch.
use super::navigation::labels::tr;
use crate::editing::{Controls, Failed, Host};
#[cfg(test)]
use crate::fixture::{fade_apply as apply, motion_snapshot as snapshot};
#[cfg(not(test))]
use crate::generated::scripts;
#[cfg(not(test))]
use aepic_core::{AeContext, AeError, Interpolation, Layer, Property, ScriptContext, StreamValue};
#[cfg(not(test))]
use std::collections::BTreeMap;
#[cfg(not(test))]
use ty_plus_operations::motion::{self, Conflict, Fade, Key, Opacity, Source};
use ty_plus_operations::motion::{Motion, MotionPlan, Order, Snapshot};
use ty_plus_tiles::reason;

#[cfg(not(test))]
fn opacity(host: &Host<'_>, layer: &Layer, id: u32, index: u32, at: f64) -> Result<f64, Conflict> {
    if layer.locked(host.ctx).map_err(|_| Conflict::Unknown)? {
        return Err(Conflict::Locked);
    }
    let stream = scripts::motion_stream(
        &ScriptContext::new(host.ae),
        host.target.comp.id.into(),
        id.into(),
        index.into(),
    )
    .map_err(|_| Conflict::Unknown)?
    .ok_or(Conflict::Unknown)?;
    if !stream.supported {
        return Err(Conflict::Unsupported);
    }
    if stream.expression {
        return Err(Conflict::Expression);
    }
    if !layer
        .property_keyframes(host.ctx, Property::Opacity)
        .map_err(|_| Conflict::Unknown)?
        .is_empty()
    {
        return Err(Conflict::Keys);
    }
    match layer.property_value(host.ctx, Property::Opacity, at) {
        Ok(StreamValue::Scalar(value)) => Ok(value),
        Ok(_) => Err(Conflict::Unsupported),
        Err(_) => Err(Conflict::Unknown),
    }
}

#[cfg(not(test))]
fn snapshot(host: &Host<'_>) -> Result<Snapshot, Failed> {
    let unavailable =
        |_: AeError| Failed::Unchanged("Cannot read the selected layer timing.".into());
    let mut layers = Vec::new();
    for &id in &host.target.layers {
        let layer = host.layers.get(&id).ok_or(Failed::NoTarget)?;
        let index = u32::try_from(layer.index(host.ctx).map_err(unavailable)?)
            .map_err(|_| Failed::NoTarget)?;
        let in_point = layer.in_point_secs(host.ctx).map_err(unavailable)?;
        let duration = layer.duration_secs(host.ctx).map_err(unavailable)?;
        layers.push(Source {
            id,
            index,
            in_point,
            out_point: in_point + duration,
            opacity: opacity(host, layer, id, index, in_point),
        });
    }
    Ok(Snapshot {
        target: host.target.clone(),
        fps: host.comp.fps(host.ctx).map_err(unavailable)?,
        duration: host.comp.duration_secs(host.ctx).map_err(unavailable)?,
        layers,
    })
}

fn resolve(host: &Host<'_>, shown: &MotionPlan) -> Result<MotionPlan, Failed> {
    shown
        .definition
        .plan(&snapshot(host)?)
        .map_err(Failed::Unchanged)
}

#[cfg(not(test))]
struct Streams<'a> {
    ctx: &'a AeContext,
    comp: u32,
    layers: BTreeMap<u32, Layer>,
}

#[cfg(not(test))]
impl Streams<'_> {
    fn layer(&self, id: u32) -> Result<&Layer, AeError> {
        self.layers
            .get(&id)
            .ok_or_else(|| AeError::local("Missing selected layer"))
    }
}

#[cfg(not(test))]
impl Opacity for Streams<'_> {
    type Error = AeError;

    fn insert(&mut self, fade: &Fade, time: f64, value: f64) -> Result<(), AeError> {
        self.layer(fade.id)?.set_keyframe(
            self.ctx,
            Property::Opacity,
            StreamValue::Scalar(value),
            time,
        )
    }

    fn set_linear(&mut self, fade: &Fade, time: f64) -> Result<(), AeError> {
        self.layer(fade.id)?.set_keyframe_interpolation(
            self.ctx,
            Property::Opacity,
            time,
            Interpolation::Linear,
        )
    }

    fn keys(&self, fade: &Fade) -> Result<Vec<Key>, AeError> {
        let layer = self.layer(fade.id)?;
        let keys = layer.property_keyframes(self.ctx, Property::Opacity)?;
        let scalar = |time| match layer.property_value(self.ctx, Property::Opacity, time)? {
            StreamValue::Scalar(value) => Ok(value),
            _ => Err(AeError::local("Expected scalar opacity")),
        };
        if keys.is_empty() && scalar(fade.start)? != fade.opacity {
            return Err(AeError::local("Cannot confirm the original opacity"));
        }
        let (comp, id, index) = (self.comp, fade.id, fade.index);
        let linear = keys.len() == 2
            && self.ctx.call(move |ae| {
                let stream = scripts::motion_stream(
                    &ScriptContext::new(ae),
                    comp.into(),
                    id.into(),
                    index.into(),
                )
                .map_err(|_| AeError::local("Cannot verify interpolation"))?
                .ok_or_else(|| AeError::local("Selection changed"))?;
                Ok(stream.supported && !stream.expression && stream.linear)
            })?;
        keys.into_iter()
            .map(|key| {
                Ok(Key {
                    time: key.time_secs,
                    value: scalar(key.time_secs)?,
                    linear: linear && key.interpolation == Interpolation::Linear,
                })
            })
            .collect()
    }
}

#[cfg(not(test))]
fn write_error(plan: &MotionPlan, failure: motion::Failure) -> Failed {
    let indices: BTreeMap<_, _> = plan
        .changes
        .fades
        .iter()
        .map(|fade| (fade.id, u64::from(fade.index) + 1))
        .collect();
    let layer = |id| match indices.get(&id) {
        Some(index) => format!("#{index}"),
        None => format!("ID {id}"),
    };
    let stopped = layer(failure.failed);
    if !failure.unknown && failure.changed.is_empty() {
        return Failed::Unchanged(format!("Could not insert a key on layer {stopped}."));
    }
    let mut message = if failure.unknown {
        format!("Stopped at layer {stopped}. Check opacity on {stopped} in AE.")
    } else {
        format!("Stopped at layer {stopped}. Use Undo in AE to revert.")
    };
    if !failure.changed.is_empty() {
        let changed = failure
            .changed
            .into_iter()
            .map(layer)
            .collect::<Vec<_>>()
            .join(", ");
        message.push_str(&format!(" Changed {changed}."));
    }
    if failure.unknown {
        Failed::Unknown(message)
    } else {
        Failed::Partial(message)
    }
}

#[cfg(not(test))]
fn apply(host: &Host<'_>, plan: MotionPlan) -> Result<String, Failed> {
    let layers = host.layers.clone();
    let count = host
        .ctx
        .with_undo_group("Ty Plus Staggered Fade", move |ctx| {
            let mut streams = Streams {
                ctx,
                comp: plan.target.comp.id,
                layers,
            };
            Ok(motion::write(&mut streams, &plan.changes)
                .map_err(|failure| write_error(&plan, failure)))
        })
        .map_err(|_| Failed::Unknown("Check the opacity keys and Undo history in AE.".into()))??;
    Ok(if count == 1 {
        "Added two opacity keys to the selected layer.".into()
    } else {
        format!("Added two opacity keys on each of {count} layers.")
    })
}

#[derive(Default)]
pub struct Editor {
    pub draft: crate::editing::Draft,
    revision: u64,
    definition: Motion,
    preview: Option<Result<Snapshot, String>>,
    status: String,
}

#[cfg(all(not(test), feature = "e2e"))]
fn observe(
    definition: Motion,
    preview: &Result<MotionPlan, String>,
    rect: cpui::Rect,
    enabled: bool,
) {
    use serde_json::json;
    let plan = preview.as_ref().ok().map(|plan| {
        let fps = plan.changes.fps;
        let layers: Vec<_> = plan
            .changes
            .fades
            .iter()
            .map(|fade| {
                json!({
                    "id": fade.id, "index": u64::from(fade.index) + 1,
                    "startFrame": fade.start * fps, "endFrame": fade.end * fps,
                    "from": 0, "to": fade.opacity,
                })
            })
            .collect();
        json!({ "comp": plan.target.comp.id, "fps": fps, "layers": layers })
    });
    crate::probe::editing(
        "motion",
        json!({
            "arguments": definition, "preview": plan, "error": preview.as_ref().err(),
            "apply": { "x": rect.x, "y": rect.y, "w": rect.w, "h": rect.h, "enabled": enabled },
        }),
    );
}

impl Editor {
    pub fn use_saved(&mut self, definition: Motion) {
        self.draft.open(None);
        self.definition = definition;
        self.preview = None;
        self.status.clear();
    }

    fn saved(&mut self, ui: &mut cpui::Ui<'_>, controls: &mut Controls<'_>) {
        let saved = controls.load::<Motion>();
        let [load, save] = super::fade::saved(ui, saved.is_ok(), controls.busy());
        if let (true, Ok(definition)) = (load.clicked(), &saved) {
            self.use_saved(*definition);
            if let Ok(settings) = controls.settings() {
                use ty_plus_tiles::reuse::{Origin, Slot};
                self.draft
                    .open(Some(Origin::Saved(Slot::Fade, settings.clone())));
            }
        }
        if save.clicked() {
            self.status = self
                .draft
                .save(controls, &self.definition)
                .err()
                .map(reason)
                .unwrap_or_default();
        }
        let summary = match saved {
            Ok(saved) => {
                let order = match saved.order {
                    Order::TopFirst => "top first",
                    Order::BottomFirst => "bottom first",
                };
                format!(
                    "Saved · {}f apart · {}f long · {order}",
                    saved.interval, saved.duration
                )
            }
            Err(error) => reason(error),
        };
        ui.text(summary).text_sm().muted().w_fill();
    }

    pub fn ui(&mut self, ui: &mut cpui::Ui<'_>, controls: &mut Controls<'_>) {
        use ty_plus_tiles::reuse::Slot;
        if self.draft.reconcile(Slot::Fade) {
            self.preview = None;
        }
        if let Some(placement) = &self.draft.origin {
            if !placement.visible() {
                ui.text(tr(
                    ui,
                    "This preset changed or was removed. Reopen it from Presets.",
                ))
                .w_fill();
                if ui.button(tr(ui, "Reset fade")).w_fill().clicked() {
                    *self = Self::default();
                }
                return;
            }
            ui.text(placement.title()).w_fill();
        }
        let displayed = self.definition;
        ui.text(tr(ui, "Fade in from each layer’s IN")).w_fill();
        self.draft.explain(ui, Slot::Fade);
        self.saved(ui, controls);
        super::fade::parameters(ui, &mut self.definition);
        let refreshed = ui
            .button(tr(ui, "Refresh selection"))
            .small()
            .ghost()
            .disabled(controls.busy())
            .clicked()
            || controls.changed()
            || self.preview.is_none();
        if refreshed {
            self.preview = Some(controls.inspect(snapshot).map_err(reason));
        }
        if !self.status.is_empty() {
            ui.text(&self.status).w_fill();
        }
        let preview = match &self.preview {
            Some(Ok(snapshot)) => self.definition.plan(snapshot),
            Some(Err(message)) => Err(message.clone()),
            None => return,
        };
        if refreshed || displayed != self.definition {
            self.revision = self.revision.wrapping_add(1);
        }
        let button = ui.key(self.revision, |ui| {
            super::fade::review(ui, &preview, controls.busy() || self.draft.failed)
        });
        #[cfg(all(not(test), feature = "e2e"))]
        observe(
            self.definition,
            &preview,
            button.rect(),
            preview.is_ok() && !controls.busy() && !self.draft.failed,
        );
        if button.clicked() && !self.draft.failed {
            if refreshed || displayed != self.definition {
                self.status = "Review the updated timing before applying.".into();
                return;
            }
            if let Ok(plan) = preview {
                self.preview = None;
                self.status = controls
                    .submit_from(self.draft.origin.clone(), plan, resolve, apply)
                    .err()
                    .map(reason)
                    .unwrap_or_default();
            }
        }
    }
}
