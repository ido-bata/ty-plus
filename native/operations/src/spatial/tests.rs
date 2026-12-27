use super::*;
use Axis::{Horizontal, Vertical};
use Edge::{End, Middle, Start};
use Reference::{Composition, Selection as Selected};

fn vector(xy: Point) -> Vector {
    Vector { xy, z: None }
}

fn layer(id: u32, index: u32, position: Point) -> Layer {
    Layer {
        id,
        index,
        source: Bounds {
            min: [0., 0.],
            max: [100., 100.],
        },
        position: vector(position),
        anchor: vector([50., 50.]),
        scale: vector([100., 100.]),
        rotation: 0.,
    }
}

fn scene(layers: Vec<Layer>) -> Scene {
    let ids = layers.iter().map(|layer| layer.id).collect::<Vec<_>>();
    Scene {
        target: Selection::new("Project".into(), 7, &ids).unwrap(),
        time: 1.25,
        size: [320., 240.],
        layers,
    }
}

fn align_scene() -> Scene {
    scene(vec![layer(4, 1, [120., 120.]), layer(6, 0, [260., 200.])])
}

fn anchor_layer() -> Layer {
    let mut solid = layer(8, 0, [160., 120.]);
    solid.source.max = [200., 150.];
    solid.anchor.xy = [100., 75.];
    solid
}

#[test]
fn old_left_align_example_and_both_references_cover_all_six_directions() {
    let scene = align_scene();
    let plan = Operation::Align(Horizontal, Start, Selected)
        .plan(&scene)
        .unwrap();
    assert_eq!(plan.changes.edits[1].after.position.xy, [120., 200.]);
    assert_eq!(plan.changes.edits[0].after, scene.layers[0]);
    for axis in [Horizontal, Vertical] {
        let i = axis.component();
        for edge in [Start, Middle, End] {
            let selected = Operation::Align(axis, edge, Selected).plan(&scene).unwrap();
            let rows = &selected.changes.edits;
            assert_eq!(
                rows[0].after.bounds().unwrap().at(i, edge),
                rows[1].after.bounds().unwrap().at(i, edge)
            );
            let comp = Operation::Align(axis, edge, Composition)
                .plan(&scene)
                .unwrap();
            let target = Bounds {
                min: [0., 0.],
                max: scene.size,
            }
            .at(i, edge);
            for edit in comp.changes.edits {
                assert_eq!(edit.after.bounds().unwrap().at(i, edge), target);
                assert_eq!(edit.before.anchor, edit.after.anchor);
                assert_eq!(
                    edit.before.position.xy[1 - i],
                    edit.after.position.xy[1 - i]
                );
            }
        }
    }
}

#[test]
fn distribution_orders_centers_by_position_and_keeps_only_the_extremes_fixed() {
    let scene = scene(vec![
        layer(9, 2, [60., 90.]),
        layer(8, 0, [210., 30.]),
        layer(6, 1, [10., 230.]),
    ]);
    for (axis, expected) in [(Horizontal, [110., 90.]), (Vertical, [60., 130.])] {
        let plan = Operation::Distribute(axis).plan(&scene).unwrap();
        let edits = &plan.changes.edits;
        assert_eq!(edits[0].after.position.xy, expected);
        assert_eq!(edits[1].before, edits[1].after);
        assert_eq!(edits[2].before, edits[2].after);
    }
    assert!(Operation::Distribute(Horizontal)
        .plan(&align_scene())
        .is_err());
}

#[test]
fn top_left_keeps_the_old_picture_even_with_rotation_and_mirrored_scale() {
    let mut solid = anchor_layer();
    let action = Operation::Anchor([Start, Start], Selected);
    let plan = action.plan(&scene(vec![solid])).unwrap();
    let fixed = plan.changes.edits[0].after;
    assert_eq!(fixed.anchor.xy, [0., 0.]);
    assert_eq!(fixed.position.xy, [60., 45.]);
    assert_eq!(fixed.corners(), solid.corners());
    solid.rotation = 90.;
    solid.scale.xy = [-200., 50.];
    solid.position.z = Some(42.);
    let plan = action.plan(&scene(vec![solid])).unwrap();
    let fixed = plan.changes.edits[0].after;
    assert!(close(fixed.position.xy, [197.5, 320.]));
    assert_eq!(fixed.position.z, Some(42.));
    let plan = Operation::Anchor([Start, Start], Composition)
        .plan(&scene(vec![solid]))
        .unwrap();
    let fixed = plan.changes.edits[0].after;
    assert_eq!(fixed.position.xy, [0., 0.]);
    assert!(close(fixed.anchor.xy, [160., 395.]));
    let plan = Operation::Align(Horizontal, End, Composition)
        .plan(&scene(vec![solid]))
        .unwrap();
    assert!(close(
        plan.changes.edits[0].after.position.xy,
        [282.5, 120.]
    ));
}

