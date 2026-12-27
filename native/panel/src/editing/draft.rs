//! A slot write can advance the storage version of exactly one editor.
//! The draft itself stays on the UI thread, including edits made during I/O.
use super::{unchanged, Completion, Controls, Failed};
use std::sync::mpsc::{channel, Receiver, TryRecvError};
use ty_plus_operations::Definition;
use ty_plus_tiles::{
    reuse::{Origin, Slot},
    settings::Settings,
};

#[derive(Default)]
pub struct Draft {
    pub origin: Option<Origin>,
    pending: Option<Receiver<Settings>>,
    pub failed: bool,
}

impl Draft {
    pub fn open(&mut self, origin: Option<Origin>) {
        *self = Self {
            origin,
            ..Self::default()
        };
    }

    pub fn save<D: Definition>(
        &mut self,
        controls: &mut Controls<'_>,
        definition: &D,
    ) -> Result<(), Failed> {
        // A synchronous refusal invalidates the displayed confirmation just like
        // a failed write. Only an acknowledged save or an explicit reopen clears it.
        self.failed = true;
        let settings = controls.settings()?.clone();
        if let Some(Origin::Saved(slot, opened)) = &self.origin {
            if slot.kind() != D::OPERATION || !opened.matches_slot(&settings, D::OPERATION)? {
                return Err(unchanged("Saved settings changed. Reload before saving."));
            }
        }
        if let Some(previous) = settings.get(D::OPERATION)? {
            D::load(previous).map_err(unchanged)?;
        }
        let bytes = definition.save().map_err(unchanged)?;
        let lease = controls.lease.clone();
        let (reply, pending) = channel();
        controls.schedule(false, move || {
            let current = settings.replace(D::OPERATION, &bytes, || lease.active())?;
            Ok(Completion::Saved(current, reply))
        })?;
        self.failed = false;
        self.pending = Some(pending);
        Ok(())
    }

    /// Only the successful session poll owns the sender. Opening a different
    /// source drops the receiver and cannot inherit that acknowledgement.
    pub fn reconcile(&mut self, slot: Slot) -> bool {
        let Some(pending) = &self.pending else {
            return false;
        };
        match pending.try_recv() {
            Err(TryRecvError::Empty) => return false,
            Err(TryRecvError::Disconnected) => self.failed = true,
            Ok(saved) => {
                self.failed = false;
                if !matches!(self.origin, Some(Origin::Named(_))) {
                    self.origin = Some(Origin::Saved(slot, saved));
                }
            }
        }
        self.pending = None;
        true
    }

    pub fn explain(&self, ui: &mut cpui::Ui<'_>, slot: Slot) {
        if matches!(self.origin, Some(Origin::Named(_))) {
            ui.text(format!(
                "Save replaces {} only. The named operation stays unchanged.",
                slot.title()
            ))
            .text_sm()
            .muted()
            .w_fill();
        }
        if self.failed {
            ui.text(
                "Save not confirmed. Retry saving or reopen the saved settings before applying.",
            )
            .w_fill();
        }
    }
}
