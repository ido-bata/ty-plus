//! Static, independent 2D transforms in square-pixel compositions.
//! Bounds describe sourceRectAtTime(false), not the rendered alpha or effects.
use crate::{selection::Selection, Plan};
use std::collections::BTreeSet;

pub type Point = [f64; 2];

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Vector {
    pub xy: Point,
    /// Some host streams retain a third component even on a 2D layer.
    pub z: Option<f64>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Bounds {
    pub min: Point,
    pub max: Point,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Layer {
    pub id: u32,
    pub index: u32,
    pub source: Bounds,
    pub anchor: Vector,
    pub position: Vector,
    pub scale: Vector,
    pub rotation: f64,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Scene {
    pub target: Selection,
    pub size: Point,
    pub time: f64,
    pub layers: Vec<Layer>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Axis {
    Horizontal,
    Vertical,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Edge {
    Start,
    Middle,
    End,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reference {
    Selection,
    Composition,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Operation {
    Align(Axis, Edge, Reference),
    Distribute(Axis),
    Anchor([Edge; 2], Reference),
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Edit {
    pub before: Layer,
    pub after: Layer,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Changes {
    pub size: Point,
    pub time: f64,
    pub edits: Vec<Edit>,
}

pub type Arrangement = Plan<Operation, Changes>;

impl Axis {
    fn component(self) -> usize {
        match self {
            Self::Horizontal => 0,
            Self::Vertical => 1,
        }
    }
}

impl Bounds {
    fn at(self, axis: usize, edge: Edge) -> f64 {
        match edge {
            Edge::Start => self.min[axis],
            Edge::Middle => 0.5 * self.min[axis] + 0.5 * self.max[axis],
            Edge::End => self.max[axis],
        }
    }

    fn point(self, edges: [Edge; 2]) -> Point {
        [self.at(0, edges[0]), self.at(1, edges[1])]
    }

    fn union(self, other: Self) -> Self {
        Self {
            min: std::array::from_fn(|i| self.min[i].min(other.min[i])),
            max: std::array::from_fn(|i| self.max[i].max(other.max[i])),
        }
    }

    fn valid(self) -> bool {
        (0..2).all(|i| {
            self.min[i].is_finite() && self.max[i].is_finite() && self.max[i] > self.min[i]
        })
    }
}

fn close(a: Point, b: Point) -> bool {
    (0..2).all(|i| (a[i] - b[i]).abs() <= 1e-6)
}

impl Layer {
    // AE composition Y increases downward. Positive rotation is clockwise.
    fn project(self, point: Point) -> Point {
        let (s, c) = self.rotation.rem_euclid(360.).to_radians().sin_cos();
        let [x, y]: Point =
            std::array::from_fn(|i| (point[i] - self.anchor.xy[i]) * (self.scale.xy[i] / 100.));
        [
            self.position.xy[0] + x * c - y * s,
            self.position.xy[1] + x * s + y * c,
        ]
    }

    fn unproject(self, point: Point) -> Point {
        let (s, c) = self.rotation.rem_euclid(360.).to_radians().sin_cos();
        let [x, y]: Point = std::array::from_fn(|i| point[i] - self.position.xy[i]);
        [
            self.anchor.xy[0] + (x * c + y * s) / (self.scale.xy[0] / 100.),
            self.anchor.xy[1] + (y * c - x * s) / (self.scale.xy[1] / 100.),
        ]
    }

    fn corners(self) -> [Point; 4] {
        let [left, top] = self.source.min;
        let [right, bottom] = self.source.max;
        [[left, top], [right, top], [left, bottom], [right, bottom]]
            .map(|point| self.project(point))
    }

    fn bounds(self) -> Result<Bounds, &'static str> {
        if !self.source.valid()
            || !self.rotation.is_finite()
            || [self.position, self.anchor, self.scale]
                .iter()
                .any(|v| !v.xy.iter().all(|x| x.is_finite()) || v.z.is_some_and(|z| !z.is_finite()))
        {
            return Err("Cannot verify the source rectangle or transform.");
        }
        if self.scale.xy.contains(&0.) {
            return Err("Zero scale has no inverse.");
        }
        let corners = self.corners();
        if !corners.iter().flatten().all(|v| v.is_finite()) {
            return Err("Transform exceeds the supported range.");
        }
        let mut bounds = Bounds {
            min: corners[0],
            max: corners[0],
        };
        for point in corners {
            bounds = bounds.union(Bounds {
                min: point,
                max: point,
            });
        }
        if !bounds.valid() {
            return Err("The transformed source has no measurable area.");
        }
        Ok(bounds)
    }
}

impl Operation {
    pub fn plan(self, scene: &Scene) -> Result<Arrangement, String> {
        let count = scene.layers.len();
        if count == 0 {
            return Err("Select at least one 2D layer.".into());
        }
        let comp = Bounds {
            min: [0., 0.],
            max: scene.size,
        };
        let selected: BTreeSet<_> = scene.layers.iter().map(|layer| layer.id).collect();
        if !comp.valid()
            || !scene.time.is_finite()
            || scene.target.comp.id == 0
            || scene.target.comp.project.is_empty()
            || selected.contains(&0)
            || selected != scene.target.layers
            || selected.len() != count
            || scene
                .layers
                .iter()
                .map(|l| l.index)
                .collect::<BTreeSet<_>>()
                .len()
                != count
        {
            return Err("Cannot verify the full selection and composition.".into());
        }
        let mut bounds = Vec::with_capacity(count);
        for layer in &scene.layers {
            bounds.push(
                layer
                    .bounds()
                    .map_err(|reason| format!("Layer {} · {reason}", u64::from(layer.index) + 1))?,
            );
        }
        let mut edits: Vec<_> = scene
            .layers
            .iter()
            .map(|&before| Edit {
                before,
                after: before,
            })
            .collect();
        match self {
            Self::Align(axis, edge, reference) => {
                let i = axis.component();
                let target = match reference {
                    Reference::Composition => comp,
                    Reference::Selection if count < 2 => {
                        return Err("Select two or more layers, or align to the comp.".into())
                    }
                    Reference::Selection => bounds.iter().copied().fold(bounds[0], Bounds::union),
                };
                for (edit, layer) in edits.iter_mut().zip(bounds) {
                    let desired = target.at(i, edge);
                    edit.after.position.xy[i] += desired - layer.at(i, edge);
                    if (edit.after.bounds()?.at(i, edge) - desired).abs() > 1e-6 {
                        return Err(
                            "Cannot represent this alignment at the current precision.".into()
                        );
                    }
                }
            }
            Self::Distribute(axis) => {
                if count < 3 {
                    return Err("Select at least three layers to distribute their centers.".into());
                }
                let i = axis.component();
                let center = |index: usize| bounds[index].at(i, Edge::Middle);
                let mut order: Vec<_> = (0..count).collect();
                order.sort_by(|&a, &b| {
                    center(a)
                        .total_cmp(&center(b))
                        .then(scene.layers[a].index.cmp(&scene.layers[b].index))
                });
                let start = center(order[0]);
                let end = center(order[count - 1]);
                let step = (end - start) / (count - 1) as f64;
                // The two extremes must remain exactly as they were.
                for (rank, &index) in order.iter().enumerate().take(count - 1).skip(1) {
                    let desired = start + rank as f64 * step;
                    edits[index].after.position.xy[i] += desired - center(index);
                    if (edits[index].after.bounds()?.at(i, Edge::Middle) - desired).abs() > 1e-6 {
                        return Err(
                            "Cannot represent even spacing at the current precision.".into()
                        );
                    }
                }
            }
            Self::Anchor(point, reference) => {
                for edit in &mut edits {
                    let before = edit.before;
                    let after = &mut edit.after;
                    match reference {
                        Reference::Selection => {
                            after.anchor.xy = before.source.point(point);
                            after.position.xy = before.project(after.anchor.xy);
                        }
                        Reference::Composition => {
                            after.position.xy = comp.point(point);
                            after.anchor.xy = before.unproject(after.position.xy);
                        }
                    }
                    if !before
                        .corners()
                        .into_iter()
                        .zip(after.corners())
                        .all(|(a, b)| close(a, b))
                    {
                        return Err(
                            "Cannot preserve all four source corners at this precision.".into()
                        );
                    }
                }
            }
        }
        for edit in &mut edits {
            edit.after.bounds()?;
            if close(edit.before.position.xy, edit.after.position.xy)
                && close(edit.before.anchor.xy, edit.after.anchor.xy)
            {
                edit.after = edit.before;
            }
        }
        if edits.iter().all(|edit| edit.before == edit.after) {
            return Err("The selected layers already match.".into());
        }
        Ok(Plan {
            definition: self,
            target: scene.target.clone(),
            changes: Changes {
                time: scene.time,
                size: scene.size,
                edits,
            },
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    Position,
    Anchor,
}

pub trait Transforms {
    fn read(&self) -> Result<Scene, String>;
    fn set(&mut self, id: u32, channel: Channel, value: Vector) -> Result<(), String>;
}

#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
    Unchanged(String),
    Partial(String),
    Unknown(String),
}

fn verify(before: &Scene, expected: &Scene, actual: &Scene) -> bool {
    if expected.target != actual.target
        || expected.size != actual.size
        || expected.time != actual.time
        || expected.layers.len() != actual.layers.len()
    {
        return false;
    }
    expected
        .layers
        .iter()
        .zip(&actual.layers)
        .zip(&before.layers)
        .all(|((layer, observed), old)| {
            let mut row = *observed;
            if !close(layer.position.xy, row.position.xy)
                || !close(layer.anchor.xy, row.anchor.xy)
                || (old.position == layer.position && row.position != old.position)
                || (old.anchor == layer.anchor && row.anchor != old.anchor)
                || !layer
                    .corners()
                    .into_iter()
                    .zip(row.corners())
                    .all(|(a, b)| close(a, b))
            {
                return false;
            }
            row.position.xy = layer.position.xy;
            row.anchor.xy = layer.anchor.xy;
            row == *layer
        })
}

/// Called inside a single host Undo group. Resolve every selected layer again
/// before the first setter. Never continue after a rejected or ambiguous write.
pub fn write(host: &mut impl Transforms, plan: &Arrangement) -> Result<usize, Failure> {
    let before = host.read().map_err(Failure::Unchanged)?;
    if plan.definition.plan(&before).map_err(Failure::Unchanged)? != *plan {
        return Err(Failure::Unchanged(
            "Selection or geometry changed. Review again.".into(),
        ));
    }
    let mut expected = before.clone();
    let mut count = 0;
    for (row, edit) in expected.layers.iter_mut().zip(&plan.changes.edits) {
        if edit.before == edit.after {
            continue;
        }
        for (channel, old, new) in [
            (Channel::Anchor, row.anchor, edit.after.anchor),
            (Channel::Position, row.position, edit.after.position),
        ] {
            if old != new {
                if let Err(reason) = host.set(row.id, channel, new) {
                    let message = format!("Layer {} · {reason}", u64::from(row.index) + 1);
                    return Err(match host.read() {
                        Ok(observed) if observed == before => Failure::Unchanged(message),
                        Ok(observed)
                            if observed.target == before.target
                                && observed.time == before.time
                                && observed.size == before.size =>
                        {
                            Failure::Partial(message)
                        }
                        _ => Failure::Unknown(message),
                    });
                }
            }
        }
        *row = edit.after;
        count += 1;
    }
    let actual = host.read().map_err(Failure::Unknown)?;
    if actual == before {
        return Err(Failure::Unchanged(
            "No transform changed. Check the layer selection.".into(),
        ));
    }
    if !verify(&before, &expected, &actual) {
        return Err(Failure::Unknown(
            "The selected transforms did not match the preview.".into(),
        ));
    }
    Ok(count)
}

#[cfg(test)]
mod tests;
