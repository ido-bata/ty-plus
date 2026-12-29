//! Drive the same CPUI inputs, storage guard and request as the panel. No AE or live files.
#[path = "../../panel/src/ui/animation/curve_review.rs"]
mod curve_review;
#[path = "../../panel/src/ui/details.rs"]
mod details;
#[path = "../../panel/src/ui/animation/fade.rs"]
pub mod fade;
#[path = "../../panel/src/ui/preferences/labels.rs"]
pub mod labels;
mod navigation {
    pub use super::labels;
}
#[path = "../../panel/src/ui/quick.rs"]
mod quick;
#[path = "../../panel/src/ui/animation/transfer.rs"]
mod transfer;

use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
use std::{collections::BTreeMap, fs, path::Path};
use ty_plus_operations::{
    easing::{Curve, Handle, Key, Kind, Segment, Side},
    motion::{self, Conflict, Fade, Motion, Opacity, Order, Snapshot, Source},
    selection::Selection,
    Definition,
};
use ty_plus_tiles::{
    library::{self, Edit, Entry, Parameters, Recipe},
    reuse::{self, Origin, Slot},
    settings::Settings,
    Failed, Panel,
};

fn entry(root: &Path, id: &str) -> Entry {
    library::entries(root)
        .unwrap()
        .into_iter()
        .find(|p| p.id == id)
        .unwrap()
}

fn workspace() -> (tempfile::TempDir, std::path::PathBuf, String, String) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    let dir = tempfile::tempdir_in(scratch).unwrap();
    let root = ty_plus_workspace::migration::create(dir.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    let saved = Motion {
        interval: 3,
        duration: 6,
        order: Order::BottomFirst,
    };
    let curve = Curve {
        outgoing: Handle {
            kind: Kind::Bezier,
            slope: 0.75,
            influence: 40.,
        },
        incoming: Handle {
            kind: Kind::Bezier,
            slope: 0.25,
            influence: 30.,
        },
        label: None,
    };
    Settings::read(&root)
        .replace("motion", &saved.save().unwrap(), || root.is_dir())
        .unwrap()
        .replace("easing", &curve.save().unwrap(), || root.is_dir())
        .unwrap();
    let fade = library::capture_settings(&root, "Caption", "motion").unwrap();
    let easing = library::capture_settings(&root, "Caption", "easing").unwrap();
    for id in [&fade, &easing] {
        for panel in [1, 5] {
            library::edit(&root, &entry(&root, id), Edit::Place(panel)).unwrap();
        }
    }
    (dir, root, fade, easing)
}

fn composition(id: u32, fps: f64) -> Snapshot {
    let ids = [id + 10, id + 20];
    Snapshot {
        target: Selection::new(format!("project-{id}"), id, &ids).unwrap(),
        fps,
        duration: 6.,
        layers: ids
            .into_iter()
            .enumerate()
            .map(|(index, id)| Source {
                id,
                index: index as u32,
                in_point: 1.,
                out_point: 4.,
                opacity: Ok([55., 80.][index]),
            })
            .collect(),
    }
}

fn interval() -> Segment {
    let side = Side {
        kind: Kind::Linear,
        speed: -20.,
        influence: 100. / 3.,
    };
    Segment {
        stream: "Opacity".into(),
        first: Key {
            index: 2.,
            time: 2.,
            value: 90.,
            incoming: side,
            outgoing: side,
        },
        last: Key {
            index: 3.,
            time: 6.,
            value: 10.,
            incoming: side,
            outgoing: side,
        },
        samples: [70., 50., 30.],
    }
}

#[derive(Default)]
struct Timeline(BTreeMap<u32, Vec<motion::Key>>);

impl Opacity for Timeline {
    type Error = ();

    fn insert(&mut self, fade: &Fade, time: f64, value: f64) -> Result<(), ()> {
        self.0.entry(fade.id).or_default().push(motion::Key {
            time,
            value,
            linear: false,
        });
        Ok(())
    }

