//! Timing tools use whole composition frames. Sliding a layer and trimming its OUT
//! are different edits; the latter never changes the layer's start time.
use crate::{selection::Selection, Plan};
use std::collections::BTreeSet;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Alignment {
    #[default]
    EarliestIn,
    LatestOut,
    SpaceIn,
    SpaceOut,
    TrimShortest,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Span {
    pub id: u32,
    pub index: u32,
    pub start: i32,
    pub end: i32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Snapshot {
    pub selection: Selection,
    pub fps: f64,
    pub duration: i32,
    pub layers: Vec<Span>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Adjustment {
    pub before: Span,
    pub after: Span,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Changes {
    pub fps: f64,
    pub duration: i32,
    pub edits: Vec<Adjustment>,
}

pub type AlignmentPlan = Plan<Alignment, Changes>;

pub fn frames(seconds: f64, fps: f64) -> Result<i32, &'static str> {
    let raw = seconds * fps;
    let frame = raw.round() as i32;
    if !raw.is_finite() || fps <= 0.0 || (raw - f64::from(frame)).abs() > 0.00001 {
        return Err("Only whole-frame layer boundaries are supported.");
    }
    Ok(frame)
}

impl Alignment {
    pub fn plan(self, snapshot: &Snapshot) -> Result<AlignmentPlan, &'static str> {
        let mut spans = snapshot.layers.clone();
        let count = spans.len();
        let space = matches!(self, Self::SpaceIn | Self::SpaceOut);
        if count < 2 || (space && count < 3) {
            return Err(if space {
                "Select at least three layers."
            } else {
                "Select at least two layers."
            });
        }
        let ids: BTreeSet<_> = spans.iter().map(|s| s.id).collect();
        if ids != snapshot.selection.layers
            || ids.len() != count
            || spans.iter().map(|s| s.index).collect::<BTreeSet<_>>().len() != count
            || !snapshot.fps.is_finite()
            || snapshot.fps <= 0.0
            || snapshot.duration <= 0
            || spans
                .iter()
                .any(|s| s.start < 0 || s.start >= s.end || s.end > snapshot.duration)
        {
            return Err("Check the selection and keep layer spans inside the composition.");
        }
        let point = |s: &Span| match self {
            Self::EarliestIn | Self::SpaceIn => s.start,
            Self::LatestOut | Self::SpaceOut => s.end,
            Self::TrimShortest => s.end - s.start,
        };
        spans.sort_by_key(|s| (point(s), s.index));
        let first = point(&spans[0]);
        let last = point(&spans[count - 1]);
        let gap = if space {
            let steps = i32::try_from(count - 1).map_err(|_| "Too many layers.")?;
            if (last - first) % steps != 0 {
                return Err("Equal spacing here would require subframes.");
            }
            (last - first) / steps
        } else {
            0
        };
        let mut edits = Vec::new();
        for (rank, before) in spans.into_iter().enumerate() {
            let mut after = before;
            if self == Self::TrimShortest {
                after.end = before.start + first;
            } else {
                let target = if self == Self::LatestOut {
                    last
                } else {
                    first + gap * rank as i32
                };
                let delta = target - point(&before);
                after.start = before
                    .start
                    .checked_add(delta)
                    .ok_or("IN is out of range.")?;
                after.end = before
                    .end
                    .checked_add(delta)
                    .ok_or("OUT is out of range.")?;
                if after.start < 0 || after.end > snapshot.duration {
                    return Err("This move would leave the composition.");
                }
            }
            edits.push(Adjustment { before, after });
        }
        if edits.iter().all(|e| e.before == e.after) {
            return Err("The layers already match.");
        }
        edits.sort_by_key(|e| e.before.index);
        Ok(Plan {
            definition: self,
            target: snapshot.selection.clone(),
            changes: Changes {
                fps: snapshot.fps,
                duration: snapshot.duration,
                edits,
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn snapshot() -> Snapshot {
        Snapshot {
            selection: Selection::new("scene".to_string(), 1, &[7, 9, 12]).unwrap(),
            fps: 24000. / 1001.,
            duration: 100,
            layers: vec![
                Span {
                    id: 12,
                    index: 2,
                    start: 30,
                    end: 50,
                },
                Span {
                    id: 7,
                    index: 0,
                    start: 10,
                    end: 20,
                },
                Span {
                    id: 9,
                    index: 1,
                    start: 12,
                    end: 24,
                },
            ],
        }
    }

    #[test]
    fn move_preserves_length_and_trim_preserves_start() {
        let mut current = snapshot();
        for (mode, expected) in [
            (Alignment::EarliestIn, [(10, 20), (10, 22), (10, 30)]),
            (Alignment::LatestOut, [(40, 50), (38, 50), (30, 50)]),
            (Alignment::SpaceIn, [(10, 20), (20, 32), (30, 50)]),
            (Alignment::SpaceOut, [(10, 20), (23, 35), (30, 50)]),
            (Alignment::TrimShortest, [(10, 20), (12, 22), (30, 40)]),
        ] {
            let plan = mode.plan(&current).unwrap();
            assert_eq!(
                plan.changes
                    .edits
                    .iter()
                    .map(|e| (e.after.start, e.after.end))
                    .collect::<Vec<_>>(),
                expected
            );
            current.layers.reverse();
            assert_eq!(mode.plan(&current).unwrap(), plan);
        }
    }
    #[test]
    fn reject_subframes_conflicts_and_missing_layers() {
        let mut current = snapshot();
        assert_eq!(frames(10. / current.fps, current.fps), Ok(10));
        assert!(frames(0.5 / current.fps, current.fps).is_err());
        current.layers[0].start += 1;
        assert!(Alignment::SpaceIn.plan(&current).is_err());
        current.layers[0].start = 30;
        current.layers[0].id = 19;
        assert!(Alignment::LatestOut.plan(&current).is_err());
        current.layers.pop();
        assert!(Alignment::SpaceOut.plan(&current).is_err());
    }
}
