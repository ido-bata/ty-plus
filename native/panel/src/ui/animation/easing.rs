//! Source and destination are separate selections. Only Apply opens an undo group.
use super::navigation::labels::tr;
use super::{
    curve_review::interval,
    transfer::{self, Preview},
};
use crate::editing::{unchanged, Controls, Failed, Host};
#[cfg(test)]
use crate::fixture::{
    easing_apply as apply, easing_label_names as names_fixture, easing_paste as paste_fixture,
    easing_segment as read_interval, easing_values as values_fixture,
};
#[cfg(not(test))]
use crate::generated::scripts;
#[cfg(not(test))]
use aepic_core::script::ScriptContext;
use cpui::{Sizing, Ui};
use ty_plus_operations::{
    easing::{Curve, EasingPlan, Handle, Kind, Segment},
    selection::Selection,
};
use ty_plus_tiles::reuse::{Origin, Slot};

fn single_layer(selection: &Selection) -> Result<u32, Failed> {
    if selection.layers.len() != 1 {
        return Err(unchanged("Select two adjacent keys on one layer."));
    }
    selection.layers.first().copied().ok_or(Failed::NoTarget)
}

// aepic generates its own typed serde structs. Decode into the domain's closed
// interpolation enum and fixed-size sample array before using any AE input.
#[cfg(not(test))]
fn bridge<T: serde::Serialize, U: serde::de::DeserializeOwned>(value: T) -> Result<U, Failed> {
    serde_json::to_value(value)
        .and_then(serde_json::from_value)
        .map_err(|_| unchanged("Cannot represent this AE interval."))
}

fn read(host: &Host<'_>) -> Result<Vec<Segment>, Failed> {
    read_interval(host, single_layer(&host.target)?)
}

#[cfg(not(test))]
fn read_interval(host: &Host<'_>, layer: u32) -> Result<Vec<Segment>, Failed> {
    let reply = scripts::read_easing(
        &ScriptContext::new(host.ae),
        host.target.comp.id.into(),
        layer.into(),
    )
    .map_err(|_| unchanged("AE could not read the selected keys."))?;
    if reply.segments.is_empty() {
        return Err(Failed::Unchanged(reply.reason));
    }
    reply
        .segments
        .into_iter()
        .map(bridge)
        .collect::<Result<Vec<_>, _>>()
}

fn capture(host: &Host<'_>) -> Result<(Curve, String), Failed> {
    let mut segments = read(host)?;
    if segments.len() != 1 {
        return Err(unchanged("Select two adjacent keys to capture a curve."));
    }
    let segment = segments.pop().ok_or(Failed::NoTarget)?;
    let curve = segment.capture().map_err(unchanged)?;
    Ok((curve, interval(&host.target, &segment)))
}

fn preview(host: &Host<'_>, curve: Curve) -> Result<EasingPlan, Failed> {
    curve
        .preview(host.target.clone(), read(host)?)
        .map_err(unchanged)
}

fn resolve(host: &Host<'_>, plan: &EasingPlan) -> Result<EasingPlan, Failed> {
    let mut next = preview(host, plan.definition)?;
    next.changes.label = plan.changes.label;
    Ok(next)
}

#[cfg(not(test))]
fn apply(host: &Host<'_>, plan: EasingPlan) -> Result<String, Failed> {
    let comp = plan.target.comp.id.into();
    let layer = single_layer(&plan.target)?.into();
    let before: Vec<_> = plan
        .changes
        .segments
        .iter()
        .map(|change| bridge(change.before.clone()))
        .collect::<Result<_, _>>()?;
    let outgoing: Vec<_> = plan
        .changes
        .segments
        .iter()
        .map(|change| bridge(change.outgoing))
        .collect::<Result<_, _>>()?;
    let incoming: Vec<_> = plan
        .changes
        .segments
        .iter()
        .map(|change| bridge(change.incoming))
        .collect::<Result<_, _>>()?;
    let samples = plan.definition.samples().to_vec();
    let label = f64::from(plan.changes.label.unwrap_or(0));
    let reply = host
        .ctx
        .with_undo_group("Ty Plus Easing", move |ctx| {
            ctx.call(move |ae| {
                Ok(scripts::apply_easing(
                    &ScriptContext::new(ae),
                    comp,
                    layer,
                    before,
                    outgoing,
                    incoming,
                    samples,
                    label,
                ))
            })
        })
        .map_err(|_| Failed::Unknown("Check both keys and the Undo history in AE.".into()))?
        .map_err(|_| Failed::Unknown("AE did not confirm the easing change.".into()))?;
    match reply.outcome.as_str() {
        "applied" => Ok(reply.message),
        "unchanged" => Err(Failed::Unchanged(reply.message)),
        "partial" => Err(Failed::Partial(reply.message)),
        _ => Err(Failed::Unknown(reply.message)),
    }
}

