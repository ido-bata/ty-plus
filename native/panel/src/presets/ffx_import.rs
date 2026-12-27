//! A selected path is only a draft. Only a reviewed file can be registered.
use super::{Action, Editor};
use cpui::{FileDialog, FileDialogOutcome, Ui};
use std::sync::atomic::{AtomicU64, Ordering};
use ty_plus_tiles::library::AnimationImport;

#[derive(Default)]
pub(super) struct Import {
    path: String,
    picker: Option<u64>,
    pub review: Option<AnimationImport>,
}

impl Import {
    pub fn dismiss(&mut self) {
        self.picker = None;
        self.review = None;
    }
}

impl Editor {
    pub(super) fn import_ffx(&mut self, ui: &mut Ui<'_>) -> Option<Action> {
        if let Some(result) = self
            .import
            .picker
            .and_then(|id| ui.file_dialog_outcome(("ffx", id)))
        {
            self.import.dismiss();
            self.status = match result {
                FileDialogOutcome::Chosen([path]) if path.to_str().is_some() => {
                    self.import.path = path.display().to_string();
                    return Some(Action::ReviewAnimation(path.clone()));
                }
                FileDialogOutcome::Cancelled => "Selection cancelled. No changes.".into(),
                FileDialogOutcome::Unavailable => {
                    "File picker unavailable. Enter the full path below.".into()
                }
                _ => "Choose one local .ffx file with a readable name.".into(),
            };
        }
        ui.heading("Import .ffx").w_fill();
        if let Some(review) = &self.import.review {
            ui.text(format!("{} · {} bytes", review.title(), review.size()))
                .w_fill();
            ui.text(review.source().display().to_string())
                .text_sm()
                .w_fill();
            ui.text("Keep the original and register a workspace copy. An existing copy will be reused. Nothing is placed or applied.").w_fill();
            if ui.button("Copy and register").primary().w_fill().clicked() {
                return self.import.review.take().map(Action::CopyAnimation);
            }
            if ui.button("Cancel").w_fill().clicked() {
                self.import.dismiss();
                self.status = "Cancelled. No changes.".into();
            }
        } else {
            ui.text("Choose a trusted After Effects animation preset or enter its full path.")
                .w_fill();
        }
        if ui.button("Choose .ffx…").w_fill().clicked() {
            // A late response from a dismissed editor must never select a new file.
            static NEXT: AtomicU64 = AtomicU64::new(1);
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            self.import.review = None;
            self.import.picker = Some(id);
            self.status = "Choose a file or enter its path below.".into();
            ui.show_file_dialog(
                ("ffx", id),
                FileDialog::open_file()
                    .title("Choose an animation preset")
                    .filter("After Effects preset", &["ffx", "FFX"]),
            );
            return None;
        }
        if self.import.review.is_none() {
            if ui
                .text_input(&mut self.import.path)
                .placeholder("Full path to .ffx")
                .w_fill()
                .response()
                .changed()
            {
                self.import.picker = None;
                self.status.clear();
            }
            let path = self.import.path.trim();
            if ui
                .button("Review file")
                .primary()
                .disabled(path.is_empty())
                .w_fill()
                .clicked()
            {
                self.import.picker = None;
                return Some(Action::ReviewAnimation(path.into()));
            }
        }
        None
    }
}