    fn set_linear(&mut self, fade: &Fade, time: f64) -> Result<(), ()> {
        self.0
            .get_mut(&fade.id)
            .ok_or(())?
            .iter_mut()
            .find(|key| key.time == time)
            .ok_or(())?
            .linear = true;
        Ok(())
    }

    fn keys(&self, fade: &Fade) -> Result<Vec<motion::Key>, ()> {
        self.0.get(&fade.id).cloned().ok_or(())
    }
}

struct View {
    quick: bool,
    query: String,
    settings: Settings,
    recipes: Vec<Recipe>,
    regions: BTreeMap<String, Rect>,
    choice: Option<quick::Choice>,
    panel: Panel,
    timeline: Timeline,
    destination: Snapshot,
    keys: Segment,
    preview: transfer::Preview,
    changed: bool,
    lines: Vec<String>,
    calls: usize,
    writes: usize,
    outcome: Option<Result<(), Failed>>,
}

impl View {
    fn open(root: &Path, quick: bool) -> Self {
        let mut panel = Panel::default();
        panel.set_visible(true);
        let recipes = if quick {
            library::named_recipes(root)
        } else {
            library::recipes(root, 5)
        }
        .unwrap();
        Self {
            quick,
            query: String::new(),
            panel,
            recipes,
            settings: Settings::read(root),
            regions: BTreeMap::new(),
            choice: None,
            timeline: Timeline::default(),
            destination: composition(7, 30.),
            keys: interval(),
            preview: transfer::Preview::default(),
            changed: false,
            lines: vec![],
            calls: 0,
            writes: 0,
            outcome: None,
        }
    }

    fn draw(&mut self, ui: &mut Ui<'_>) {
        self.regions.clear();
        let Some(choice) = &mut self.choice else {
            let saved = quick::saved(ui, Ok(&self.settings), self.quick, false, |slot, rect| {
                self.regions.insert(slot.kind().into(), rect);
            });
            if self.quick {
                quick::search(ui, Ok(&self.recipes), &mut self.query);
            }
            let named = quick::named(ui, Ok(&self.recipes), &self.query, false, |id, rect| {
                self.regions.insert(id.into(), rect);
            });
            self.choice = saved.or(named);
            if matches!(
                self.choice.as_ref().map(|c| &c.parameters),
                Some(Parameters::Easing(_))
            ) {
                self.preview.start();
            }
            return;
        };
        let origin = choice.origin.clone();
        match &mut choice.parameters {
            Parameters::Fade(fade) => {
                let preview = fade.plan(&self.destination);
                self.lines = fade::summary(&preview);
                let apply = fade::review(ui, &preview, self.outcome.is_some());
                self.regions.insert("apply".into(), apply.rect());
                if apply.clicked() {
                    let request = self.panel.begin(preview.unwrap()).unwrap();
                    self.outcome = Some(reuse::submit(Some(origin), request, |request| {
                        self.calls += 1;
                        request.try_dispatch(
                            |plan| {
                                plan.definition
                                    .plan(&self.destination)
                                    .map_err(Failed::Unchanged)
                            },
                            |plan| {
                                self.writes += 1;
                                motion::write(&mut self.timeline, &plan.changes)
                                    .map(|_| ())
                                    .map_err(|_| Failed::Unknown("write".into()))
                            },
                        )
                    }));
                }
            }
            Parameters::Easing(curve) => {
                let [reverse, ease] = transfer::shape(ui, curve, false);
                self.regions.insert("reverse".into(), reverse.rect());
                self.regions.insert("ease".into(), ease.rect());
                let id = self.destination.target.comp.id;
                let target = Selection::new(format!("project-{id}"), id, &[id + 10]).unwrap();
                let keys = self.keys.clone();
                let changed = std::mem::take(&mut self.changed);
                let refreshed = self
                    .preview
                    .update(*curve, changed, || {
                        curve
                            .preview(target.clone(), vec![keys.clone()])
                            .map_err(|s| Failed::Unchanged(s.into()))
                    })
                    .unwrap();
                if let Some([cancel, commit]) = self.preview.review(ui, false) {
                    let plan = self.preview.plan().unwrap();
                    self.lines = curve_review::summary(plan);
                    self.lines.extend(transfer::handles(plan));
                    self.regions.insert("cancel".into(), cancel.rect());
                    self.regions.insert("apply".into(), commit.rect());
                    if cancel.clicked() {
                        let _ = self.preview.take();
                    } else if commit.clicked() && !refreshed {
                        let request = self.panel.begin(self.preview.take().unwrap()).unwrap();
                        self.outcome = Some(reuse::submit(Some(origin), request, |request| {
                            self.calls += 1;
                            request.try_dispatch(
                                |p| {
                                    p.definition
                                        .preview(target, vec![keys])
                                        .map_err(|s| Failed::Unchanged(s.into()))
                                },
                                |plan| {
                                    self.writes += 1;
                                    self.keys.first.outgoing = plan.changes.segments[0].outgoing;
                                    self.keys.last.incoming = plan.changes.segments[0].incoming;
                                    Ok(())
                                },
                            )
                        }));
                    }
                }
            }
        }
    }
}

