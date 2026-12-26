//! Staggered, editable opacity keys. Only Motion is reusable across compositions.
use crate::{selection::Selection, Definition, Plan};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Order {
    #[default]
    TopFirst,
    BottomFirst,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Motion {
    pub interval: u32,
    pub duration: u32,
    pub order: Order,
}

impl Default for Motion {
    fn default() -> Self {
        Self {
            interval: 2,
            duration: 6,
            order: Order::TopFirst,
        }
    }
}

impl Definition for Motion {
    const OPERATION: &'static str = "motion";

    fn validate(&self) -> Result<(), &'static str> {
        if self.duration == 0 {
            return Err("Duration must be at least one frame.");
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Conflict {
    Locked,
    Keys,
    Expression,
    Unsupported,
    Unknown,
    Outside,
}

impl Conflict {
    fn reason(self) -> &'static str {
        match self {
            Self::Locked => "layer is locked",
            Self::Keys => "opacity already has keys",
            Self::Expression => "opacity has an expression",
            Self::Unsupported => "opacity cannot be animated",
            Self::Unknown => "cannot verify opacity or timing",
            Self::Outside => "fade exceeds layer or comp bounds",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Source {
    pub id: u32,
    /// Zero-based timeline index.
    pub index: u32,
    pub in_point: f64,
    pub out_point: f64,
    pub opacity: Result<f64, Conflict>,
}

#[derive(Debug, Clone)]
pub struct Snapshot {
    pub target: Selection,
    pub fps: f64,
    pub duration: f64,
    pub layers: Vec<Source>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Fade {
    pub id: u32,
    pub index: u32,
    in_point: f64,
    out_point: f64,
    pub start: f64,
    pub end: f64,
    pub opacity: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Changes {
    pub fps: f64,
    duration: f64,
    pub fades: Vec<Fade>,
}

pub type MotionPlan = Plan<Motion, Changes>;

// aepic 0.2.0 converts comp seconds to A_Time by rounding to 10,000 ticks/s.
const TICKS_PER_SECOND: f64 = 10_000.0;

// When the nearest host tick precedes IN, use the first representable time inside.
fn first_key(start: f64, in_point: f64) -> f64 {
    let ticks = (start * TICKS_PER_SECOND).round();
    if ticks / TICKS_PER_SECOND < in_point {
        (ticks + 1.0) / TICKS_PER_SECOND
    } else {
        ticks / TICKS_PER_SECOND
    }
}

impl Motion {
    pub fn plan(&self, snapshot: &Snapshot) -> Result<MotionPlan, String> {
        self.validate()?;
        if snapshot.target.layers.is_empty() {
            return Err("Select layers to fade in.".into());
        }
        let Snapshot {
            fps,
            duration,
            layers,
            target,
        } = snapshot;
        if !fps.is_finite() || *fps <= 0.0 || !duration.is_finite() || *duration <= 0.0 {
            return Err("Cannot read the comp frame rate or duration.".into());
        }
        let ids: BTreeSet<_> = layers.iter().map(|layer| layer.id).collect();
        let mut ordered: Vec<_> = layers.iter().collect();
        ordered.sort_unstable_by_key(|layer| layer.index);
        if ids != target.layers
            || ids.len() != layers.len()
            || ordered
                .windows(2)
                .any(|pair| pair[0].index == pair[1].index)
        {
            return Err("The selected layers changed. Refresh before applying.".into());
        }
        if self.order == Order::BottomFirst {
            ordered.reverse();
        }
        let fades = ordered
            .into_iter()
            .enumerate()
            .map(|(rank, source)| {
                self.fade(source, rank, *fps, *duration).map_err(|reason| {
                    format!(
                        "Layer {}: {}.",
                        u64::from(source.index) + 1,
                        reason.reason()
                    )
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Plan {
            definition: *self,
            target: target.clone(),
            changes: Changes {
                fps: *fps,
                duration: *duration,
                fades,
            },
        })
    }

    fn fade(
        &self,
        source: &Source,
        rank: usize,
        fps: f64,
        duration: f64,
    ) -> Result<Fade, Conflict> {
        let opacity = source.opacity?;
        if !(0.0..=100.0).contains(&opacity)
            || !source.in_point.is_finite()
            || !source.out_point.is_finite()
            || source.in_point >= source.out_point
        {
            return Err(Conflict::Unknown);
        }
        let delay = u32::try_from(rank)
            .ok()
            .and_then(|rank| rank.checked_mul(self.interval))
            .ok_or(Conflict::Outside)?;
        let finish = delay.checked_add(self.duration).ok_or(Conflict::Outside)?;
        // Derive both times from this layer, never from a rounded time on another layer.
        let start = source.in_point + f64::from(delay) / fps;
        let end = source.in_point + f64::from(finish) / fps;
        let limit = duration.min(source.out_point);
        // An exact last frame can differ by a few ULPs after frame-to-second conversion.
        let tolerance = 4.0 * f64::EPSILON * limit.abs().max(1.0);
        let last_key = (end * TICKS_PER_SECOND).round() / TICKS_PER_SECOND;
        if start < 0.0
            || limit - end.max(last_key) <= tolerance
            || end * TICKS_PER_SECOND > f64::from(i32::MAX)
            || first_key(start, source.in_point) >= last_key
        {
            return Err(Conflict::Outside);
        }
        Ok(Fade {
            id: source.id,
            index: source.index,
            in_point: source.in_point,
            out_point: source.out_point,
            start,
            end,
            opacity,
        })
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Key {
    pub time: f64,
    pub value: f64,
    pub linear: bool,
}

impl Fade {
    fn matches(&self, keys: &[Key], require_linear: bool) -> bool {
        let [first, last] = keys else { return false };
        let matches = |key: &Key, time: f64, value: f64| {
            (key.time - time).abs() <= 0.5 / TICKS_PER_SECOND + 1e-9
                && (key.value - value).abs() <= 1e-6
                && (!require_linear || key.linear)
        };
        first.time < last.time
            && first.time >= self.in_point
            && matches(first, first_key(self.start, self.in_point), 0.0)
            && matches(last, self.end, self.opacity)
    }
}

/// Implementations stay inside the host's single named Undo group.
pub trait Opacity {
    type Error;
    fn insert(&mut self, fade: &Fade, time: f64, value: f64) -> Result<(), Self::Error>;
    fn set_linear(&mut self, fade: &Fade, time: f64) -> Result<(), Self::Error>;
    fn keys(&self, fade: &Fade) -> Result<Vec<Key>, Self::Error>;
}

#[derive(Debug, PartialEq, Eq)]
pub struct Failure {
    pub failed: u32,
    pub changed: Vec<u32>,
    pub unknown: bool,
}

/// Stop on the first failure. Inserting a key may have succeeded before its value write failed.
pub fn write(host: &mut impl Opacity, changes: &Changes) -> Result<usize, Failure> {
    let mut changed = Vec::new();
    for fade in &changes.fades {
        // The host's interpolation setter chooses the nearest key. Verify the exact pair first.
        let first = first_key(fade.start, fade.in_point);
        let complete = host.insert(fade, first, 0.0).is_ok()
            && host.insert(fade, fade.end, fade.opacity).is_ok()
            && host.keys(fade).is_ok_and(|keys| fade.matches(&keys, false))
            && host.set_linear(fade, first).is_ok()
            && host.set_linear(fade, fade.end).is_ok()
            && host.keys(fade).is_ok_and(|keys| fade.matches(&keys, true));
        if !complete {
            let keys = host.keys(fade);
            if keys.as_ref().is_ok_and(|keys| !keys.is_empty()) {
                changed.push(fade.id);
            }
            return Err(Failure {
                failed: fade.id,
                changed,
                unknown: keys.is_err(),
            });
        }
        changed.push(fade.id);
    }
    Ok(changed.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    fn scene(fps: f64) -> Snapshot {
        let layer = |id, index, value| Source {
            id,
            index,
            in_point: 10.0 / fps,
            out_point: 100.0 / fps,
            opacity: Ok(value),
        };
        Snapshot {
            target: Selection::new("original".into(), 1, &[7, 6, 9]).unwrap(),
            fps,
            duration: 10.0,
            layers: vec![layer(7, 4, 80.0), layer(6, 1, 60.0), layer(9, 0, 100.0)],
        }
    }

    #[derive(Default)]
    struct Timeline {
        keys: BTreeMap<u32, Vec<Key>>,
        writes: usize,
        fail_at: Option<usize>,
        lose_readback: bool,
        shift_key: bool,
        ignore_interpolation: bool,
    }

    impl Opacity for Timeline {
        type Error = ();
        fn insert(&mut self, fade: &Fade, time: f64, value: f64) -> Result<(), ()> {
            if self.fail_at == Some(self.writes) {
                return Err(());
            }
            self.writes += 1;
            self.keys.entry(fade.id).or_default().push(Key {
                time: ((time * 10_000.0).round() / 10_000.0)
                    + if self.shift_key { 0.001 } else { 0.0 },
                value,
                linear: false,
            });
            Ok(())
        }

        fn set_linear(&mut self, fade: &Fade, time: f64) -> Result<(), ()> {
            self.writes += 1;
            let key = self
                .keys
                .get_mut(&fade.id)
                .unwrap()
                .iter_mut()
                .find(|key| (time - key.time).abs() < 0.000051)
                .unwrap();
            key.linear = !self.ignore_interpolation;
            Ok(())
        }

        fn keys(&self, fade: &Fade) -> Result<Vec<Key>, ()> {
            if self.lose_readback {
                return Err(());
            }
            Ok(self.keys.get(&fade.id).cloned().unwrap_or_default())
        }
    }

    #[test]
    fn three_layers_preview_without_writes_then_receive_linear_pairs() {
        let mut timeline = Timeline::default();
        timeline.keys.insert(
            11,
            vec![Key {
                time: 8.0,
                value: 35.0,
                linear: false,
            }],
        );
        let snapshot = scene(30.0);
        let plan = Motion::default().plan(&snapshot).unwrap();
        assert_eq!(timeline.writes, 0);
        assert_eq!(timeline.keys.len(), 1);
        assert_eq!(write(&mut timeline, &plan.changes), Ok(3));
        assert_eq!(timeline.writes, 12);
        for (fade, (id, start, end, value)) in plan.changes.fades.iter().zip([
            (9, 10.0, 16.0, 100.0),
            (6, 12.0, 18.0, 60.0),
            (7, 14.0, 20.0, 80.0),
        ]) {
            assert_eq!(fade.id, id);
            assert!((fade.start * snapshot.fps - start).abs() < 1e-10);
            assert!((fade.end * snapshot.fps - end).abs() < 1e-10);
            let keys = &timeline.keys[&id];
            assert_eq!(keys.len(), 2);
            assert_eq!((keys[0].value, keys[1].value), (0.0, value));
            assert!(keys.iter().all(|key| key.linear));
        }
        let untouched = &timeline.keys[&11][0];
        assert_eq!(
            (untouched.time, untouched.value, untouched.linear),
            (8.0, 35.0, false)
        );
    }

    #[test]
    fn saved_arguments_bind_to_each_new_layer_at_the_destination_rate() {
        let motion = Motion {
            order: Order::BottomFirst,
            duration: 8,
            interval: 3,
        };
        let bytes = motion.save().unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&bytes).unwrap(),
            serde_json::json!({
                "operation": "motion", "version": 1,
                "arguments": { "order": "bottomFirst", "duration": 8, "interval": 3 },
            })
        );
        let mut other = scene(24_000.0 / 1_001.0);
        other.target = Selection::new("new".into(), 8, &[17, 16, 19]).unwrap();
        for (i, layer) in other.layers.iter_mut().enumerate() {
            layer.id += 10;
            layer.in_point = [20.0, 4.0, 11.0][i] / other.fps;
            layer.opacity = Ok([12.25, 0.0, 70.0][i]);
        }
        let restored = Motion::load(&bytes).unwrap();
        assert_eq!(restored, motion);
        let plan = restored.plan(&other).unwrap();
        assert_eq!(plan.target, other.target);
        for (fade, (id, start, value)) in
            plan.changes
                .fades
                .iter()
                .zip([(17, 20.0, 12.25), (16, 7.0, 0.0), (19, 17.0, 70.0)])
        {
            assert_eq!((fade.id, fade.opacity), (id, value));
            assert!((fade.start * other.fps - start).abs() < 1e-10);
            assert!((fade.end * other.fps - start - 8.0).abs() < 1e-10);
        }
        assert_eq!(write(&mut Timeline::default(), &plan.changes), Ok(3));
        let together = Motion {
            interval: 0,
            ..restored
        }
        .plan(&other)
        .unwrap();
        for (fade, layer) in together.changes.fades.iter().zip(&other.layers) {
            assert_eq!(fade.start, layer.in_point);
        }
    }

    #[test]
    fn reject_invalid_or_versioned_foreign_settings() {
        assert!(Motion {
            duration: 0,
            ..Motion::default()
        }
        .save()
        .is_err());
        for invalid in [
            r#"{"version":2,"operation":"motion","arguments":{"duration":6,"interval":0,"order":"topFirst"}}"#,
            r#"{"version":1,"operation":"other","arguments":{"duration":6,"interval":0,"order":"topFirst"}}"#,
            r#"{"version":1,"operation":"motion","arguments":{"duration":6,"interval":-1,"order":"topFirst"}}"#,
            r#"{"version":1,"operation":"motion","arguments":{"duration":0,"interval":0,"order":"topFirst"}}"#,
            r#"{"version":1,"operation":"motion","arguments":{"duration":1.5,"interval":0,"order":"topFirst"}}"#,
            r#"{"version":1,"operation":"motion","arguments":{"duration":6,"interval":0,"order":"topFirst","target":5}}"#,
        ] {
            assert!(Motion::load(invalid.as_bytes()).is_err());
        }
    }

    #[test]
    fn planning_rejects_the_entire_selection_with_a_specific_reason() {
        for (conflict, reason) in [
            (Conflict::Locked, "locked"),
            (Conflict::Keys, "keys"),
            (Conflict::Expression, "expression"),
            (Conflict::Unknown, "verify"),
            (Conflict::Unsupported, "cannot be animated"),
        ] {
            let mut source = scene(24.0);
            source.layers[1].opacity = Err(conflict);
            let error = Motion::default().plan(&source).unwrap_err();
            assert!(error.contains("Layer 2") && error.contains(reason));
        }
        type Mutation = fn(&mut Snapshot);
        let invalid: &[Mutation] = &[
            |s| s.layers[0].out_point = 19.0 / s.fps,
            |s| s.layers[0].in_point = -1.0,
            |s| s.layers[1].opacity = Ok(f64::NAN),
            |s| s.layers[0].id = s.layers[1].id,
            |s| s.layers[0].index = s.layers[1].index,
            |s| s.layers.clear(),
            |s| s.target.layers.clear(),
            |s| s.duration = 0.5,
            |s| s.fps = 0.0,
            |s| s.fps = f64::INFINITY,
        ];
        for change in invalid {
            let mut snapshot = scene(24.0);
            change(&mut snapshot);
            assert!(Motion::default().plan(&snapshot).is_err());
        }
        assert!(Motion {
            interval: u32::MAX,
            ..Motion::default()
        }
        .plan(&scene(30.0))
        .is_err());
    }

    #[test]
    fn stale_plans_detect_every_execution_input_but_ignore_collection_order() {
        let motion = Motion::default();
        let mut snapshot = scene(30.0);
        let displayed = motion.plan(&snapshot).unwrap();
        snapshot.layers.reverse();
        assert_eq!(motion.plan(&snapshot).unwrap(), displayed);
        type Mutation = fn(&mut Snapshot);
        let changes: &[Mutation] = &[
            |s| s.layers[0].index = 2,
            |s| s.layers[0].in_point += 0.01,
            |s| s.layers[0].out_point += 0.01,
            |s| s.layers[0].opacity = Ok(40.0),
            |s| s.target.comp.id += 1,
            |s| s.target.comp.project.push('2'),
            |s| s.fps = 29.97,
            |s| s.duration += 1.0,
            |s| {
                s.target.layers.remove(&s.layers[0].id);
                s.target.layers.insert(17);
                s.layers[0].id = 17;
            },
        ];
        for change in changes {
            let mut next = snapshot.clone();
            change(&mut next);
            assert_ne!(motion.plan(&next).unwrap(), displayed);
        }
    }

    #[test]
    fn fail_closed_before_nearest_key_edit_and_on_incorrect_readback() {
        let plan = Motion::default().plan(&scene(30.0)).unwrap();
        for (shift_key, ignore_interpolation, writes) in [(true, false, 2), (false, true, 4)] {
            let mut host = Timeline {
                shift_key,
                ignore_interpolation,
                ..Default::default()
            };
            assert_eq!(
                write(&mut host, &plan.changes),
                Err(Failure {
                    failed: 9,
                    changed: vec![9],
                    unknown: false,
                })
            );
            assert_eq!(host.writes, writes);
        }
    }

    #[test]
    fn report_the_partial_layer_and_never_retry_or_continue() {
        let plan = Motion::default().plan(&scene(30.0)).unwrap();
        for (failed_at, failed, changed, unknown) in [
            (0, 9, vec![], false),
            (4, 6, vec![9], false),
            (5, 6, vec![9, 6], false),
            (0, 9, vec![], true),
        ] {
            let mut host = Timeline {
                fail_at: Some(failed_at),
                lose_readback: unknown,
                ..Default::default()
            };
            assert_eq!(
                write(&mut host, &plan.changes),
                Err(Failure {
                    failed,
                    changed,
                    unknown
                })
            );
            assert_eq!(host.writes, failed_at);
            assert!(!host.keys.contains_key(&7));
        }
    }

    #[test]
    fn both_exclusive_limits_hold_before_and_after_host_time_rounding() {
        for (fps, first, limit) in [
            (24.0, 4.0, 10.0 / 24.0),
            (30.0, 17.0, 23.0 / 30.0),
            (24_000.0 / 1_001.0, 5.0, 11.0 * 1_001.0 / 24_000.0),
            (24.0, 4.0, 0.41668), // Inside in seconds, outside after rounding to 0.4167.
        ] {
            let mut snapshot = scene(fps);
            snapshot.layers.truncate(1);
            snapshot.target.layers = [snapshot.layers[0].id].into();
            snapshot.layers[0].in_point = first / fps;
            for (out_point, duration) in [(limit, 2.0), (2.0, limit)] {
                snapshot.layers[0].out_point = out_point;
                snapshot.duration = duration;
                assert!(
                    Motion::default().plan(&snapshot).is_err(),
                    "{fps} fps, OUT={out_point}, duration={duration}"
                );
            }
            snapshot.duration = limit + 0.0001;
            assert!(Motion::default().plan(&snapshot).is_ok());
        }
    }

    #[test]
    fn rounded_first_key_stays_inside_the_layer() {
        let snapshot = scene(30.0);
        let plan = Motion::default().plan(&snapshot).unwrap();
        let mut timeline = Timeline::default();
        assert_eq!(write(&mut timeline, &plan.changes), Ok(3));
        let delta = timeline.keys[&9][0].time - snapshot.layers[2].in_point;
        assert!((0.0..0.0001).contains(&delta), "{delta}");
    }
}
