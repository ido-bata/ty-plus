//! Exercise the production parameter controls, preview and save slot without loading AE.
#[path = "../../panel/src/ui/animation/curve_review.rs"]
mod curve_review;
#[path = "../../panel/src/ui/animation/fade.rs"]
mod fade;
#[path = "../../panel/src/ui/navigation.rs"]
mod navigation;

use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
use std::path::PathBuf;
use ty_plus_operations::{
    motion::{Conflict, Motion, MotionPlan, Order, Snapshot, Source},
    selection::Selection,
    Definition,
};
use ty_plus_tiles::{settings::Settings, Panel};

#[test]
fn read_both_speeds_and_scroll_to_the_only_easing_commit() {
    use ty_plus_operations::easing::{Curve, EasingPlan, Handle, Key, Kind, Segment, Side};
    struct Transfer {
        plan: EasingPlan,
        cancel: Rect,
        apply: Rect,
        writes: usize,
    }
    impl App for Transfer {
        fn ui(&mut self, ui: &mut Ui<'_>) {
            ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
                ui.text("選択した字幕の速度カーブを次の区間に転写".repeat(4))
                    .w_fill();
                let [cancel, apply] = curve_review::confirm(ui, &self.plan, false);
                self.cancel = cancel.rect();
                self.apply = apply.rect();
                self.writes += usize::from(apply.clicked());
            });
        }
    }
    let ease = |slope| Handle {
        kind: Kind::Bezier,
        slope,
        influence: 100. / 3.,
    };
    let curve = Curve {
        outgoing: ease(0.6),
        incoming: ease(0.3),
        label: None,
    };
    let side = Side {
        kind: Kind::Linear,
        speed: 0.,
        influence: 100. / 3.,
    };
    let key = |index, time, value| Key {
        index,
        time,
        value,
        incoming: side,
        outgoing: side,
    };
    let segment = Segment {
        stream: "Opacity".into(),
        first: key(1., 9., 90.),
        last: key(2., 13., 80.),
        samples: [87.5, 85., 82.5],
    };
    let plan = curve
        .preview(Selection::new("B".into(), 17, &[6]).unwrap(), vec![segment])
        .unwrap();
    let summary = curve_review::summary(&plan);
    assert!(summary[0].contains("Comp ID 17 · Layer ID 6"));
    assert!(summary[1].contains("-1.5000"));
    assert!(summary[2].contains("-0.7500"));
    for width in [240., 360., 600.] {
        for scale in [1., 2.] {
            let mut app = Transfer {
                plan: plan.clone(),
                cancel: Rect::default(),
                apply: Rect::default(),
                writes: 0,
            };
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, 148., scale).unwrap();
            for _ in 0..3 {
                ctx.frame(&mut surface, &mut app);
            }
            ctx.input.pointer = Some((width / 2., 85.));
            for _ in 0..9 {
                ctx.input.scroll = 90.;
                ctx.frame(&mut surface, &mut app);
            }
            ctx.frame(&mut surface, &mut app);
            assert_eq!(app.writes, 0);
            let r = app.apply;
            assert!(
                r.y >= 0.
                    && r.bottom() <= 148.5
                    && r.w > 120.
                    && r.h > 0.
                    && r.right() <= width + 0.5,
                "{width}@{scale} {r:?}"
            );
            assert!(app.cancel.bottom() <= r.y);
            ctx.input.pointer = Some((r.x + r.w / 2., r.y + r.h / 2.));
            ctx.input.pressed = true;
            ctx.input.down = true;
            ctx.frame(&mut surface, &mut app);
            ctx.input.down = false;
            ctx.input.released = true;
            ctx.frame(&mut surface, &mut app);
            ctx.frame(&mut surface, &mut app);
            assert_eq!(app.writes, 1);
        }
    }
}

struct Editor {
    root: PathBuf,
    motion: Motion,
    selection: Snapshot,
    regions: [Rect; 4],
    lines: Vec<String>,
    writes: Vec<MotionPlan>,
    panel: Panel,
    busy: bool,
    apply_focused: bool,
}

impl App for Editor {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
            ui.text("長い字幕のフェードと配置を調整する設定を他の選択で再利用")
                .w_fill();
            let settings = Settings::read(&self.root);
            let saved = settings.get("motion").unwrap();
            let [load, save] = fade::saved(ui, saved.is_some(), self.busy);
            if load.clicked() {
                self.motion = Motion::load(saved.unwrap()).unwrap();
            }
            if save.clicked() {
                settings
                    .replace("motion", &self.motion.save().unwrap(), || !self.busy)
                    .unwrap();
            }
            let order = fade::parameters(ui, &mut self.motion);
            let preview = self.motion.plan(&self.selection);
            self.lines = fade::summary(&preview);
            let apply = fade::review(ui, &preview, self.busy);
            self.apply_focused = apply.focused();
            self.regions = [load.rect(), save.rect(), order.rect(), apply.rect()];
            if apply.clicked() {
                let request = self.panel.begin(preview.unwrap()).unwrap();
                request
                    .dispatch(
                        |_| self.motion.plan(&self.selection).ok(),
                        |plan| {
                            self.writes.push(plan);
                            Ok(())
                        },
                    )
                    .unwrap();
            }
        });
    }
}

fn selection(comp: u32, fps: f64, base: u32) -> Snapshot {
    let ids = [base, base + 1, base + 2];
    Snapshot {
        target: Selection::new(format!("project-{comp}"), comp, &ids).unwrap(),
        fps,
        duration: 10.,
        layers: ids
            .into_iter()
            .enumerate()
            .map(|(i, id)| Source {
                id,
                index: i as u32,
                in_point: 1.,
                out_point: 5.,
                opacity: Ok([100., 60., 80.][i]),
            })
            .collect(),
    }
}

