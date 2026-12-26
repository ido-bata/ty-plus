//! Source and destination are separate selections. Only Apply opens an undo group.
use crate::{
    editing::{unchanged, Controls, Failed, Host},
    generated::scripts,
};
use aepic_core::script::ScriptContext;
use cpui::{Sizing, Ui};
use ty_plus_operations::{
    easing::{Curve, EasingPlan, Handle, Kind, Segment},
    selection::Selection,
};

fn single_layer(selection: &Selection) -> Result<u32, Failed> {
    if selection.layers.len() != 1 {
        return Err(unchanged("Select two adjacent keys on one layer."));
    }
    selection.layers.first().copied().ok_or(Failed::NoTarget)
}

// aepic generates its own typed serde structs. Decode into the domain's closed
// interpolation enum and fixed-size sample array before using any AE input.
fn bridge<T: serde::Serialize, U: serde::de::DeserializeOwned>(value: T) -> Result<U, Failed> {
    serde_json::to_value(value)
        .and_then(serde_json::from_value)
        .map_err(|_| unchanged("Cannot represent this AE interval."))
}

fn read(host: &Host<'_>) -> Result<Segment, Failed> {
    let reply = scripts::read_easing(
        &ScriptContext::new(host.ae),
        host.target.comp.id.into(),
        single_layer(&host.target)?.into(),
    )
    .map_err(|_| unchanged("AE could not read the selected keys."))?;
    bridge(reply.segment.ok_or(Failed::Unchanged(reply.reason))?)
}

fn interval(target: &Selection, segment: &Segment) -> String {
    let a = &segment.first;
    let b = &segment.last;
    format!(
        "Comp ID {} · Layer ID {} · {}\nKeys {}–{} · {:.3}–{:.3} s · {} → {}",
        target.comp.id,
        target.layers.first().copied().unwrap_or_default(),
        segment.stream,
        a.index,
        b.index,
        a.time,
        b.time,
        a.value,
        b.value
    )
}

fn capture(host: &Host<'_>) -> Result<(Curve, String), Failed> {
    let segment = read(host)?;
    let curve = segment.capture().map_err(unchanged)?;
    Ok((curve, interval(&host.target, &segment)))
}

fn preview(host: &Host<'_>, curve: Curve) -> Result<EasingPlan, Failed> {
    curve
        .preview(host.target.clone(), read(host)?)
        .map_err(unchanged)
}

fn resolve(host: &Host<'_>, plan: &EasingPlan) -> Result<EasingPlan, Failed> {
    preview(host, plan.definition)
}