#[derive(Clone, PartialEq)]
#[cfg_attr(not(test), derive(serde::Serialize, serde::Deserialize))]
struct ValuesSnapshot {
    stream: String,
    times: Vec<f64>,
    values: Vec<Vec<f64>>,
    reason: String,
}

#[derive(Clone, PartialEq)]
struct ValuesPlan {
    target: Selection,
    before: ValuesSnapshot,
    values: Vec<Vec<f64>>,
}

fn resolve_values(host: &Host<'_>, plan: &ValuesPlan) -> Result<ValuesPlan, Failed> {
    Ok(ValuesPlan {
        target: host.target.clone(),
        before: capture_values(host)?,
        values: plan.values.clone(),
    })
}

#[cfg(not(test))]
fn capture_values(host: &Host<'_>) -> Result<ValuesSnapshot, Failed> {
    let layer = single_layer(&host.target)?;
    let reply = scripts::capture_keyframe_values(
        &ScriptContext::new(host.ae),
        host.target.comp.id.into(),
        layer.into(),
    )
    .map_err(|_| unchanged("AE could not read the key values."))?;
    if reply.values.is_empty() {
        return Err(Failed::Unchanged(if reply.reason.is_empty() {
            "The selected property has no key values.".into()
        } else {
            reply.reason
        }));
    }
    bridge(reply)
}

#[cfg(test)]
fn capture_values(host: &Host<'_>) -> Result<ValuesSnapshot, Failed> {
    let layer = single_layer(&host.target)?;
    let values = values_fixture(host, layer)?;
    Ok(ValuesSnapshot {
        stream: format!("Layer {layer} / Opacity"),
        times: (0..values.len()).map(|i| i as f64).collect(),
        values,
        reason: String::new(),
    })
}

#[cfg(not(test))]
fn apply_values(host: &Host<'_>, plan: ValuesPlan) -> Result<String, Failed> {
    let ValuesPlan {
        target,
        before,
        values,
    } = plan;
    let comp = target.comp.id.into();
    let layer = single_layer(&target)?.into();
    let expected = bridge(before)?;
    let reply = host
        .ctx
        .with_undo_group("Ty Plus Key Values", move |ctx| {
            ctx.call(move |ae| {
                Ok(scripts::paste_keyframe_values(
                    &ScriptContext::new(ae),
                    comp,
                    layer,
                    values,
                    expected,
                ))
            })
        })
        .map_err(|_| Failed::Unknown("Check the keys and the Undo history in AE.".into()))?
        .map_err(|_| Failed::Unknown("AE did not confirm the paste.".into()))?;
    match reply.outcome.as_str() {
        "applied" => Ok(reply.message),
        "unchanged" => Err(Failed::Unchanged(reply.message)),
        "partial" => Err(Failed::Partial(reply.message)),
        _ => Err(Failed::Unknown(reply.message)),
    }
}

#[cfg(test)]
fn apply_values(host: &Host<'_>, plan: ValuesPlan) -> Result<String, Failed> {
    paste_fixture(host, &plan.target, plan.values)
}

