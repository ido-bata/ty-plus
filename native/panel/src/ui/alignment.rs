//! AE supplies layer identity and timing. The bridge only supplies missing
//! stretch checks, slide/trim setters and a read-back in the same dispatch.
pub(super) mod arrange;
mod spatial;

use self::arrange::Mode;
use super::navigation::{self, labels::tr};
use crate::editing::{unchanged, Controls, Failed, Host};
#[cfg(test)]
use crate::fixture::{alignment_snapshot as snapshot, timing_apply as apply};
#[cfg(not(test))]
use crate::generated::scripts::{self, TsLayerTiming};
#[cfg(not(test))]
use aepic_core::script::ScriptContext;
#[cfg(not(test))]
use ty_plus_operations::alignment::{frames, Snapshot, Span};
use ty_plus_operations::alignment::{Alignment, AlignmentPlan};
use ty_plus_tiles::reason;

#[cfg(not(test))]
fn snapshot(host: &Host<'_>) -> Result<Snapshot, Failed> {
    let unavailable = |_| unchanged("Cannot read the selected layer timing.");
    let fps = host.comp.fps(host.ctx).map_err(unavailable)?;
    let duration =
        frames(host.comp.duration_secs(host.ctx).map_err(unavailable)?, fps).map_err(unchanged)?;
    let mut layers = Vec::new();
    for (&id, layer) in &host.layers {
        let index = u32::try_from(layer.index(host.ctx).map_err(unavailable)?)
            .map_err(|_| Failed::NoTarget)?;
        if layer.locked(host.ctx).map_err(unavailable)? {
            return Err(unchanged("Unlock all selected layers before aligning."));
        }
        if !scripts::can_align_time(
            &ScriptContext::new(host.ae),
            host.target.comp.id.into(),
            id.into(),
            index.into(),
        )
        .unwrap_or(false)
        {
            return Err(unchanged(
                "Check the selection. Only 100% stretch is supported.",
            ));
        }
        let start = layer.in_point_secs(host.ctx).map_err(unavailable)?;
        let end = start + layer.duration_secs(host.ctx).map_err(unavailable)?;
        layers.push(Span {
            id,
            index,
            start: frames(start, fps).map_err(unchanged)?,
            end: frames(end, fps).map_err(unchanged)?,
        });
    }
    Ok(Snapshot {
        selection: host.target.clone(),
        fps,
        duration,
        layers,
    })
}

fn resolve(host: &Host<'_>, shown: &AlignmentPlan) -> Result<AlignmentPlan, Failed> {
    shown.definition.plan(&snapshot(host)?).map_err(unchanged)
}

#[cfg(not(test))]
fn apply(host: &Host<'_>, plan: AlignmentPlan) -> Result<String, Failed> {
    let comp = plan.target.comp.id.into();
    let fps = plan.changes.fps;
    let edits = plan
        .changes
        .edits
        .iter()
        .map(|e| TsLayerTiming {
            id: e.before.id.into(),
            index: e.before.index.into(),
            start: f64::from(e.before.start) / fps,
            end: f64::from(e.before.end) / fps,
            next: f64::from(e.after.start) / fps,
            until: f64::from(e.after.end) / fps,
        })
        .collect();
    let trim = plan.definition == Alignment::TrimShortest;
    let reply = host.ctx.with_undo_group("Ty Plus Align Time", move |ctx| {
        ctx.call(move |ae| {
            Ok(scripts::align_time(
                &ScriptContext::new(ae),
                comp,
                edits,
                trim,
            ))
        })
    });
    match reply.ok().and_then(Result::ok).as_deref() {
        Some("applied") => Ok(if trim {
            "Trimmed the OUT points."
        } else {
            "Moved the layers without trimming."
        }
        .into()),
        Some("changed") => Err(Failed::Changed),
        Some("partial") => Err(Failed::Partial("Check layer times or Undo in AE.".into())),
        _ => Err(Failed::Unknown(
            "Check the affected layers and Undo history.".into(),
        )),
    }
}

const MODES: [(Alignment, &str); 5] = [
    (Alignment::EarliestIn, "Slide to first IN"),
    (Alignment::LatestOut, "Slide to last OUT"),
    (Alignment::SpaceIn, "Space IN points evenly"),
    (Alignment::SpaceOut, "Space OUT points evenly"),
    (Alignment::TrimShortest, "Trim to shortest duration"),
];

