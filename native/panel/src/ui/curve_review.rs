use super::navigation::labels::tr;
use cpui::{Response, Ui};
use ty_plus_operations::{
    easing::{EasingPlan, Segment},
    selection::Selection,
};

pub fn interval(target: &Selection, segment: &Segment) -> String {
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

pub fn summary(plan: &EasingPlan) -> [String; 3] {
    let changes = &plan.changes;
    [
        format!("Target · {}", interval(&plan.target, &changes.before)),
        format!(
            "Speed out {:.4} → {:.4}",
            changes.before.first.outgoing.speed, changes.outgoing.speed
        ),
        format!(
            "Speed in {:.4} → {:.4}",
            changes.before.last.incoming.speed, changes.incoming.speed
        ),
    ]
}

pub fn confirm(ui: &mut Ui<'_>, plan: &EasingPlan, busy: bool) -> [Response; 2] {
    for line in summary(plan) {
        ui.text(line).w_fill();
    }
    ui.text(tr(ui, "Only this interval · One Undo")).w_fill();
    [
        ui.button(tr(ui, "Cancel")).w_fill().response(),
        ui.button(tr(ui, "Apply to two keys"))
            .primary()
            .w_fill()
            .disabled(busy)
            .response(),
    ]
}