fn review_values(ui: &mut Ui<'_>, plan: &ValuesPlan, busy: bool) -> Result<(bool, bool), Failed> {
    let layer = single_layer(&plan.target)?;
    let source_count = plan.values.len();
    let target_count = plan.before.values.len();
    let count = source_count.min(target_count);
    ui.text(&plan.before.stream).w_fill();
    ui.text(format!("{} {layer}", tr(ui, "Layer ID"))).w_fill();
    ui.text(format!(
        "{} {count} · {} {source_count} · {} {target_count}",
        tr(ui, "Keys to replace"),
        tr(ui, "Copied keys"),
        tr(ui, "Destination keys"),
    ))
    .w_fill();
    for (i, ((time, before), after)) in plan
        .before
        .times
        .iter()
        .zip(&plan.before.values)
        .zip(&plan.values)
        .enumerate()
    {
        if let ([before], [after]) = (before.as_slice(), after.as_slice()) {
            ui.text(format!("{} · {time} s · {before} → {after}", i + 1))
                .w_fill();
        }
    }
    Ok(ui.row().w_fill().gap(4).children(|ui| {
        (
            ui.button(tr(ui, "Cancel"))
                .small()
                .w_fill()
                .disabled(busy)
                .clicked(),
            ui.button(tr(ui, "Confirm paste"))
                .small()
                .primary()
                .w_fill()
                .disabled(busy)
                .clicked(),
        )
    }))
}

#[cfg(not(test))]
fn label_names(host: &Host<'_>) -> Result<Vec<Option<String>>, Failed> {
    scripts::label_color_names(&ScriptContext::new(host.ae))
        .map(|reply| reply.names)
        .map_err(|_| unchanged("AE could not read the label colors."))
}

#[cfg(test)]
fn label_names(host: &Host<'_>) -> Result<Vec<Option<String>>, Failed> {
    names_fixture(host)
}

fn graph(ui: &mut Ui<'_>, curve: Curve) {
    ui.canvas(Sizing::FILL, 48).paint(|p| {
        let (width, height) = p.size();
        let line = p.theme().accent;
        let guide = p.theme().border_strong;
        let points: [_; 65] = std::array::from_fn(|i| curve.point(i as f64 / 64.));
        let (min, max) = points
            .iter()
            .fold((0_f64, 1_f64), |(lo, hi), &(_, y)| (lo.min(y), hi.max(y)));
        let xy = |(x, y): (f64, f64)| {
            (
                x as f32 * width,
                2. + ((max - y) / (max - min)) as f32 * (height - 4.),
            )
        };
        for y in [0., 1.] {
            p.line(xy((0., y)), xy((1., y)), 1., guide);
        }
        p.line(xy((0., 0.)), xy((1., 1.)), 1., guide);
        for segment in points.windows(2) {
            p.line(xy(segment[0]), xy(segment[1]), 2., line);
        }
    });
}

fn edit_handle(ui: &mut Ui<'_>, title: &str, handle: &mut Handle) {
    ui.row().w_fill().gap(6).children(|ui| {
        ui.text(tr(ui, title));
        let mode = match handle.kind {
            Kind::Linear => "Linear",
            Kind::Bezier => "Bezier",
        };
        if ui.button(tr(ui, mode)).response().clicked() {
            *handle = match handle.kind {
                Kind::Linear => Handle {
                    kind: Kind::Bezier,
                    ..Handle::LINEAR
                },
                Kind::Bezier => Handle::LINEAR,
            };
        }
    });
    if handle.kind == Kind::Bezier {
        ui.row().w_fill().gap(6).children(|ui| {
            ui.text(tr(ui, "Slope"));
            ui.number_input(&mut handle.slope, f64::MIN..=f64::MAX)
                .step(0.1)
                .decimals(4)
                .small()
                .w_fill();
        });
        ui.row().w_fill().gap(6).children(|ui| {
            ui.text(tr(ui, "Influence %"));
            ui.number_input(&mut handle.influence, 0.1..=100.)
                .step(1.)
                .decimals(3)
                .small()
                .w_fill();
        });
    }
}

