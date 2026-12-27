//! aepic owns all transform reads and writes. The bridge never sets a property.
use super::arrange::{self, Mode, Parameters};
use super::tr;
use crate::editing::{Controls, Failed, Host};
#[cfg(test)]
use crate::fixture::{spatial_apply as apply, spatial_scene as snapshot};
#[cfg(not(test))]
use crate::{editing::unchanged, generated::scripts};
#[cfg(not(test))]
use aepic_core::{AeContext, Layer, Property, ScriptContext, StreamValue};
use cpui::Ui;
#[cfg(not(test))]
use std::collections::BTreeMap;
#[cfg(not(test))]
use ty_plus_operations::spatial::{self, Bounds, Channel, Failure, Transforms, Vector};
use ty_plus_operations::spatial::{Arrangement, Scene};
use ty_plus_tiles::reason;

#[cfg(not(test))]
fn vector(value: StreamValue) -> Result<Vector, Failed> {
    match value {
        StreamValue::Vec2(xy) => Ok(Vector { xy, z: None }),
        StreamValue::Vec3([x, y, z]) => Ok(Vector {
            xy: [x, y],
            z: Some(z),
        }),
        _ => Err(unchanged("Cannot read a transform vector.")),
    }
}

#[cfg(not(test))]
fn snapshot(host: &Host<'_>) -> Result<Scene, Failed> {
    let ctx = host.ctx;
    if host.layers.is_empty() {
        return Err(unchanged("Select at least one 2D layer."));
    }
    let geometry = scripts::read_spatial(
        &ScriptContext::new(host.ae),
        host.target.comp.id.into(),
        host.target.layers.iter().copied().map(f64::from).collect(),
    )
    .map_err(|_| unchanged("Could not check source bounds and transform dependencies."))?;
    if !geometry.reason.is_empty() {
        return Err(Failed::Unchanged(geometry.reason));
    }
    if geometry.rows.len() != host.layers.len() || !geometry.time.is_finite() {
        return Err(Failed::Changed);
    }
    let (width, height) = host.comp.dimensions(ctx).map_err(|_| Failed::NoTarget)?;
    let mut layers = Vec::with_capacity(host.layers.len());
    for ((&id, layer), rect) in host.layers.iter().zip(geometry.rows) {
        let index = u32::try_from(layer.index(ctx).map_err(|_| Failed::Changed)?)
            .map_err(|_| Failed::Changed)?;
        if rect.id != f64::from(id) || rect.index != f64::from(index) {
            return Err(Failed::Changed);
        }
        let bad = |_| Failed::Unchanged(format!("Cannot verify layer {}.", u64::from(index) + 1));
        if layer.locked(ctx).map_err(bad)? {
            return Err(unchanged("Unlock all selected layers."));
        }
        let read = |property| {
            if !layer
                .property_keyframes(ctx, property)
                .map_err(bad)?
                .is_empty()
            {
                return Err(unchanged("Animated transforms require keyframe editing."));
            }
            layer
                .property_value(ctx, property, geometry.time)
                .map_err(bad)
        };
        let StreamValue::Scalar(rotation) = read(Property::Rotation)? else {
            return Err(unchanged("Cannot verify 2D rotation."));
        };
        layers.push(spatial::Layer {
            id,
            index,
            source: Bounds {
                min: [rect.left, rect.top],
                max: [rect.left + rect.width, rect.top + rect.height],
            },
            position: vector(read(Property::Position)?)?,
            anchor: vector(read(Property::AnchorPoint)?)?,
            scale: vector(read(Property::Scale)?)?,
            rotation,
        });
    }
    Ok(Scene {
        target: host.target.clone(),
        size: [width.into(), height.into()],
        time: geometry.time,
        layers,
    })
}

fn resolve(host: &Host<'_>, shown: &Arrangement) -> Result<Arrangement, Failed> {
    shown
        .definition
        .plan(&snapshot(host)?)
        .map_err(Failed::Unchanged)
}

#[cfg(not(test))]
struct Streams<'a> {
    ctx: &'a AeContext,
    layers: BTreeMap<u32, Layer>,
    time: f64,
}