#[test]
fn nine_anchors_apply_to_every_selected_layer_without_moving_any_source_corner() {
    let mut rotated = anchor_layer();
    rotated.rotation = -31.;
    rotated.scale.xy = [45., -120.];
    rotated.source.min = [-5., -11.];
    rotated.position.xy = [81., 74.];
    let mut second = layer(15, 1, [31., 14.]);
    second.anchor.xy = [9., 27.];
    let mut scene = scene(vec![rotated, second]);
    for horizontal in [Start, Middle, End] {
        for vertical in [Start, Middle, End] {
            for reference in [Selected, Composition] {
                let plan = Operation::Anchor([horizontal, vertical], reference)
                    .plan(&scene)
                    .unwrap();
                assert_eq!(plan.changes.edits.len(), 2);
                for edit in plan.changes.edits {
                    for (a, b) in edit.before.corners().into_iter().zip(edit.after.corners()) {
                        assert!(close(a, b));
                    }
                }
            }
        }
    }
    scene.layers[1].scale.xy[1] = 0.;
    assert!(Operation::Anchor([End, End], Selected)
        .plan(&scene)
        .unwrap_err()
        .contains("Layer 2"));
}

struct Host {
    scene: Scene,
    calls: Vec<(u32, Channel)>,
    fail: Option<usize>,
    lose_readback: bool,
}

impl Host {
    fn new(scene: Scene) -> Self {
        Self {
            scene,
            calls: vec![],
            fail: None,
            lose_readback: false,
        }
    }
}

impl Transforms for Host {
    fn read(&self) -> Result<Scene, String> {
        if self.lose_readback && !self.calls.is_empty() {
            return Err("read failed".into());
        }
        Ok(self.scene.clone())
    }

    fn set(&mut self, id: u32, channel: Channel, value: Vector) -> Result<(), String> {
        self.calls.push((id, channel));
        if self.fail == Some(self.calls.len()) {
            return Err("set failed".into());
        }
        let row = self
            .scene
            .layers
            .iter_mut()
            .find(|layer| layer.id == id)
            .unwrap();
        match channel {
            Channel::Position => row.position = value,
            Channel::Anchor => row.anchor = value,
        }
        Ok(())
    }
}

#[test]
fn any_change_between_review_and_write_stops_before_the_first_setter() {
    let shown = align_scene();
    let plan = Operation::Align(Horizontal, Start, Selected)
        .plan(&shown)
        .unwrap();
    let changes: [fn(&mut Scene); 10] = [
        |s| s.time += 1.,
        |s| s.size[0] += 1.,
        |s| s.target.comp.id += 1,
        |s| s.layers[0].index += 1,
        |s| s.layers[0].id = 51,
        |s| s.layers[0].scale.xy[0] = 0.,
        |s| s.layers[0].rotation = 1.,
        |s| s.layers[0].source.min[0] = f64::NAN,
        |s| s.layers[1].position.xy[1] += 10.,
        |s| s.layers[1].anchor.xy[1] += 10.,
    ];
    for change in changes {
        let mut host = Host::new(shown.clone());
        change(&mut host.scene);
        assert!(matches!(
            write(&mut host, &plan),
            Err(Failure::Unchanged(_))
        ));
        assert!(host.calls.is_empty());
    }
    let mut host = Host::new(shown);
    assert_eq!(write(&mut host, &plan), Ok(1));
    assert_eq!(host.calls, [(6, Channel::Position)]);
    assert!(matches!(
        write(&mut host, &plan),
        Err(Failure::Unchanged(_))
    ));
    assert_eq!(host.calls.len(), 1);
}

#[test]
fn a_failed_or_unverifiable_anchor_write_never_reports_success() {
    let original = scene(vec![anchor_layer(), layer(5, 1, [45., 25.])]);
    let plan = Operation::Anchor([Start, Start], Selected)
        .plan(&original)
        .unwrap();
    let mut host = Host::new(original.clone());
    host.fail = Some(1);
    assert!(matches!(
        write(&mut host, &plan),
        Err(Failure::Unchanged(_))
    ));
    assert_eq!(host.scene, original);
    let mut host = Host::new(original.clone());
    host.fail = Some(2);
    assert!(matches!(write(&mut host, &plan), Err(Failure::Partial(_))));
    assert_eq!(host.calls, [(8, Channel::Anchor), (8, Channel::Position)]);
    assert_eq!(host.scene.layers[1], original.layers[1]);
    let mut host = Host::new(original);
    host.lose_readback = true;
    assert!(matches!(write(&mut host, &plan), Err(Failure::Unknown(_))));
}
