//! One bookmark per plugin session. Only layer membership is restored.
use crate::Plan;
use std::collections::BTreeSet;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Composition {
    pub project: String,
    pub id: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Selection {
    pub comp: Composition,
    pub layers: BTreeSet<u32>,
}

impl Selection {
    pub fn new(project: String, id: u32, layers: &[u32]) -> Result<Self, &'static str> {
        let ids: BTreeSet<_> = layers.iter().copied().collect();
        if project.is_empty() || id == 0 || ids.contains(&0) || ids.len() != layers.len() {
            return Err("Cannot identify this selection.");
        }
        Ok(Self {
            comp: Composition { project, id },
            layers: ids,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Command {
    Remember,
    Recall,
}

pub type SelectionPlan = Plan<Command, BTreeSet<u32>>;

#[derive(Default)]
pub struct Memory(Option<Selection>);

impl Memory {
    /// Preflight all requested IDs before the host replaces its selection.
    /// A missing layer must not reduce a recall to a partial selection.
    pub fn preview(
        &self,
        definition: Command,
        target: Selection,
        exists: impl Fn(u32) -> bool,
    ) -> Result<SelectionPlan, &'static str> {
        let changes = match definition {
            Command::Remember => {
                if target.layers.is_empty() {
                    return Err("Select layers to remember.");
                }
                target.layers.clone()
            }
            Command::Recall => {
                let saved = self.0.as_ref().ok_or("Remember layers first.")?;
                if saved.comp != target.comp {
                    return Err("Return to the original composition.");
                }
                if !saved.layers.iter().all(|id| exists(*id)) {
                    return Err("A remembered layer is missing. Selection unchanged.");
                }
                saved.layers.clone()
            }
        };
        Ok(Plan {
            definition,
            target,
            changes,
        })
    }

    pub fn remember(&mut self, selection: Selection) -> Result<usize, &'static str> {
        if selection.layers.is_empty() {
            return Err("Select layers to remember.");
        }
        let count = selection.layers.len();
        self.0 = Some(selection);
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn current(layers: &[u32]) -> Selection {
        Selection::new("A".into(), 4, layers).unwrap()
    }

    #[test]
    fn identity_survives_order_but_not_project_or_layer_replacement() {
        let mut memory = Memory::default();
        assert!(memory
            .preview(Command::Recall, current(&[]), |_| true)
            .is_err());
        assert_eq!(memory.remember(current(&[40, 12])), Ok(2));
        assert!(memory.remember(current(&[])).is_err());
        let recall =
            |selection| memory.preview(Command::Recall, selection, |id| [12, 40, 90].contains(&id));
        assert_eq!(
            recall(current(&[90])).unwrap().changes,
            current(&[12, 40]).layers
        );
        assert!(recall(Selection::new("B".into(), 4, &[90]).unwrap()).is_err());
        assert!(recall(Selection::new("A".into(), 5, &[90]).unwrap()).is_err());
        assert!(memory
            .preview(Command::Recall, current(&[90]), |id| id != 12)
            .is_err());
        assert!(recall(current(&[])).is_ok()); // Undo restored the deleted ID.
        assert_eq!(current(&[12, 40]), current(&[40, 12]));
        assert!(Selection::new("A".into(), 4, &[12, 12]).is_err());
    }
}