impl App for View {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        ui.scroll()
            .fill()
            .px(8)
            .py(4)
            .gap(6)
            .children(|ui| self.draw(ui));
    }
}

struct Dock {
    ctx: Context,
    surface: Offscreen,
}

impl Dock {
    fn new(view: &mut View, width: f32) -> Self {
        let mut dock = Self {
            ctx: Context::new(Theme::dark()),
            surface: Offscreen::new(width, 660., 1.).unwrap(),
        };
        dock.draw(view);
        dock
    }

    fn draw(&mut self, view: &mut View) {
        for _ in 0..3 {
            self.ctx.frame(&mut self.surface, view);
        }
    }

    fn click(&mut self, view: &mut View, name: &str) {
        let rect = view.regions[name];
        assert!(
            rect.w > 0. && rect.h > 0. && rect.bottom() <= 660.,
            "{name} {rect:?}"
        );
        self.ctx.input.pointer = Some((rect.x + rect.w / 2., rect.y + rect.h / 2.));
        self.ctx.input.down = true;
        self.ctx.input.pressed = true;
        self.ctx.frame(&mut self.surface, view);
        self.ctx.input.down = false;
        self.ctx.input.released = true;
        self.draw(view);
    }
}

#[test]
fn a_damaged_fade_reports_recovery_in_japanese_and_keeps_easing_available() {
    let (_dir, root, _, _) = workspace();
    let slot = root.join(".ty-plus-motion.json");
    let valid = fs::read(&slot).unwrap();
    fs::write(&slot, b"{").unwrap();
    let mut view = View::open(&root, true);
    let mut dock = Dock::new(&mut view, 240.);
    dock.ctx.set_locale(cpui::Locale::ja());
    dock.draw(&mut view);
    assert!(dock
        .ctx
        .accessibility()
        .nodes
        .iter()
        .any(|(_, n)| n.value() == Some("設定の形式を確認し、作業環境を再読込してください。")));
    assert_eq!(view.regions["motion"].w, 0.);
    assert!(view.regions["easing"].w > 0.);
    assert_eq!(fs::read(&slot).unwrap(), b"{");
    assert_eq!((view.calls, view.writes), (0, 0));

    fs::write(&slot, valid).unwrap();
    let mut reopened = View::open(&root, true);
    dock.draw(&mut reopened);
    dock.click(&mut reopened, "motion");
    assert_eq!((reopened.calls, reopened.writes), (0, 0));
    dock.click(&mut reopened, "apply");
    assert_eq!((reopened.calls, reopened.writes), (1, 1));
}