#[derive(Default)]
pub struct Editor {
    draft: crate::editing::Draft,
    source: String,
    curve: Option<Curve>,
    pending: Preview,
    fine_tune: bool,
    status: String,
    clipboard: Option<Vec<Vec<f64>>>,
    paste: Option<ValuesPlan>,
    label_names: Option<Vec<Option<String>>>,
    label_names_tried: bool,
}

impl Editor {
    pub fn reuse(&mut self, curve: Curve, origin: Origin) {
        self.use_curve(curve, origin.title());
        self.draft.open(Some(origin));
        self.pending.start();
    }

    fn use_curve(&mut self, curve: Curve, source: String) {
        self.draft.open(None);
        let _ = self.pending.take();
        self.paste = None;
        self.source = source;
        self.curve = Some(curve);
        self.status = "Select a destination interval in AE.".into();
    }

    pub fn ui(&mut self, ui: &mut Ui<'_>, controls: &mut Controls<'_>) {
        if self.draft.reconcile(Slot::Easing) {
            if self.draft.failed {
                let _ = self.pending.take();
            } else if matches!(self.draft.origin, Some(Origin::Saved(..))) {
                self.source = Slot::Easing.title().into();
                // An active preview follows the completed save via controls.changed().
                // A cancelled preview stays closed until another explicit request.
            }
        }
        if self.draft.origin.as_ref().is_some_and(|p| !p.visible()) {
            ui.text(tr(
                ui,
                "This preset changed or was removed. Reopen it from Presets.",
            ))
            .w_fill();
            if ui.button(tr(ui, "Reset curve")).w_fill().clicked() {
                *self = Self::default();
            }
            return;
        }
        ui.text(tr(ui, "Easing · Adjacent keys on one numeric property"))
            .w_fill();
        self.draft.explain(ui, Slot::Easing);
        if let Err(error) = self.edit(ui, controls) {
            self.status = ty_plus_tiles::reason(error);
        }
        if !self.status.is_empty() {
            ui.text(tr(ui, &self.status)).w_fill();
        }
        #[cfg(all(not(test), feature = "e2e"))]
        self.observe();
    }

    #[cfg(all(not(test), feature = "e2e"))]
    fn observe(&self) {
        use serde_json::json;
        let preview = self.pending.plan().map(|plan| {
            json!({
                "comp": plan.target.comp.id,
                "layer": plan.target.layers.first(),
                "segments": plan.changes.segments.iter().map(|change| json!({
                    "before": change.before,
                    "outgoing": change.outgoing,
                    "incoming": change.incoming,
                })).collect::<Vec<_>>(),
                "relativeSamples": plan.definition.samples(),
            })
        });
        crate::probe::editing(
            "easing",
            json!({
                "source": self.source,
                "arguments": self.curve,
                "preview": preview,
                "status": self.status,
            }),
        );
    }

