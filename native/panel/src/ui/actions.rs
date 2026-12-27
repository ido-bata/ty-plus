//! Explicit, single-purpose confirmations. Text input never doubles as approval.
use cpui::{Response, Ui};

pub fn download(ui: &mut Ui<'_>, package: bool, saved: bool) -> Response {
    let label = if package {
        "Confirm package install"
    } else if saved {
        "Confirm registration"
    } else {
        "Download and register"
    };
    ui.button(label).small().primary().w_fill().response()
}

pub fn place(ui: &mut Ui<'_>, destination: u8) -> Response {
    ui.button(format!("Place on panel {destination}"))
        .small()
        .primary()
        .w_fill()
        .response()
}

pub fn removal(ui: &mut Ui<'_>, title: &str) -> [Response; 2] {
    ui.text(format!(
        "Remove {title} from all panels and groups? Original files stay on disk."
    ))
    .w_fill();
    // A translated title must never crowd the cancellation target off a narrow dock.
    [
        ui.button("Cancel").w_fill().response(),
        ui.button("Remove registration").w_fill().response(),
    ]
}