#[test]
fn switching_to_japanese_keeps_the_named_action_and_approval_separate() {
    let (_dir, root, fade, _) = workspace();
    // The author's title happens to match a built-in control in English.
    library::edit(
        &root,
        &entry(&root, &fade),
        Edit::Rename("Saved fade".into()),
    )
    .unwrap();
    for quick in [true, false] {
        let mut view = View::open(&root, quick);
        let mut dock = Dock::new(&mut view, 240.);
        let label =
            |dock: &Dock, name: &str| {
                dock.ctx.accessibility().nodes.iter().any(|(_, n)| {
                    n.role() == cpui::accesskit::Role::Button && n.label() == Some(name)
                })
            };
        assert!(label(&dock, "Saved fade"));
        assert!(label(&dock, "Review easing"));
        dock.ctx.set_locale(cpui::Locale::ja());
        dock.draw(&mut view);
        if quick && std::env::var_os("TY_PLUS_CAPTURE_LAYOUT").is_some() {
            let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/panel-proof");
            fs::create_dir_all(&dir).unwrap();
            let image = dock.surface.snapshot();
            let mut ppm = format!("P6\n{} {}\n255\n", image.width, image.height).into_bytes();
            for color in &image.pixels {
                ppm.extend_from_slice(&color.to_be_bytes()[1..]);
            }
            fs::write(dir.join("quick-ja-240.ppm"), ppm).unwrap();
        }
        for name in [
            "保存したフェード",
            "保存したイーズ",
            "フェードを確認",
            "イーズを確認",
        ] {
            assert!(label(&dock, name), "missing {name}");
        }
        assert!(dock.ctx.accessibility().nodes.iter().any(|(_, n)| {
            n.role() == cpui::accesskit::Role::Label && n.value() == Some("Saved fade")
        }));
        assert!(!label(&dock, "Saved fade"));
        assert_eq!((view.calls, view.writes), (0, 0));
        dock.click(&mut view, &fade);
        assert_eq!((view.calls, view.writes), (0, 0));
        assert!(view.timeline.0.is_empty());
        dock.click(&mut view, "apply");
        assert_eq!((view.calls, view.writes), (1, 1));
        assert_eq!(view.timeline.0.len(), 2);
    }
}

#[test]
fn two_clicks_reuse_each_named_operation_in_a_new_session_without_reentering_values() {
    let (_dir, root, fade, curve) = workspace();
    for (id, is_fade) in [(&fade, true), (&curve, false)] {
        let mut source = View::open(&root, false);
        let mut original = Dock::new(&mut source, 360.);
        original.click(&mut source, id);
        assert!(source.lines[0].contains("Comp ID 7"));
        source.panel.set_visible(false);
        assert_eq!((source.calls, source.writes), (0, 0));
        drop(original);
        drop(source);

        for quick in [false, true] {
            let mut view = View::open(&root, quick);
            view.destination = composition(12, 24.);
            view.keys.last.time = 4.;
            let selected = view.destination.target.clone();
            let untouched = view.keys.clone();
            let mut dock = Dock::new(&mut view, 240.);
            // No intermediate input, new selection or restored approval.
            dock.click(&mut view, id);
            assert!(view.lines[0].contains("Comp ID 12"));
            assert_eq!((view.calls, view.writes), (0, 0));
            assert_eq!(view.keys, untouched);
            assert!(view.timeline.0.is_empty());
            dock.click(&mut view, "apply");
            assert_eq!(view.outcome, Some(Ok(())));
            assert_eq!((view.calls, view.writes), (1, 1));
            assert_eq!(view.destination.target, selected);
            if is_fade {
                assert_eq!(view.timeline.0[&32][1].time, 1.25);
                assert_eq!(view.timeline.0[&22][1].value, 55.);
                assert_eq!(view.keys, untouched);
            } else {
                assert_eq!(view.keys.first.outgoing.speed, -30.);
                assert_eq!(view.keys.last.incoming.speed, -10.);
                assert!(view.timeline.0.is_empty());
            }
        }
    }
}

