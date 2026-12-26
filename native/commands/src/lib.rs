//! Panel-local, single-use confirmation. Only the visible request may settle.
#![forbid(unsafe_code)]
use std::sync::Arc;
pub mod catalog;

#[derive(Debug, Clone)]
pub struct Ticket(Arc<()>);

#[derive(Debug, Default)]
pub struct Panel {
    visible: bool,
    pending: Option<(Ticket, Action)>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    Download(catalog::Selection),
    Execute { id: String, revision: String },
    Unregister { id: String, revision: String },
    DeleteOriginal { id: String, revision: String },
}

impl Panel {
    /// Call with false on hide, close or teardown.
    pub fn set_visible(&mut self, visible: bool) {
        self.visible = visible;
        if !visible {
            self.pending = None;
        }
    }

    pub fn ask(&mut self, action: Action) -> Option<Ticket> {
        if !self.visible || self.pending.is_some() {
            return None;
        }
        let ticket = Ticket(Arc::new(()));
        self.pending = Some((ticket.clone(), action));
        Some(ticket)
    }

    pub fn prompt(&self) -> Option<&Action> {
        self.pending.as_ref().map(|(_, action)| action)
    }

    pub fn answer(&mut self, ticket: &Ticket, accepted: bool) -> Option<Approval> {
        let (current, _) = self.pending.as_ref()?;
        if !self.visible || !Arc::ptr_eq(&current.0, &ticket.0) {
            return None;
        }
        let (_, action) = self.pending.take()?;
        accepted.then_some(Approval(action))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn remove() -> Action {
        Action::Unregister {
            id: "tile".into(),
            revision: "1".into(),
        }
    }

    #[test]
    fn only_current_visible_request_can_be_approved_once() {
        let mut panel = Panel::default();
        assert!(panel.ask(remove()).is_none());
        panel.set_visible(true);
        let stale = panel.ask(remove()).unwrap();
        assert!(panel.ask(remove()).is_none());
        panel.set_visible(false);
        panel.set_visible(true);
        let current = panel.ask(remove()).unwrap();
        assert_eq!(panel.answer(&stale, true), None);
        assert_eq!(panel.answer(&current, true), Some(Approval(remove())));
        assert_eq!(panel.answer(&current, true), None);
        let cancelled = panel.ask(remove()).unwrap();
        assert_eq!(panel.answer(&cancelled, false), None);
        assert_eq!(panel.answer(&cancelled, true), None);
    }
}

/// Dispatch consumes the approval even on failure.
#[derive(Debug, PartialEq, Eq)]
pub struct Approval(Action);

#[derive(Debug, PartialEq, Eq)]
pub enum Failed {
    WrongCommand,
    Changed,
    NoTarget,
    Unchanged(String),
    Partial(String),
}

impl Approval {
    pub fn download(self) -> Option<ty_plus_protocol::OnlineDownloadRequest> {
        match self.0 {
            Action::Download(selection) => Some(selection.download()),
            _ => None,
        }
    }

    /// Reacquire the target on the AE thread. Revisions must cover the
    /// action, including the source file and any group members.
    pub fn dispatch<T>(
        self,
        resolve: impl FnOnce(&str) -> Option<(String, T)>,
        apply: impl FnOnce(Action, T) -> Result<(), Failed>,
    ) -> Result<(), Failed> {
        let (id, revision) = match &self.0 {
            Action::Execute { id, revision }
            | Action::Unregister { id, revision }
            | Action::DeleteOriginal { id, revision } => (id, revision),
            Action::Download(_) => return Err(Failed::WrongCommand),
        };
        if id.is_empty() || revision.is_empty() {
            return Err(Failed::Changed);
        }
        let (current, target) = resolve(id).ok_or(Failed::NoTarget)?;
        if current != *revision {
            return Err(Failed::Changed);
        }
        apply(self.0, target)
    }
}

#[cfg(test)]
mod execution {
    use super::*;

    fn approve(panel: &mut Panel) -> Approval {
        let ticket = panel
            .ask(Action::Execute {
                id: "local".into(),
                revision: "original".into(),
            })
            .unwrap();
        panel.answer(&ticket, true).unwrap()
    }

    #[test]
    fn refresh_target_and_report_partial_changes_without_replaying() {
        let mut panel = Panel::default();
        panel.set_visible(true);
        let mut calls = Vec::new();
        let mut host = |_, target| {
            calls.push(target);
            Err(Failed::Partial("second member".into()))
        };
        assert_eq!(
            approve(&mut panel).dispatch(|_| None, &mut host),
            Err(Failed::NoTarget)
        );
        assert_eq!(
            approve(&mut panel).dispatch(|_| Some(("edited".into(), 2)), &mut host),
            Err(Failed::Changed)
        );
        assert_eq!(
            approve(&mut panel).dispatch(
                |id| {
                    assert_eq!(id, "local");
                    Some(("original".into(), 4))
                },
                host
            ),
            Err(Failed::Partial("second member".into()))
        );
        assert_eq!(calls, vec![4]);
    }
}
