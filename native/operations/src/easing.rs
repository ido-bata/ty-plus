//! Transfer a temporal curve independently of the selected layer, time and value range.
use crate::{selection::Selection, Definition, Plan};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Linear,
    Bezier,
}

/// AE stores signed speed in property units per second.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Side {
    pub kind: Kind,
    pub speed: f64,
    pub influence: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Key {
    pub index: f64,
    pub time: f64,
    pub value: f64,
    pub incoming: Side,
    pub outgoing: Side,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Segment {
    pub stream: String,
    pub first: Key,
    pub last: Key,
    /// Pre-expression values at 25%, 50%, and 75% of elapsed time.
    pub samples: [f64; 3],
}

/// Only the dimensionless derivative and percentage survive a change of interval.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Handle {
    pub kind: Kind,
    pub slope: f64,
    pub influence: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Curve {
    pub outgoing: Handle,
    pub incoming: Handle,
    /// AE label index 1-16 saved with this curve, or None to keep AE labels.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<u8>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SegmentChange {
    pub before: Segment,
    pub outgoing: Side,
    pub incoming: Side,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Transfer {
    /// One change per selected adjacent interval, in key order.
    pub segments: Vec<SegmentChange>,
    /// AE label index 1-16 applied to every interval's keys, or None to leave labels alone.
    pub label: Option<u8>,
}

pub type EasingPlan = Plan<Curve, Transfer>;

impl Handle {
    pub const LINEAR: Self = Self {
        kind: Kind::Linear,
        slope: 1.,
        influence: 100. / 3.,
    };

    fn from_side(side: Side, rate: f64) -> Result<Self, &'static str> {
        if side.kind == Kind::Linear {
            return Ok(Self::LINEAR);
        }
        let slope = side.speed / rate;
        if !slope.is_finite() || (slope == 0. && side.speed != 0.) {
            return Err("Cannot represent this source speed as a relative slope.");
        }
        Ok(Self {
            kind: side.kind,
            slope,
            influence: side.influence,
        })
    }

    fn at_rate(self, rate: f64) -> Result<Side, &'static str> {
        let speed = self.slope * rate;
        if !speed.is_finite() || (speed == 0. && self.slope != 0.) {
            return Err("Cannot represent this speed on the target.");
        }
        Ok(Side {
            kind: self.kind,
            speed,
            influence: self.influence,
        })
    }
}

impl Segment {
    fn rate(&self) -> Result<f64, &'static str> {
        let duration = self.last.time - self.first.time;
        let delta = self.last.value - self.first.value;
        let rate = delta / duration;
        if self.stream.is_empty()
            || self.first.index < 1.
            || self.first.index.fract() != 0.
            || self.last.index != self.first.index + 1.
            || !rate.is_finite()
            || rate == 0.
            || duration <= 0.
            || !self.samples.iter().all(|v| v.is_finite())
        {
            return Err("Select two adjacent keys with different numeric values.");
        }
        for key in [&self.first, &self.last] {
            for side in [key.incoming, key.outgoing] {
                if !side.speed.is_finite() || !(0.1..=100.).contains(&side.influence) {
                    return Err("AE reported unsupported temporal ease.");
                }
            }
        }
        Ok(rate)
    }

    pub fn capture(&self) -> Result<Curve, &'static str> {
        let rate = self.rate()?;
        let curve = Curve {
            outgoing: Handle::from_side(self.first.outgoing, rate)?,
            incoming: Handle::from_side(self.last.incoming, rate)?,
            label: None,
        };
        curve.validate()?;
        for (sample, expected) in self.samples.iter().zip(curve.samples()) {
            let actual = (sample - self.first.value) / (self.last.value - self.first.value);
            if !actual.is_finite() || (actual - expected).abs() > 1e-5 {
                return Err("The AE samples do not match this curve. Nothing captured.");
            }
        }
        Ok(curve)
    }
}

impl Definition for Curve {
    const OPERATION: &'static str = "easing";

    fn validate(&self) -> Result<(), &'static str> {
        for handle in [self.outgoing, self.incoming] {
            if !handle.slope.is_finite()
                || !(0.1..=100.).contains(&handle.influence)
                || (handle.kind == Kind::Linear && handle != Handle::LINEAR)
            {
                return Err("Use finite slopes and influences from 0.1% to 100%.");
            }
        }
        if let Some(label) = self.label {
            if !(1..=16).contains(&label) {
                return Err("AE label indices run from 1 to 16.");
            }
        }
        Ok(())
    }
}