#[test]
fn imported_named_edits_keep_their_ids_but_never_a_source_selection_or_approval() {
    use ty_plus_tiles::workspace::{Choice, Location};
    let (dir, root, fade, curve) = workspace();
    let base = dir.path().canonicalize().unwrap();
    let prefs = Location::Preferences(base.join("source-prefs"));
    let dest = Location::Preferences(base.join("destination-prefs"));
    let source = prefs.open(Choice::Open(root), || base.is_dir()).unwrap();
    let out = base.join("export");
    let target = base.join("import");
    fs::create_dir(&out).unwrap();
    fs::create_dir(&target).unwrap();
    let mut old = View::open(&source, true);
    Dock::new(&mut old, 360.).click(&mut old, &fade);
    assert!(old.lines[0].contains("Comp ID 7"));
    old.panel.set_visible(false);
    let pack = prefs.export(&source, &out, || base.is_dir()).unwrap();
    let imported = dest
        .open(
            Choice::ImportPack {
                source: pack,
                destination: target,
            },
            || base.is_dir(),
        )
        .unwrap();
    assert_eq!(
        dest.open(Choice::Resume, || base.is_dir()).unwrap(),
        imported
    );
    for (id, quick) in [(&fade, true), (&curve, false)] {
        let mut app = View::open(&imported, quick);
        app.destination = composition(12, 24.);
        app.keys.last.time = 4.;
        let mut dock = Dock::new(&mut app, 240.);
        dock.click(&mut app, id);
        assert!(app.lines[0].contains("Comp ID 12"));
        assert_eq!((app.calls, app.writes), (0, 0));
        dock.click(&mut app, "apply");
        assert_eq!(app.outcome, Some(Ok(())));
        assert_eq!((app.calls, app.writes), (1, 1));
        if quick {
            assert_eq!(app.timeline.0[&32][1].time, 1.25);
            assert_eq!(app.timeline.0[&22][1].value, 55.);
        } else {
            assert_eq!(app.keys.first.outgoing.speed, -30.);
            assert_eq!(app.keys.last.incoming.speed, -10.);
        }
    }
    assert_eq!((old.calls, old.writes), (0, 0));
    assert_eq!(
        prefs.open(Choice::Resume, || base.is_dir()).unwrap(),
        source
    );
}

#[test]
fn saved_and_same_name_fades_share_one_confirmation_on_a_new_composition() {
    let (_dir, root, fade, _) = workspace();
    for quick in [false, true] {
        for button in ["motion", &fade] {
            let mut app = View::open(&root, quick);
            let mut dock = Dock::new(&mut app, 240.);
            dock.click(&mut app, button);
            assert!(app.lines[0].contains("7 · 30.000"));
            assert!(app.lines[1].contains("30.00–36.00"));
            app.destination = composition(12, 24.);
            app.destination.layers[0].opacity = Err(Conflict::Expression);
            dock.draw(&mut app);
            assert!(app.lines[0].contains("expression"));
            assert_eq!(app.regions["apply"].w, 0.);
            assert_eq!((app.calls, app.writes), (0, 0));
            app.destination = composition(12, 24.);
            dock.draw(&mut app);
            assert!(app.lines[0].contains("12 · 24.000"));
            assert!(app.lines[1].contains("24.00–30.00") && app.lines[1].contains("80.00%"));
            assert!(app.lines[2].contains("27.00–33.00") && app.lines[2].contains("55.00%"));
            assert!(app.lines[3].contains("One Undo"));
            assert!(app.timeline.0.is_empty());
            dock.click(&mut app, "apply");
            assert_eq!(app.outcome, Some(Ok(())));
            assert_eq!((app.calls, app.writes), (1, 1));
            assert_eq!(app.timeline.0.len(), 2);
            for (id, start, end, opacity) in [(32, 1., 1.25, 80.), (22, 1.125, 1.375, 55.)] {
                let keys = &app.timeline.0[&id];
                assert_eq!(keys.len(), 2);
                assert_eq!((keys[0].time, keys[0].value), (start, 0.));
                assert_eq!((keys[1].time, keys[1].value), (end, opacity));
                assert!(keys.iter().all(|key| key.linear));
            }
        }
    }
}

