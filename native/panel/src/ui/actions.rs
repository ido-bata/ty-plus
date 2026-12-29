//! Explicit, single-purpose confirmations. Text input never doubles as approval.
#[path = "preferences/labels.rs"]
#[allow(clippy::duplicate_mod)]
mod labels;

use cpui::{Locale, Response, Ui};
use labels::tr;

pub fn download(ui: &mut Ui<'_>, package: bool, saved: bool) -> Response {
    let label = if package {
        "Confirm package install"
    } else if saved {
        "Confirm registration"
    } else {
        "Download and register"
    };
    ui.button(tr(ui, label))
        .small()
        .primary()
        .w_fill()
        .response()
}

pub fn migration(ui: &mut Ui<'_>, details: &str) -> [Response; 2] {
    ui.text(details).text_sm().w_fill();
    [
        ui.button("Cancel").w_fill().response(),
        ui.button("Keep old and install new").w_fill().response(),
    ]
}

pub fn place(ui: &mut Ui<'_>, destination: u8) -> Response {
    let label = if ui.locale() == Locale::ja() {
        format!("パネル {destination} に配置")
    } else {
        format!("Place on panel {destination}")
    };
    ui.button(label).small().primary().w_fill().response()
}

pub fn removal(ui: &mut Ui<'_>, title: &str) -> [Response; 2] {
    let question = if ui.locale() == Locale::ja() {
        format!("「{title}」をすべてのパネルとグループから削除しますか？元のファイルは残ります。")
    } else {
        format!("Remove {title} from all panels and groups? Original files stay on disk.")
    };
    ui.text(question).text_sm().w_fill();
    // A translated title must never crowd the cancellation target off a narrow dock.
    [
        ui.button(tr(ui, "Cancel")).small().w_fill().response(),
        ui.button(tr(ui, "Remove registration"))
            .small()
            .w_fill()
            .response(),
    ]
}

pub fn deletion(ui: &mut Ui<'_>, title: &str) -> [Response; 2] {
    let question = if ui.locale() == Locale::ja() {
        format!("「{title}」をすべてのパネルとグループから外し、管理下の原本を削除します。元に戻せません。")
    } else {
        format!("Remove {title} from all panels and groups and delete the managed original? This cannot be undone.")
    };
    ui.text(question).text_sm().w_fill();
    [
        ui.button(tr(ui, "Cancel")).small().w_fill().response(),
        ui.button(tr(ui, "Delete original"))
            .small()
            .w_fill()
            .response(),
    ]
}