impl Curve {
    pub fn preview(
        &self,
        target: Selection,
        segments: Vec<Segment>,
    ) -> Result<EasingPlan, &'static str> {
        self.validate()?;
        if target.layers.len() != 1 {
            return Err("Select a single layer.");
        }
        if segments.is_empty() {
            return Err("Select at least one interval.");
        }
        let changes = segments
            .into_iter()
            .map(|before| {
                let rate = before.rate()?;
                Ok(SegmentChange {
                    outgoing: self.outgoing.at_rate(rate)?,
                    incoming: self.incoming.at_rate(rate)?,
                    before,
                })
            })
            .collect::<Result<Vec<_>, &'static str>>()?;
        Ok(Plan {
            target,
            definition: *self,
            changes: Transfer {
                segments: changes,
                label: self.label,
            },
        })
    }

    pub fn point(&self, t: f64) -> (f64, f64) {
        let u = 1. - t;
        let a = 3. * u * u * t;
        let b = 3. * u * t * t;
        let c = t * t * t;
        let left = self.outgoing.influence / 100.;
        let right = self.incoming.influence / 100.;
        (
            a * left + b * (1. - right) + c,
            a * left * self.outgoing.slope + b * (1. - right * self.incoming.slope) + c,
        )
    }

    /// AE evaluates at elapsed time x, not at Bezier parameter t.
    pub fn samples(&self) -> [f64; 3] {
        [0.25, 0.5, 0.75].map(|x| {
            let (mut low, mut high) = (0., 1.);
            for _ in 0..52 {
                let t = (low + high) * 0.5;
                if self.point(t).0 < x {
                    low = t;
                } else {
                    high = t;
                }
            }
            self.point((low + high) * 0.5).1
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment() -> Segment {
        let side = Side {
            kind: Kind::Bezier,
            speed: 0.,
            influence: 100. / 3.,
        };
        Segment {
            stream: "Transform/Opacity".into(),
            first: Key {
                index: 3.,
                time: 1.,
                value: 10.,
                incoming: side,
                outgoing: Side { speed: 12., ..side },
            },
            last: Key {
                index: 4.,
                time: 3.,
                value: 50.,
                incoming: Side { speed: 6., ..side },
                outgoing: side,
            },
            // x(t)=t; y(t)=.6*t*(1-t)^2+2.7*t^2*(1-t)+t^3
            samples: [19.0625, 31.5, 43.1875],
        }
    }

    fn target(layer: u32) -> Selection {
        Selection::new("project".into(), 8, &[layer]).unwrap()
    }

    #[test]
    fn captures_both_slopes_and_round_trips_only_the_editable_curve() {
        let source = segment();
        let curve = source.capture().unwrap();
        assert_eq!(curve.outgoing.slope, 0.6);
        assert_eq!(curve.incoming.slope, 0.3);
        let saved = curve.save().unwrap();
        let mut reused = Curve::load(&saved).unwrap();
        assert_eq!(curve, reused);
        assert!(!String::from_utf8(saved).unwrap().contains("Opacity"));
        reused.outgoing.slope = 0.;
        assert_ne!(curve.samples(), reused.samples());
        let mut second = segment();
        second.first.outgoing.speed = 0.;
        assert!(second.capture().is_err());
        second.samples = reused.samples().map(|sample| 10. + 40. * sample);
        assert_eq!(second.capture(), Ok(reused));
    }

    #[test]
    fn scales_signed_speeds_without_reusing_source_times_or_identity() {
        let curve = segment().capture().unwrap();
        let mut destination = segment();
        destination.first.time = 9.;
        destination.last.time = 13.;
        destination.first.value = 90.;
        destination.last.value = 80.;
        let transfer = curve
            .preview(target(13), vec![destination.clone()])
            .unwrap();
        let change = &transfer.changes.segments[0];
        assert_eq!(change.outgoing.speed, -1.5);
        assert_eq!(change.incoming.speed, -0.75);
        assert_eq!(change.before, destination);
        assert_eq!(transfer.changes.segments.len(), 1);
        assert_ne!(
            transfer,
            curve
                .preview(target(21), vec![destination.clone()])
                .unwrap()
        );
        destination.first.outgoing = change.outgoing;
        destination.last.incoming = change.incoming;
        destination.samples = [87.734375, 84.625, 81.703125];
        assert_eq!(destination.capture(), Ok(curve));
        assert_ne!(
            transfer,
            curve.preview(target(13), vec![destination]).unwrap()
        );
    }

    #[test]
    fn unequal_influences_are_checked_at_elapsed_time_and_linear_is_preserved() {
        let mut source = segment();
        source.first.outgoing.influence = 20.;
        source.last.incoming.influence = 40.;
        source.samples = [20.95607240104575, 33.6831504118441, 44.068305343361736];
        let curve = source.capture().unwrap();
        assert_eq!(curve.outgoing.influence, 20.);
        assert_eq!(curve.incoming.influence, 40.);
        assert_ne!(curve.point(0.5).1, curve.samples()[1]);
        source.first.outgoing.kind = Kind::Linear;
        source.last.incoming.kind = Kind::Linear;
        source.samples = [20., 30., 40.];
        let linear = source.capture().unwrap();
        assert_eq!(linear.outgoing, Handle::LINEAR);
        assert_eq!(
            linear
                .preview(target(44), vec![segment()])
                .unwrap()
                .changes
                .segments[0]
                .incoming
                .kind,
            Kind::Linear
        );
    }

    #[test]
    fn never_silently_round_a_nonzero_speed_to_zero() {
        let mut source = segment();
        source.first.outgoing.speed = 0.;
        let curve = Curve {
            outgoing: Handle {
                kind: Kind::Bezier,
                slope: 0.,
                influence: 100. / 3.,
            },
            incoming: Handle {
                kind: Kind::Bezier,
                slope: 0.3,
                influence: 100. / 3.,
            },
            label: None,
        };
        source.samples = curve.samples().map(|sample| 10. + 40. * sample);
        assert_eq!(source.capture(), Ok(curve));
        source.first.outgoing.speed = f64::from_bits(1);
        assert!(source.capture().is_err());
    }

    #[test]
    fn saved_label_round_trips_and_stays_in_range() {
        let mut curve = segment().capture().unwrap();
        curve.label = Some(7);
        let saved = curve.save().unwrap();
        assert_eq!(Curve::load(&saved), Ok(curve));
        curve.label = Some(0);
        assert!(curve.save().is_err());
        curve.label = Some(17);
        assert!(curve.save().is_err());
        // Saves written before the label field existed still load.
        let mut legacy = curve;
        legacy.label = None;
        let mut value: serde_json::Value = serde_json::from_slice(&legacy.save().unwrap()).unwrap();
        value["arguments"].as_object_mut().unwrap().remove("label");
        assert_eq!(
            Curve::load(serde_json::to_string(&value).unwrap().as_bytes()),
            Ok(legacy)
        );
    }

    #[test]
    fn rejects_non_adjacent_flat_and_unrepresentable_segments() {
        let mut source = segment();
        source.last.index += 1.;
        assert!(source.capture().is_err());
        source.last.index -= 1.;
        source.last.value = source.first.value;
        assert!(source.capture().is_err());
        let mut invalid = segment().capture().unwrap();
        invalid.outgoing.influence = 0.;
        assert!(invalid.save().is_err());
        invalid.outgoing.influence = 50.;
        invalid.incoming.slope = f64::INFINITY;
        assert!(invalid.save().is_err());
        let invalid_target = Selection::new("project".into(), 8, &[13, 21]).unwrap();
        assert!(segment()
            .capture()
            .unwrap()
            .preview(invalid_target, vec![segment()])
            .is_err());
        assert!(segment()
            .capture()
            .unwrap()
            .preview(target(13), vec![])
            .is_err());
    }

    #[test]
    fn previews_every_selected_interval_with_its_own_rate() {
        let curve = segment().capture().unwrap();
        let mut second = segment();
        second.first.index = 5.;
        second.last.index = 6.;
        second.first.time = 20.;
        second.last.time = 22.;
        second.first.value = -50.;
        second.last.value = 110.;
        second.samples = [30., 55., 80.];
        let plan = curve
            .preview(target(13), vec![segment(), second.clone()])
            .unwrap();
        assert_eq!(plan.changes.segments.len(), 2);
        assert_eq!(plan.changes.segments[0].before, segment());
        assert_eq!(plan.changes.segments[1].before, second);
        // The second interval runs four times faster, so its speeds scale up.
        let first = plan.changes.segments[0].outgoing.speed;
        let second_speed = plan.changes.segments[1].outgoing.speed;
        assert!(second_speed.abs() > first.abs());
        // One invalid interval rejects the whole preview instead of shrinking targets.
        let mut invalid = segment();
        invalid.last.value = invalid.first.value;
        assert!(curve.preview(target(13), vec![segment(), invalid]).is_err());
    }
}