#[test]
fn curve_recomputes_on_selection_change_and_only_the_confirmed_inner_sides_change() {
    let (_dir, root, _, easing) = workspace();
    for quick in [false, true] {
        for button in ["easing", &easing] {
            let mut app = View::open(&root, quick);
            let mut dock = Dock::new(&mut app, 360.);
            dock.click(&mut app, button);
            assert!(app.lines[0].contains("Comp ID 7"));
            assert!(app.lines[1].contains("-15.0000") && app.lines[2].contains("-5.0000"));
            assert!(app.lines[3].contains("40.00%") && app.lines[4].contains("30.00%"));
            assert_eq!(app.keys, interval());
            dock.click(&mut app, "reverse");
            assert!(app.lines[1].contains("-5.0000") && app.lines[2].contains("-15.0000"));
            app.destination = composition(12, 24.);
            app.keys.last.time = 4.;
            app.changed = true;
            dock.draw(&mut app);
            assert!(app.lines[0].contains("Comp ID 12"));
            assert!(app.lines[1].contains("-10.0000") && app.lines[2].contains("-30.0000"));
            assert_eq!((app.calls, app.writes), (0, 0));
            let mut expected = app.keys.clone();
            expected.first.outgoing = Side {
                kind: Kind::Bezier,
                speed: -10.,
                influence: 30.,
            };
            expected.last.incoming = Side {
                kind: Kind::Bezier,
                speed: -30.,
                influence: 40.,
            };
            dock.click(&mut app, "apply");
            assert_eq!(app.outcome, Some(Ok(())));
            assert_eq!((app.calls, app.writes), (1, 1));
            assert_eq!(app.keys, expected);
            assert!(app.preview.plan().is_none());
        }
    }
}

#[test]
fn cancellation_and_invalid_destinations_drop_a_previous_curve_preview() {
    let (_dir, root, _, easing) = workspace();
    let mut app = View::open(&root, true);
    let mut dock = Dock::new(&mut app, 240.);
    dock.click(&mut app, &easing);
    dock.click(&mut app, "ease");
    let curve = app.preview.plan().unwrap().definition;
    assert_eq!((curve.outgoing.slope, curve.incoming.slope), (0., 0.));
    dock.click(&mut app, "cancel");
    app.changed = true;
    dock.draw(&mut app);
    assert!(!app.regions.contains_key("apply"));
    assert_eq!((app.calls, app.writes), (0, 0));
    app.preview.start();
    dock.draw(&mut app);
    assert!(app.preview.plan().is_some());
    let failed = app.preview.update(curve, true, || Err(Failed::NoTarget));
    assert_eq!(failed, Err(Failed::NoTarget));
    assert!(app.preview.plan().is_none());
    assert_eq!(app.keys, interval());
}

#[test]
fn replacing_either_slot_rejects_the_review_before_scheduling_the_host() {
    let (_dir, root, _, _) = workspace();
    for slot in [Slot::Fade, Slot::Easing] {
        let mut app = View::open(&root, true);
        let mut dock = Dock::new(&mut app, 360.);
        dock.click(&mut app, slot.kind());
        let replacement = match slot {
            Slot::Fade => Motion::default().save(),
            Slot::Easing => Curve {
                outgoing: Handle::LINEAR,
                incoming: Handle::LINEAR,
                label: None,
            }
            .save(),
        }
        .unwrap();
        Settings::read(&root)
            .replace(slot.kind(), &replacement, || root.is_dir())
            .unwrap();
        dock.click(&mut app, "apply");
        assert!(matches!(app.outcome, Some(Err(Failed::Unchanged(_)))));
        assert_eq!((app.calls, app.writes), (0, 0));
        assert_eq!(app.keys, interval());
        assert!(app.timeline.0.is_empty());
    }
}