fn reference(plan: &AlignmentPlan) -> String {
    let head = plan.changes.edits[0].after;
    match plan.definition {
        Alignment::EarliestIn => format!("First IN · {} f", head.start),
        Alignment::LatestOut => format!("Last OUT · {} f", head.end),
        Alignment::TrimShortest => format!("Shortest duration · {} f", head.end - head.start),
        mode => {
            let (first, last) = plan
                .changes
                .edits
                .iter()
                .map(|e| {
                    if mode == Alignment::SpaceIn {
                        e.after.start
                    } else {
                        e.after.end
                    }
                })
                .fold((i32::MAX, i32::MIN), |(a, b), frame| {
                    (a.min(frame), b.max(frame))
                });
            let steps = plan.changes.edits.len() - 1;
            format!(
                "{first}–{last} f · {} f apart",
                (last - first) as usize / steps
            )
        }
    }
}

#[derive(Default)]
pub struct Editor {
    mode: Mode,
    geometry: spatial::Editor,
    selected: usize,
    revision: u64,
    plans: Vec<Result<AlignmentPlan, String>>,
    status: String,
}

impl Editor {
    pub fn open(&mut self, mode: Mode) {
        self.mode = mode;
        self.geometry.invalidate();
        self.plans.clear();
        self.status.clear();
    }

    pub fn ui(
        &mut self,
        ui: &mut cpui::Ui<'_>,
        controls: &mut Controls<'_>,
        gestures: Option<ty_plus_tiles::preferences::Preferences>,
    ) {
        let mut requested = self.mode;
        let _ = arrange::tabs(ui, &mut requested);
        if requested != self.mode {
            self.open(requested);
        }
        if self.mode != Mode::Time {
            return ui.key(self.mode, |ui| {
                self.geometry.ui(ui, controls, self.mode, gestures)
            });
        }
        ui.heading(tr(ui, "Align time")).w_fill();
        let refresh = ui.button(tr(ui, "Refresh timing")).w_fill().clicked()
            || controls.changed()
            || self.plans.is_empty();
        if refresh {
            self.revision = self.revision.wrapping_add(1);
            let current = controls.inspect(snapshot).map_err(reason);
            self.plans = MODES
                .iter()
                .map(|(mode, _)| match &current {
                    Ok(value) => mode.plan(value).map_err(String::from),
                    Err(error) => Err(error.clone()),
                })
                .collect();
            self.status.clear();
        }
        for (index, (_, title)) in MODES.iter().enumerate() {
            let button = ui
                .button(tr(ui, title))
                .w_fill()
                .disabled(self.plans[index].is_err());
            let button = if self.selected == index {
                button.primary()
            } else {
                button
            };
            if button.clicked() {
                self.selected = index;
                self.status.clear();
            }
        }
        let plan = match &self.plans[self.selected] {
            Ok(plan) => plan,
            Err(error) => {
                ui.text(tr(ui, error)).w_fill();
                return;
            }
        };
        let trim = plan.definition == Alignment::TrimShortest;
        ui.text(reference(plan)).w_fill();
        ui.text(tr(
            ui,
            if trim {
                "Shorten OUT only. IN and key times stay fixed."
            } else {
                "Slide entire layers with their keys. Keep duration."
            },
        ))
        .w_fill();
        for edit in &plan.changes.edits {
            let (a, b) = (edit.before, edit.after);
            let delta = if trim {
                b.end - a.end
            } else {
                b.start - a.start
            };
            ui.text(format!(
                "Layer {} · {delta:+} f\n{}–{} → {}–{} f",
                a.index + 1,
                a.start,
                a.end,
                b.start,
                b.end
            ))
            .w_fill();
        }
        if !self.status.is_empty() {
            ui.text(&self.status).w_fill();
        }
        if ui.key((self.revision, self.selected), |ui| {
            ui.button(tr(ui, "Apply timing"))
                .primary()
                .w_fill()
                .disabled(controls.busy())
                .clicked()
        }) {
            if refresh {
                self.status = "Review the updated timing before applying.".into();
                return;
            }
            self.status = controls
                .submit(plan.clone(), resolve, apply)
                .err()
                .map(reason)
                .unwrap_or_default();
        }
    }
}
