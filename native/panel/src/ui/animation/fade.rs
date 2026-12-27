//! The panel and the portable CPUI driver use these exact controls and operation plans.
use super::navigation::labels::tr;
use cpui::{Response, Ui};
use ty_plus_operations::motion::{Motion, MotionPlan, Order};

pub fn saved(ui: &mut Ui<'_>, available: bool, busy: bool) -> [Response; 2] {
    ui.row().w_fill().gap(4).children(|ui| {
        [
            ui.button(tr(ui, "Use saved"))
                .small()
                .ghost()
                .w_fill()
                .disabled(!available || busy)
                .response(),
            ui.button(tr(ui, "Save fade"))
                .small()
                .ghost()
                .w_fill()
                .disabled(busy)
                .response(),
        ]
    })
}

pub fn parameters(ui: &mut Ui<'_>, motion: &mut Motion) -> Response {
    ui.row().w_fill().gap(6).children(|ui| {
        ui.text(tr(ui, "Interval (f)"));
        ui.number_input(&mut motion.interval, 0..=u32::MAX)
            .small()
            .w_fill();
    });
    ui.row().w_fill().gap(6).children(|ui| {
        ui.text(tr(ui, "Duration (f)"));
        ui.number_input(&mut motion.duration, 1..=u32::MAX)
            .small()
            .w_fill();
    });
    let mut reversed = motion.order == Order::BottomFirst;
    let toggle = ui
        .checkbox(&mut reversed, tr(ui, "Bottom layer first"))
        .response();
    motion.order = if reversed {
        Order::BottomFirst
    } else {
        Order::TopFirst
    };
    toggle
}

pub fn summary(preview: &Result<MotionPlan, String>) -> Vec<String> {
    let plan = match preview {
        Ok(plan) => plan,
        Err(reason) => return vec![reason.clone()],
    };
    let fps = plan.changes.fps;
    let mut rows = vec![format!("Comp ID {} · {fps:.3} fps", plan.target.comp.id)];
    for fade in &plan.changes.fades {
        rows.push(format!(
            "#{}   {:.2}–{:.2} f · 0 → {:.2}%",
            u64::from(fade.index) + 1,
            fade.start * fps,
            fade.end * fps,
            fade.opacity
        ));
    }
    rows.push("Two linear opacity keys per layer · One Undo".into());
    rows
}

pub fn review(ui: &mut Ui<'_>, preview: &Result<MotionPlan, String>, busy: bool) -> Response {
    let lines = summary(preview);
    for line in &lines {
        ui.text(tr(ui, line)).text_sm().muted().w_fill();
    }
    // A press belongs to the displayed change and all of its target IDs.
    // The dispatcher checks the full precision plan again before writing.
    let target = preview.as_ref().ok().map(|plan| {
        (
            &plan.target.comp.project,
            plan.target.comp.id,
            &plan.target.layers,
        )
    });
    ui.key((target, &lines), |ui| {
        ui.button(tr(ui, "Apply fade"))
            .small()
            .primary()
            .w_fill()
            .disabled(busy || preview.is_err())
            .response()
    })
}
