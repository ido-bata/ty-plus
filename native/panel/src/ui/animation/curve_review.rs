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

pub fn summary(plan: &EasingPlan) -> Vec<String> {
    let changes = &plan.changes;
    let mut lines = vec![format!(
        "Target · {}",
        interval(&plan.target, &changes.segments[0].before)
    )];
    let many = changes.segments.len() > 1;
    if many {
        lines.push(format!("Intervals · {}", changes.segments.len()));
        if let Some(change) = changes.segments.last() {
            let last = &change.before.last;
            lines.push(format!(
                "Through key {} · {:.3} s · {}",
                last.index, last.time, last.value
            ));
        }
    }
    if let Some(label) = changes.label {
        lines.push(format!(
            "AE label {label} · {} keys",
            changes.segments.len() + 1
        ));
    }
    for (index, change) in changes.segments.iter().enumerate() {
        let prefix = if many {
            format!("Interval {} · ", index + 1)
        } else {
            String::new()
        };
        lines.push(format!(
            "{prefix}Speed out {:.4} → {:.4}",
            change.before.first.outgoing.speed, change.outgoing.speed
        ));
        lines.push(format!(
            "{prefix}Speed in {:.4} → {:.4}",
            change.before.last.incoming.speed, change.incoming.speed
        ));
    }
    lines
}

pub fn confirm(ui: &mut Ui<'_>, plan: &EasingPlan, busy: bool) -> [Response; 2] {
    let many = plan.changes.segments.len() > 1;
    for line in summary(plan) {
        ui.text(line).text_sm().muted().w_fill();
    }
    ui.text(tr(
        ui,
        if many {
            "Every selected interval · One Undo"
        } else {
            "Only this interval · One Undo"
        },
    ))
    .text_sm()
    .muted()
    .w_fill();
    [
        ui.button(tr(ui, "Cancel"))
            .small()
            .ghost()
            .w_fill()
            .response(),
        ui.button(tr(
            ui,
            if many {
                "Apply to intervals"
            } else {
                "Apply to two keys"
            },
        ))
        .small()
        .primary()
        .w_fill()
        .disabled(busy)
        .response(),
    ]
}
