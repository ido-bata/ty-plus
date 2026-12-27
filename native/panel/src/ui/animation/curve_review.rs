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
    let [target, outgoing, incoming] = summary(plan);
    ui.text(target).text_sm().muted().w_fill();
    if ui.available_width() >= 304. {
        ui.text(format!("{outgoing} · {incoming}"))
            .text_sm()
            .muted()
            .w_fill();
    } else {
        for line in [outgoing, incoming] {
            ui.text(line).text_sm().muted().w_fill();
        }
    }
    ui.text(tr(ui, "Only this interval · One Undo"))
        .text_sm()
        .muted()
        .w_fill();
    [
        ui.button(tr(ui, "Cancel"))
            .small()
            .ghost()
            .w_fill()
            .response(),
        ui.button(tr(ui, "Apply to two keys"))
            .small()
            .primary()
            .w_fill()
            .disabled(busy)
            .response(),
    ]
}