#[test]
fn rename_reorder_and_remove_revoke_old_quick_and_tile_inputs() {
    let (_dir, root, id, easing) = workspace();
    let unplaced =
        library::edit(&root, &entry(&root, &id), Edit::Duplicate("Untiled".into())).unwrap();
    let mut app = View::open(&root, true);
    assert_eq!(app.recipes.len(), 3);
    assert!(app.recipes.iter().any(|p| p.identity().0 == unplaced));
    assert_eq!(View::open(&root, false).recipes.len(), 2);
    let mut dock = Dock::new(&mut app, 360.);
    dock.click(&mut app, &id);
    library::edit(&root, &entry(&root, &id), Edit::Rename("Z".into())).unwrap();
    dock.click(&mut app, "apply");
    assert_eq!((app.calls, app.writes), (0, 0));
    assert!(matches!(app.outcome, Some(Err(Failed::Unchanged(_)))));
    let mut app = View::open(&root, false);
    let mut dock = Dock::new(&mut app, 240.);
    dock.click(&mut app, &easing);
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = library::request_removal(&mut panel, &entry(&root, &easing)).unwrap();
    library::confirm_removal(&root, panel.answer(&ticket, true).unwrap()).unwrap();
    dock.click(&mut app, "apply");
    assert_eq!((app.calls, app.writes), (0, 0));
    assert!(matches!(app.outcome, Some(Err(Failed::Unchanged(_)))));
    let named = library::named_recipes(&root).unwrap();
    assert_eq!(
        named.iter().map(Recipe::title).collect::<Vec<_>>(),
        ["Untiled", "Z"]
    );
    assert_eq!(named[1].identity().0, id);
    for panel in [1, 5] {
        let placed = library::recipes(&root, panel).unwrap();
        assert_eq!(placed.len(), 1);
        assert_eq!(placed[0].identity().0, id);
    }
}

#[test]
fn cancellation_prevents_host_reads_and_late_order_changes_prevent_writes() {
    let (_dir, root, _, _) = workspace();
    let slot = Origin::Saved(Slot::Fade, Settings::read(&root));
    let mut panel = Panel::default();
    panel.set_visible(true);
    let mut selection = composition(7, 30.);
    let shown = Motion::default().plan(&selection).unwrap();
    let cancelled = panel.begin(shown.clone()).unwrap();
    panel.cancel();
    let result: Result<(), _> =
        reuse::submit(Some(slot.clone()), cancelled, |_| panic!("stale read"));
    assert_eq!(result, Err(Failed::Expired));
    let request = panel.begin(shown).unwrap();
    selection.layers[0].index = 4;
    let result: Result<(), _> = reuse::submit(Some(slot), request, |request| {
        request.try_dispatch(
            |plan| plan.definition.plan(&selection).map_err(Failed::Unchanged),
            |_| panic!("stale write"),
        )
    });
    assert_eq!(result, Err(Failed::Changed));
}

