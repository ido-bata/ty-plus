//! One request is valid for one operation on one snapshot of its inputs.
#![forbid(unsafe_code)]

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Weak,
};

pub mod catalog;
mod confirmation;
pub use confirmation::{Action, Approval, Asset, Preset, SelectedLayers, Ticket};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failed {
    Hidden,
    Busy,
    Expired,
    WrongCommand,
    Changed,
    NoTarget,
    Unchanged(String),
    Partial(String),
    Unknown(String),
}

#[derive(Debug, Default)]
pub struct Panel {
    visible: bool,
    active: Weak<AtomicBool>,
    pending: Option<(Ticket, Request<Action>)>,
}

impl Panel {
    /// Call with false on hide, close or teardown, including while work is queued.
    pub fn set_visible(&mut self, visible: bool) {
        self.visible = visible;
        if !visible {
            self.cancel();
        }
    }

    /// Revoke the pending prompt or queued request. A started write cannot be undone here.
    pub fn cancel(&mut self) {
        if let Some(active) = self.active.upgrade() {
            // If dispatch already claimed the write, keep the slot busy until it returns.
            if active.swap(false, Ordering::AcqRel) {
                self.active = Weak::new();
            }
        }
        self.pending = None;
    }

    /// Bind a direct input (e.g. a double-click) without displaying a confirmation.
    pub fn begin<P>(&mut self, plan: P) -> Result<Request<P>, Failed> {
        if !self.visible {
            return Err(Failed::Hidden);
        }
        if self.active.upgrade().is_some() {
            return Err(Failed::Busy);
        }
        let active = Arc::new(AtomicBool::new(true));
        self.active = Arc::downgrade(&active);
        Ok(Request {
            plan,
            active: Some(active),
        })
    }
}

impl Drop for Panel {
    fn drop(&mut self) {
        self.cancel();
    }
}

/// P contains only owned data, including all fields that must match at execution.
/// Requests cannot be cloned. Dropping one releases its panel's slot.
#[derive(Debug)]
pub struct Request<P> {
    plan: P,
    active: Option<Arc<AtomicBool>>,
}

impl<P> Request<P> {
    /// A fixed AE menu command has no dependency on a visible panel.
    pub fn menu(plan: P) -> Self {
        Self { plan, active: None }
    }

    /// Skip a cancelled request before scheduling a host read. This does not
    /// reserve the write: cancellation can still win while the resolver runs.
    pub fn check_active(&self) -> Result<(), Failed> {
        if self
            .active
            .as_ref()
            .is_some_and(|a| !a.load(Ordering::Acquire))
        {
            return Err(Failed::Expired);
        }
        Ok(())
    }

    /// Cancellation and the start of the write compete at this single boundary.
    fn claim(&self) -> Result<(), Failed> {
        if let Some(active) = &self.active {
            if !active.swap(false, Ordering::AcqRel) {
                return Err(Failed::Expired);
            }
        }
        Ok(())
    }
}

impl<P: PartialEq> Request<P> {
    /// On the AE thread, reacquire the complete plan before applying it once.
    /// The resolver must be read-only. No locks are held across either callback.
    pub fn dispatch<T>(
        self,
        resolve: impl FnOnce(&P) -> Option<P>,
        apply: impl FnOnce(P) -> Result<T, Failed>,
    ) -> Result<T, Failed> {
        self.try_dispatch(|previous| resolve(previous).ok_or(Failed::NoTarget), apply)
    }

    /// Preserve the reason a fresh plan is unavailable, without losing revocation.
    pub fn try_dispatch<T>(
        self,
        resolve: impl FnOnce(&P) -> Result<P, Failed>,
        apply: impl FnOnce(P) -> Result<T, Failed>,
    ) -> Result<T, Failed> {
        self.check_active()?;
        let current = resolve(&self.plan).and_then(|fresh| {
            if fresh == self.plan {
                Ok(fresh)
            } else {
                Err(Failed::Changed)
            }
        });
        // Expiration also takes precedence over stale resolver errors.
        self.claim()?;
        apply(current?)
    }
}
