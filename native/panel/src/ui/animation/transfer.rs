//! Curve editing stays local. Only destination changes require a new host read.
use super::curve_review;
use cpui::{Response, Ui};
use ty_plus_operations::easing::{Curve, EasingPlan, Handle, Kind, Side};
use ty_plus_tiles::Failed;

pub fn shape(ui: &mut Ui<'_>, curve: &mut Curve, busy: bool) -> [Response; 2] {
    ui.row().w_fill().gap(4).children(|ui| {
        let reverse = ui
            .button("Reverse curve")
            .small()
            .ghost()
            .disabled(busy)
            .w_fill()
            .response();
        if reverse.clicked() {
            // (x, y) -> (1 - x, 1 - y) exchanges the two normalized handles.
            std::mem::swap(&mut curve.outgoing, &mut curve.incoming);
        }
        let ease = ui
            .button("Ease both ends")
            .small()
            .ghost()
            .disabled(busy)
            .w_fill()
            .response();
        if ease.clicked() {
            let handle = Handle {
                kind: Kind::Bezier,
                slope: 0.,
                ..Handle::LINEAR
            };
            *curve = Curve {
                outgoing: handle,
                incoming: handle,
                label: curve.label,
            };
        }
        [reverse, ease]
    })
}

fn interpolation(side: Side) -> String {
    match side.kind {
        Kind::Linear => "Linear".to_owned(),
        Kind::Bezier => format!("Bezier {:.2}%", side.influence),
    }
}

pub fn handles(plan: &EasingPlan) -> Vec<String> {
    let mut lines = Vec::new();
    let many = plan.changes.segments.len() > 1;
    for (index, change) in plan.changes.segments.iter().enumerate() {
        if many {
            lines.push(format!(
                "Interval {} · Keys {}–{}",
                index + 1,
                change.before.first.index,
                change.before.last.index
            ));
        }
        lines.push(format!(
            "Out · {} → {}",
            interpolation(change.before.first.outgoing),
            interpolation(change.outgoing)
        ));
        lines.push(format!(
            "In · {} → {}",
            interpolation(change.before.last.incoming),
            interpolation(change.incoming)
        ));
    }
    lines.push(
        if many {
            "Every interval's inner sides change. Times and values stay in place."
        } else {
            "Only the two inner sides change. Times and values stay in place."
        }
        .into(),
    );
    lines
}

#[derive(Default)]
pub struct Preview {
    plan: Option<EasingPlan>,
    follow: bool,
    read_next: bool,
    revision: u64,
}

impl Preview {
    pub fn start(&mut self) {
        self.plan = None;
        self.follow = true;
        self.read_next = true;
    }

    pub fn take(&mut self) -> Option<EasingPlan> {
        self.follow = false;
        self.read_next = false;
        self.plan.take()
    }

    pub fn plan(&self) -> Option<&EasingPlan> {
        self.plan.as_ref()
    }

    /// Invalidate the old approval before reading, including when the read fails.
    pub fn update(
        &mut self,
        curve: Curve,
        changed: bool,
        read: impl FnOnce() -> Result<EasingPlan, Failed>,
    ) -> Result<bool, Failed> {
        if self.follow && (self.read_next || changed) {
            self.read_next = false;
            self.plan = None;
            self.revision = self.revision.wrapping_add(1);
            self.plan = Some(read()?);
            return Ok(true);
        }
        if self.plan().is_some_and(|plan| plan.definition != curve) {
            let old = self.plan.take().ok_or(Failed::Expired)?;
            self.revision = self.revision.wrapping_add(1);
            let befores = old
                .changes
                .segments
                .iter()
                .map(|change| change.before.clone())
                .collect();
            self.plan = Some(
                curve
                    .preview(old.target, befores)
                    .map_err(|message| Failed::Unchanged(message.into()))?,
            );
            return Ok(true);
        }
        Ok(false)
    }

    pub fn review(&self, ui: &mut Ui<'_>, busy: bool) -> Option<[Response; 2]> {
        let plan = self.plan()?;
        for line in handles(plan) {
            ui.text(line).text_sm().muted().w_fill();
        }
        Some(ui.key(self.revision, |ui| curve_review::confirm(ui, plan, busy)))
    }
}
