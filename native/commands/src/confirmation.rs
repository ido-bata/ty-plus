//! Confirmed actions own the exact source, membership and host selection shown to the user.
use crate::{catalog, Failed, Panel, Request};
use std::{collections::BTreeSet, path::PathBuf, sync::Arc};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asset {
    pub path: PathBuf,
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preset {
    pub id: String,
    pub revision: String,
    pub asset: Option<Asset>,
    /// Ordered reference IDs, never an instruction to execute the group.
    pub members: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SelectedLayers {
    pub project: String,
    pub composition: String,
    pub layers: BTreeSet<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    Download(catalog::Selection),
    Execute {
        preset: Preset,
        target: SelectedLayers,
    },
    Unregister(Preset),
    DeleteOriginal(Preset),
}

impl Action {
    fn valid(&self) -> bool {
        let preset = match self {
            Self::Download(_) => return true,
            Self::Execute { preset, target } => {
                if target.project.is_empty()
                    || target.composition.is_empty()
                    || target.layers.is_empty()
                    || target.layers.contains("")
                {
                    return false;
                }
                preset
            }
            Self::Unregister(preset) => preset,
            Self::DeleteOriginal(preset) if preset.asset.is_some() => preset,
            Self::DeleteOriginal(_) => return false,
        };
        !preset.id.is_empty()
            && !preset.revision.is_empty()
            && !preset.members.iter().any(String::is_empty)
            && preset.asset.as_ref().is_none_or(|asset| {
                !asset.path.as_os_str().is_empty() && !asset.revision.is_empty()
            })
    }
}

#[derive(Debug, Clone)]
pub struct Ticket(Arc<()>);

#[derive(Debug)]
pub struct Approval(Request<Action>);

impl Panel {
    pub fn ask(&mut self, action: Action) -> Option<Ticket> {
        if !action.valid() {
            return None;
        }
        let request = self.begin(action).ok()?;
        let ticket = Ticket(Arc::new(()));
        self.pending = Some((ticket.clone(), request));
        Some(ticket)
    }

    pub fn prompt(&self) -> Option<&Action> {
        self.pending.as_ref().map(|(_, request)| &request.plan)
    }

    pub fn answer(&mut self, ticket: &Ticket, accepted: bool) -> Option<Approval> {
        let (current, _) = self.pending.as_ref()?;
        if !Arc::ptr_eq(&current.0, &ticket.0) {
            return None;
        }
        let (_, request) = self.pending.take()?;
        accepted.then_some(Approval(request))
    }
}

impl Approval {
    pub fn download(self) -> Option<ty_plus_protocol::OnlineDownloadRequest> {
        self.0.claim().ok()?;
        match self.0.plan {
            Action::Download(selection) => Some(selection.download()),
            _ => None,
        }
    }

    pub fn dispatch<T>(
        self,
        resolve: impl FnOnce(&Action) -> Option<Action>,
        apply: impl FnOnce(Action) -> Result<T, Failed>,
    ) -> Result<T, Failed> {
        if matches!(self.0.plan, Action::Download(_)) {
            return Err(Failed::WrongCommand);
        }
        self.0.dispatch(resolve, apply)
    }
}