fn settle(ctx: &mut Context, surface: &mut Offscreen, app: &mut Editor) {
    for _ in 0..3 {
        ctx.frame(surface, app);
    }
}

fn click(ctx: &mut Context, surface: &mut Offscreen, app: &mut Editor, index: usize) {
    let rect = app.regions[index];
    assert!(rect.w > 0. && rect.h > 0., "missing control {index}");
    press(ctx, surface, app, rect);
}

fn press(ctx: &mut Context, surface: &mut Offscreen, app: &mut Editor, rect: Rect) {
    ctx.input.pointer = Some((rect.x + rect.w / 2., rect.y + rect.h / 2.));
    ctx.input.down = true;
    ctx.input.pressed = true;
    ctx.frame(surface, app);
    ctx.input.down = false;
    ctx.input.released = true;
    settle(ctx, surface, app);
}

#[test]
fn review_edit_and_reuse_across_sessions_and_dock_sizes() {
    for width in [240., 360., 600.] {
        for scale in [1., 2.] {
            let scratch = tempfile::tempdir().unwrap();
            let root = ty_plus_workspace::migration::create(scratch.path()).unwrap();
            std::fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
            let editor = |selection| {
                let mut panel = Panel::default();
                panel.set_visible(true);
                Editor {
                    root: root.clone(),
                    motion: Motion::default(),
                    selection,
                    regions: Default::default(),
                    lines: vec![],
                    writes: vec![],
                    panel,
                    busy: false,
                    apply_focused: false,
                }
            };
            let mut app = editor(selection(7, 30., 5));
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, 520., scale).unwrap();
            settle(&mut ctx, &mut surface, &mut app);
            assert!(app.lines[0].contains("7 · 30.000"));
            click(&mut ctx, &mut surface, &mut app, 2);
            assert_eq!(app.motion.order, Order::BottomFirst);
            assert!(app.writes.is_empty());
            click(&mut ctx, &mut surface, &mut app, 1);
            let saved = app.motion;
            for (i, r) in app.regions.iter().enumerate() {
                assert!(
                    r.w > 0.
                        && r.h > 0.
                        && r.x >= 0.
                        && r.right() <= width + 0.5
                        && r.bottom() <= 520.,
                    "{width}@{scale} {i} {r:?}"
                );
                for s in &app.regions[..i] {
                    assert!(
                        s.right() <= r.x
                            || r.right() <= s.x
                            || s.bottom() <= r.y
                            || r.bottom() <= s.y
                    );
                }
            }
            click(&mut ctx, &mut surface, &mut app, 3);
            assert_eq!(app.writes, [saved.plan(&app.selection).unwrap()]);
            let mut app = editor(selection(12, 24., 15));
            let mut ctx = Context::new(Theme::dark());
            settle(&mut ctx, &mut surface, &mut app);
            click(&mut ctx, &mut surface, &mut app, 0);
            assert_eq!(app.motion, saved);
            assert!(app.lines[0].contains("12 · 24.000"));
            assert!(app
                .lines
                .iter()
                .any(|s| s.contains("24.00–30.00") && s.contains("80.00%")));
            assert!(app.writes.is_empty());
            let hit = app.regions[3];
            ctx.input.pointer = Some((hit.x + hit.w / 2., hit.y + hit.h / 2.));
            ctx.input.down = true;
            ctx.input.pressed = true;
            ctx.frame(&mut surface, &mut app);
            app.selection = selection(14, 24., 15);
            settle(&mut ctx, &mut surface, &mut app);
            ctx.input.down = false;
            ctx.input.released = true;
            settle(&mut ctx, &mut surface, &mut app);
            assert!(app.lines[0].contains("14 · 24.000"));
            assert!(
                app.writes.is_empty(),
                "a press for comp 12 must not apply to comp 14"
            );
            // Disabled controls leave the hit-test tree. Replay a press at the
            // previous live position to catch input aimed at a stale preview.
            let prior = app.regions[3];
            assert!(prior.w > 0.);
            app.selection.layers[1].opacity = Err(Conflict::Locked);
            settle(&mut ctx, &mut surface, &mut app);
            assert!(app.lines[0].contains("locked"));
            assert_eq!(app.regions[3].w, 0.);
            press(&mut ctx, &mut surface, &mut app, prior);
            app.selection.target.layers.clear();
            app.selection.layers.clear();
            settle(&mut ctx, &mut surface, &mut app);
            assert!(app.lines[0].contains("Select layers"));
            assert_eq!(app.regions[3].w, 0.);
            press(&mut ctx, &mut surface, &mut app, prior);
            assert!(app.writes.is_empty());
            app.selection = selection(13, 24., 30);
            app.busy = true;
            settle(&mut ctx, &mut surface, &mut app);
            assert_eq!(app.motion, saved);
            assert_eq!(app.regions[3].w, 0.);
            press(&mut ctx, &mut surface, &mut app, prior);
            assert!(app.writes.is_empty());
            app.busy = false;
            ctx.input.pointer = None;
            settle(&mut ctx, &mut surface, &mut app);
            for _ in 0..12 {
                ctx.input.push_key(cpui::Key::Tab);
                settle(&mut ctx, &mut surface, &mut app);
                if app.apply_focused {
                    break;
                }
            }
            assert!(app.apply_focused);
            assert!(app.writes.is_empty());
            ctx.input.push_key(cpui::Key::Space);
            settle(&mut ctx, &mut surface, &mut app);
            assert_eq!(app.writes, [saved.plan(&app.selection).unwrap()]);
            assert_eq!(app.writes[0].target.comp.id, 13);
            assert!(surface.snapshot().pixels.windows(2).any(|p| p[0] != p[1]));
        }
    }
}