#[test]
fn info_keeps_fractional_boundaries_and_distinguishes_same_name_layers() {
    let summary = |start| {
        details::Composition {
            project: "Test".into(),
            name: "Main".into(),
            id: 12,
            dimensions: (1280, 720),
            fps: 24.,
            seconds: 6.,
            count: 4,
            selected: vec![
                details::Layer {
                    index: 3,
                    id: 5,
                    name: "Caption".into(),
                    start,
                    duration: 1.,
                    locked: true,
                },
                details::Layer {
                    index: 0,
                    id: 9,
                    name: "Caption".into(),
                    start: -0.5,
                    duration: 2.,
                    locked: false,
                },
            ],
        }
        .summary()
    };
    let lines = summary(0.4375).unwrap();
    assert!(lines.contains("1280 × 720 · 24.000 fps"));
    assert!(lines.contains("6.000 s · 144.00 f · 4 layers"));
    assert!(lines.ends_with("#1 · Caption · ID 9\nIN -12.00 f · OUT 36.00 f\n#4 · Caption · ID 5 · Locked\nIN 10.50 f · OUT 34.50 f"));
    assert!(summary(f64::NAN).is_err());
}

#[test]
fn broken_settings_leave_the_other_slot_and_named_operations_intact() {
    let (_dir, root, fade, _) = workspace();
    let settings = Settings::read(&root)
        .replace("motion", b"{", || root.is_dir())
        .unwrap();
    assert!(matches!(
        Slot::Fade.read(&settings),
        Err(Failed::Unchanged(_))
    ));
    assert!(matches!(
        Slot::Easing.read(&settings),
        Ok(Parameters::Easing(_))
    ));
    let mut view = View::open(&root, true);
    let mut dock = Dock::new(&mut view, 360.);
    assert_eq!(view.regions["motion"].w, 0.);
    assert!(view.choice.is_none());
    assert_eq!((view.calls, view.writes), (0, 0));
    dock.click(&mut view, &fade);
    assert!(view.lines[0].contains("Comp ID 7"));
    assert_eq!(fs::read(root.join(".ty-plus-motion.json")).unwrap(), b"{");
}

#[test]
fn a_pointer_press_for_the_old_preview_cannot_confirm_the_new_destination() {
    let (_dir, root, _, _) = workspace();
    let mut view = View::open(&root, true);
    let mut dock = Dock::new(&mut view, 360.);
    dock.click(&mut view, "easing");
    let button = view.regions["apply"];
    assert!(button.w > 0.);
    dock.ctx.input.pointer = Some((button.x + button.w / 2., button.y + button.h / 2.));
    dock.ctx.input.down = true;
    dock.ctx.input.pressed = true;
    dock.ctx.frame(&mut dock.surface, &mut view);
    view.destination = composition(12, 24.);
    view.changed = true;
    dock.draw(&mut view);
    dock.ctx.input.down = false;
    dock.ctx.input.released = true;
    dock.draw(&mut view);
    assert!(view.lines[0].contains("Comp ID 12"));
    assert_eq!((view.calls, view.writes), (0, 0));
    dock.click(&mut view, "apply");
    assert_eq!((view.calls, view.writes), (1, 1));
}

#[test]
fn workspace_access_must_still_be_valid_when_a_saved_or_named_edit_is_confirmed() {
    for quick in [true, false] {
        for slot in [Slot::Fade, Slot::Easing] {
            let (_dir, root, fade, easing) = workspace();
            let id = match slot {
                Slot::Fade => fade,
                Slot::Easing => easing,
            };
            let mut saved = View::open(&root, quick);
            let mut named = View::open(&root, quick);
            let mut first = Dock::new(&mut saved, 360.);
            let mut second = Dock::new(&mut named, 360.);
            first.click(&mut saved, slot.kind());
            second.click(&mut named, &id);
            assert!(saved.choice.is_some() && named.choice.is_some());

            // Only the isolated copy loses access. The recipe and slot are unchanged.
            fs::write(root.join(".ty-plus-test-copy"), b"invalid").unwrap();
            first.click(&mut saved, "apply");
            second.click(&mut named, "apply");
            for view in [saved, named] {
                assert!(matches!(view.outcome, Some(Err(Failed::Unchanged(_)))));
                assert_eq!((view.calls, view.writes), (0, 0));
                assert!(view.timeline.0.is_empty());
                assert_eq!(view.keys, interval());
            }
        }
    }
}