    fn edit(&mut self, ui: &mut Ui<'_>, controls: &mut Controls<'_>) -> Result<(), Failed> {
        let busy = controls.busy();
        if let Some(plan) = &self.paste {
            if controls.changed() {
                self.paste = None;
                self.status =
                    "The selected property or keys changed. Review the destination again.".into();
                return Ok(());
            }
            let (cancel, confirm) = review_values(ui, plan, busy)?;
            if cancel && !busy {
                self.paste = None;
                self.status = "Cancelled. Keys unchanged.".into();
            } else if confirm && !busy {
                let plan = self.paste.take().ok_or(Failed::Expired)?;
                controls.submit(plan, resolve_values, apply_values)?;
                self.status.clear();
            }
            return Ok(());
        }
        let (take, load) = ui.row().w_fill().gap(4).children(|ui| {
            (
                ui.button(tr(ui, "Capture curve"))
                    .small()
                    .ghost()
                    .w_fill()
                    .disabled(busy)
                    .clicked(),
                ui.button(tr(ui, "Use saved"))
                    .small()
                    .ghost()
                    .w_fill()
                    .disabled(busy)
                    .clicked(),
            )
        });
        if take {
            let _ = self.pending.take();
            let (curve, source) = controls.inspect(capture)?;
            self.use_curve(curve, source);
        } else if load {
            let _ = self.pending.take();
            self.reuse(
                controls.load::<Curve>()?,
                Origin::Saved(Slot::Easing, controls.settings()?.clone()),
            );
        }
        let (copy, paste) = ui.row().w_fill().gap(4).children(|ui| {
            (
                ui.button(tr(ui, "Copy values"))
                    .small()
                    .ghost()
                    .w_fill()
                    .disabled(busy)
                    .clicked(),
                ui.button(tr(ui, "Paste values"))
                    .small()
                    .ghost()
                    .w_fill()
                    .disabled(busy || self.clipboard.is_none())
                    .clicked(),
            )
        });
        if copy {
            self.clipboard = None;
            self.clipboard = Some(controls.inspect(capture_values)?.values);
            self.status = "Key values copied.".into();
        }
        if paste {
            if let Some(values) = self.clipboard.clone() {
                let _ = self.pending.take();
                self.paste = Some(controls.inspect(move |host| {
                    Ok(ValuesPlan {
                        target: host.target.clone(),
                        before: capture_values(host)?,
                        values,
                    })
                })?);
                self.status.clear();
                return Ok(());
            }
        }
        let Some(mut curve) = self.curve else {
            return Ok(());
        };
        ui.text(format!("Source · {}", self.source))
            .text_sm()
            .muted()
            .w_fill();
        let _ = transfer::shape(ui, &mut curve, busy);
        if ui
            .button(tr(ui, "Fine tune"))
            .small()
            .ghost()
            .disabled(busy)
            .clicked()
        {
            self.fine_tune = !self.fine_tune;
        }
        if self.fine_tune {
            ui.column().disabled(busy).children(|ui| {
                edit_handle(ui, "Outgoing", &mut curve.outgoing);
                edit_handle(ui, "Incoming", &mut curve.incoming);
            });
        }
        if Some(curve) != self.curve {
            self.curve = Some(curve);
            self.status = "Curve edited. Preview the target again.".into();
        }
        graph(ui, curve);
        if self.label_names.is_none() && !self.label_names_tried {
            self.label_names_tried = true;
            self.label_names = controls.inspect(label_names).ok();
        }
        if let Some(names) = &self.label_names {
            let mut options: Vec<(u8, String)> = vec![(0, tr(ui, "Keep AE labels").into())];
            for n in 1..=16u8 {
                let name = names
                    .get(usize::from(n - 1))
                    .and_then(|name| name.clone())
                    .unwrap_or_else(|| format!("Label {n}"));
                options.push((n, name));
            }
            let mut choice = curve.label.unwrap_or(0);
            ui.select(&mut choice, &options).w_fill().response();
            let label = (choice > 0).then_some(choice);
            if curve.label != label {
                curve.label = label;
                self.curve = Some(curve);
            }
        }
        let (save, inspect) = ui.row().w_fill().gap(4).children(|ui| {
            (
                ui.button(tr(ui, "Save curve"))
                    .small()
                    .ghost()
                    .w_fill()
                    .disabled(controls.busy())
                    .clicked(),
                ui.button(tr(ui, "Preview target"))
                    .small()
                    .primary()
                    .w_fill()
                    .disabled(busy)
                    .clicked(),
            )
        });
        if save {
            self.draft.save(controls, &curve)?;
            // Controls reports the worker result after the local write completes.
            self.status.clear();
        }
        if inspect {
            self.pending.start();
        }
        let refreshed = self.pending.update(curve, controls.changed(), || {
            controls.inspect(move |host| preview(host, curve))
        })?;
        if refreshed {
            self.status.clear();
        }
        if let Some([cancel, commit]) = self
            .pending
            .review(ui, controls.busy() || self.draft.failed)
        {
            if cancel.clicked() {
                let _ = self.pending.take();
                self.status = "Cancelled. Keys unchanged.".into();
            } else if commit.clicked() && !refreshed && !self.draft.failed {
                let plan = self.pending.take().ok_or(Failed::Expired)?;
                controls.submit_from(self.draft.origin.clone(), plan, resolve, apply)?;
                self.status.clear();
            }
        }
        Ok(())
    }
}
