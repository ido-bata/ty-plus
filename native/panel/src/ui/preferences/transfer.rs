//! Check a bounded time budget between directory entries and file chunks.
//! A blocked OS call must return before the worker can acknowledge cancellation.
use super::{tr, Shelf, Ui};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

const LIMIT: Duration = Duration::from_secs(90);

#[derive(Clone)]
pub(super) struct Transfer {
    start: Instant,
    cancel: Arc<AtomicBool>,
}

impl Transfer {
    pub(super) fn start() -> Self {
        Self {
            start: Instant::now(),
            cancel: Default::default(),
        }
    }

    pub(super) fn stopped(&self) -> Option<&'static str> {
        if self.cancel.load(Ordering::Acquire) {
            Some("Transfer cancelled. The open workspace did not change.")
        } else if self.start.elapsed() >= LIMIT {
            Some("Transfer timed out. Check the folder and retry on local storage.")
        } else {
            None
        }
    }
}

impl Shelf {
    /// This button stays outside the disabled workspace editor.
    pub fn transfer_status(&self, ui: &mut Ui<'_>) {
        let Some(transfer) = &self.transfer else {
            return;
        };
        if transfer.stopped().is_some() {
            ui.text(tr(ui, "Stopping after the current file operation…"))
                .w_fill();
        } else if ui.button(tr(ui, "Cancel transfer")).w_fill().clicked() {
            transfer.cancel.store(true, Ordering::Release);
            ui.waker().wake();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_stalled_scan_reaches_the_limit_without_sleeping() {
        let mut transfer = Transfer::start();
        assert!(transfer.stopped().is_none());
        transfer.start -= LIMIT;
        assert!(transfer.stopped().unwrap().contains("timed out"));
    }
}