#[cfg(not(test))]
impl Transforms for Streams<'_> {
    fn read(&self) -> Result<Scene, String> {
        let ctx = self.ctx.clone();
        self.ctx
            .call(move |ae| {
                Ok(Host::current(ae, &ctx)
                    .and_then(|host| snapshot(&host))
                    .map_err(reason))
            })
            .map_err(|_| "Cannot verify layer transforms.".to_owned())?
    }

    fn set(&mut self, id: u32, channel: Channel, value: Vector) -> Result<(), String> {
        let property = match channel {
            Channel::Position => Property::Position,
            Channel::Anchor => Property::AnchorPoint,
        };
        let [x, y] = value.xy;
        let data = match value.z {
            Some(z) => StreamValue::Vec3([x, y, z]),
            None => StreamValue::Vec2([x, y]),
        };
        self.layers
            .get(&id)
            .ok_or("The selected layer is missing.")?
            .set_property(self.ctx, property, data, self.time, false)
            .map_err(|_| format!("AE did not confirm the {property:?} write."))
    }
}

#[cfg(not(test))]
fn apply(host: &Host<'_>, plan: Arrangement) -> Result<String, Failed> {
    let layers = host.layers.clone();
    let action = match plan.definition {
        spatial::Operation::Anchor(..) => "Ty Plus Move Anchors",
        spatial::Operation::Align(..) => "Ty Plus Align Positions",
        spatial::Operation::Distribute(_) => "Ty Plus Distribute Centers",
    };
    let result = host
        .ctx
        .with_undo_group(action, move |ctx| {
            let mut streams = Streams {
                ctx,
                layers,
                time: plan.changes.time,
            };
            Ok(spatial::write(&mut streams, &plan))
        })
        .map_err(|_| Failed::Unknown("Check the layer transforms and Undo history.".into()))?;
    match result {
        Ok(1) => Ok("Updated one layer.".into()),
        Ok(count) => Ok(format!("Updated {count} layers.")),
        Err(Failure::Unchanged(reason)) => Err(Failed::Unchanged(reason)),
        Err(Failure::Partial(reason)) => Err(Failed::Partial(format!("{reason} Use Undo in AE."))),
        Err(Failure::Unknown(reason)) => Err(Failed::Unknown(reason)),
    }
}

#[derive(Default)]
pub struct Editor {
    parameters: Parameters,
    pad: arrange::Pad,
    preview: Option<Result<Scene, String>>,
    revision: u64,
    status: String,
}

impl Editor {
    pub fn invalidate(&mut self) {
        self.pad.reset();
        self.preview = None;
        self.status.clear();
    }

    pub fn ui(
        &mut self,
        ui: &mut Ui<'_>,
        controls: &mut Controls<'_>,
        mode: Mode,
        gestures: Option<ty_plus_tiles::preferences::Preferences>,
    ) {
        ui.heading(tr(
            ui,
            if mode == Mode::Anchor {
                "Move anchors"
            } else {
                "Arrange 2D layers"
            },
        ))
        .w_fill();
        if controls.busy() {
            self.invalidate();
            ui.text(tr(ui, "Wait for the current edit to finish."))
                .w_fill();
            return;
        }
        let before = self.parameters;
        let _ = self.parameters.controls(ui, mode);
        if controls.changed() {
            self.pad.reset();
        }
        self.pad.ui(ui, mode, gestures, &mut self.parameters);
        let refresh = ui.button(tr(ui, "Refresh geometry")).w_fill().clicked()
            || controls.changed()
            || self.preview.is_none();
        if refresh {
            self.preview = Some(controls.inspect(snapshot).map_err(reason));
        }
        let updated = refresh || before != self.parameters;
        if updated {
            self.revision = self.revision.wrapping_add(1);
            self.status.clear();
        }
        let Some(operation) = self.parameters.operation(mode) else {
            return;
        };
        let preview = match &self.preview {
            Some(Ok(scene)) => operation.plan(scene),
            Some(Err(error)) => Err(error.clone()),
            None => return,
        };
        match preview {
            Err(message) => {
                ui.text(tr(ui, &message)).w_fill();
            }
            Ok(plan) => {
                let button = arrange::review(ui, &plan, self.revision, controls.busy());
                if button.clicked() && !updated {
                    match controls.submit(plan, resolve, apply) {
                        Ok(()) => self.invalidate(),
                        Err(error) => self.status = reason(error),
                    }
                }
            }
        }
        if !self.status.is_empty() {
            ui.text(tr(ui, &self.status)).w_fill();
        }
    }
}