fn apply(host: &Host<'_>, plan: EasingPlan) -> Result<String, Failed> {
    let comp = plan.target.comp.id.into();
    let layer = single_layer(&plan.target)?.into();
    let before = bridge(plan.changes.before)?;
    let outgoing = bridge(plan.changes.outgoing)?;
    let incoming = bridge(plan.changes.incoming)?;
    let samples = plan.definition.samples().to_vec();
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

fn graph(ui: &mut Ui<'_>, curve: Curve) {
    ui.canvas(Sizing::FILL, 76).paint(|p| {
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
        ui.text(title);
        let mode = match handle.kind {
            Kind::Linear => "Linear",
            Kind::Bezier => "Bezier",
        };
        if ui.button(mode).response().clicked() {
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
            ui.text("Slope");
            ui.number_input(&mut handle.slope, f64::MIN..=f64::MAX)
                .step(0.1)
                .decimals(4)
                .small()
                .w_fill();
        });
        ui.row().w_fill().gap(6).children(|ui| {
            ui.text("Influence %");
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
    pub binding: Option<ty_plus_tiles::library::Recipe>,
    source: String,
    curve: Option<Curve>,
    pending: Option<EasingPlan>,
    status: String,
}

impl Editor {
    pub fn use_curve(&mut self, curve: Curve, source: String) {
        self.binding = None;
        self.pending = None;
        self.source = source;
        self.curve = Some(curve);
        self.status = "Select a destination interval in AE.".into();
    }

    pub fn ui(&mut self, ui: &mut Ui<'_>, controls: &mut Controls<'_>) {
        if self.binding.as_ref().is_some_and(|p| !p.visible()) {
            ui.text("This preset changed or was removed. Reopen it from Presets.")
                .w_fill();
            if ui.button("Reset curve").w_fill().clicked() {
                *self = Self::default();
            }
            return;
        }
        if controls.changed() && self.pending.take().is_some() {
            self.status = "Preview the target again before applying.".into();
        }
        ui.text("Easing · Two adjacent keys on one numeric property")
            .w_fill();
        if let Err(error) = self.edit(ui, controls) {
            self.pending = None;
            self.status = ty_plus_tiles::reason(error);
        }
        if !self.status.is_empty() {
            ui.text(&self.status).w_fill();
        }
        #[cfg(feature = "e2e")]
        self.observe();
    }

    #[cfg(feature = "e2e")]
    fn observe(&self) {
        use serde_json::json;
        let preview = self.pending.as_ref().map(|plan| {
            json!({
                "comp": plan.target.comp.id,
                "layer": plan.target.layers.first(),
                "before": plan.changes.before,
                "outgoing": plan.changes.outgoing,
                "incoming": plan.changes.incoming,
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
        let (take, load) = ui.row().w_fill().gap(6).children(|ui| {
            (
                ui.button("Capture curve").w_fill().clicked(),
                ui.button("Use saved").w_fill().clicked(),
            )
        });
        if take || load {
            self.pending = None;
            let (curve, source) = if take {
                controls.inspect(capture)?
            } else {
                (controls.load::<Curve>()?, "Saved curve".to_owned())
            };
            self.use_curve(curve, source);
        }
        let Some(mut curve) = self.curve else {
            return Ok(());
        };
        ui.text(format!("Source · {}", self.source)).w_fill();
        graph(ui, curve);
        edit_handle(ui, "Outgoing", &mut curve.outgoing);
        edit_handle(ui, "Incoming", &mut curve.incoming);
        if Some(curve) != self.curve {
            self.curve = Some(curve);
            self.pending = None;
            self.status = "Curve edited. Preview the target again.".into();
        }
        let (save, inspect) = ui.row().w_fill().gap(6).children(|ui| {
            (
                ui.button("Save curve")
                    .w_fill()
                    .disabled(controls.busy())
                    .clicked(),
                ui.button("Preview target").w_fill().clicked(),
            )
        });
        if save {
            controls.save(&curve)?;
            // Controls reports the worker result after the local write completes.
            self.status.clear();
        }
        if inspect {
            self.pending = Some(controls.inspect(move |host| preview(host, curve))?);
            self.status.clear();
        }
        if let Some(plan) = &self.pending {
            let changes = &plan.changes;
            ui.text(format!(
                "Target · {}",
                interval(&plan.target, &changes.before)
            ))
            .w_fill();
            ui.text(format!(
                "Speed out {:.4} → {:.4} · in {:.4} → {:.4}",
                changes.before.first.outgoing.speed,
                changes.outgoing.speed,
                changes.before.last.incoming.speed,
                changes.incoming.speed
            ))
            .w_fill();
            let (cancel, commit) = ui.row().w_fill().gap(6).children(|ui| {
                (
                    ui.button("Cancel").clicked(),
                    ui.button("Apply to two keys")
                        .primary()
                        .w_fill()
                        .disabled(controls.busy())
                        .clicked(),
                )
            });
            if cancel {
                self.pending = None;
                self.status = "Cancelled. Keys unchanged.".into();
            } else if commit {
                let plan = self.pending.take().ok_or(Failed::Expired)?;
                controls.submit_from(self.binding.clone(), plan, resolve, apply)?;
                self.status.clear();
            }
        }
        Ok(())
    }
}
