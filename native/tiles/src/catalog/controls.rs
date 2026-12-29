//! Use the same irreversible action buttons and production job as the dock.
#[path = "../../../panel/src/ui/actions.rs"]
mod actions;
use super::{item, migration, Sample, FILE};
use crate::{
    catalog::{Offer, Reply},
    library, load_ffx, Panel,
};
use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
use std::{cell::Cell, fs, sync::atomic::AtomicBool};

#[derive(Default)]
struct Form {
    stage: usize,
    hit: Rect,
    pending: Option<usize>,
    cancel: Rect,
    cancelled: bool,
    migration: Option<String>,
}

impl App for Form {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
            if self.migration.is_none() {
                ui.text("とても長い日本語の名前を持つ字幕用プリセット · r4")
                    .w_fill();
            }
            let button = match self.stage {
                0 => actions::download(ui, false, false),
                1 => actions::place(ui, 4),
                3 => {
                    let [cancel, confirm] =
                        actions::migration(ui, self.migration.as_deref().unwrap());
                    self.cancel = cancel.rect();
                    self.cancelled |= cancel.clicked();
                    confirm
                }
                _ => {
                    let _ = actions::deletion(ui, "日本語の字幕と時間差フェード");
                    let [cancel, remove] = actions::removal(ui, "日本語の字幕と時間差フェード");
                    self.cancel = cancel.rect();
                    self.cancelled |= cancel.clicked();
                    if cancel.rect().h > 0. && remove.rect().h > 0. {
                        assert!(cancel.rect().bottom() <= remove.rect().y);
                    }
                    remove
                }
            };
            self.hit = button.rect();
            if button.clicked() {
                assert!(
                    self.pending.replace(self.stage).is_none(),
                    "duplicate request"
                );
            }
        });
    }
}

fn click(ctx: &mut Context, surface: &mut Offscreen, app: &mut Form, r: Rect) {
    ctx.input.pointer = Some((r.x + r.w / 2., r.y + r.h / 2.));
    ctx.input.pressed = true;
    ctx.input.down = true;
    ctx.frame(surface, app);
    ctx.input.down = false;
    ctx.input.released = true;
    ctx.frame(surface, app);
    ctx.frame(surface, app);
}

#[test]
fn keep_and_install_requires_a_separate_click_after_cancellation() {
    for width in [240., 360., 600.] {
        for scale in [1., 2.] {
            let (_parent, root) = migration::retired();
            let worker = migration::worker();
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, 780., scale).unwrap();
            for approve in [false, true] {
                let review = migration::review(&root, &worker);
                let mut app = Form {
                    stage: 3,
                    migration: Some(review.details()),
                    ..Default::default()
                };
                for _ in 0..3 {
                    ctx.frame(&mut surface, &mut app);
                }
                assert!(app.pending.is_none() && !app.cancelled);
                assert!(app.cancel.bottom() <= app.hit.y);
                let target = if approve { app.hit } else { app.cancel };
                assert!(
                    target.w >= 120.
                        && target.h > 0.
                        && target.x >= 0.
                        && target.right() <= width + 0.5
                        && target.bottom() <= 780.
                );
                click(&mut ctx, &mut surface, &mut app, target);
                if approve {
                    assert!(!app.cancelled && app.pending == Some(3));
                    migration::run(review.confirm(), &root, &worker).unwrap();
                    assert_eq!(worker.calls.get(), 1);
                    assert_eq!(
                        fs::read(root.join("packages/fade/revisions/r2/a.ffx")).unwrap(),
                        b"abc"
                    );
                } else {
                    assert!(app.cancelled && app.pending.is_none());
                    assert_eq!(worker.calls.get(), 0);
                    assert_eq!(
                        fs::read(root.join("packages/fade/revisions/r1/a.ffx")).unwrap(),
                        b"old"
                    );
                }
            }
        }
    }
}

#[test]
fn confirming_each_stage_once_does_not_execute_downloaded_content() {
    for width in [240., 360., 600.] {
        for scale in [1., 2.] {
            let mut app = Form::default();
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, 340., scale).unwrap();
            let scratch = tempfile::tempdir().unwrap();
            let root = ty_plus_workspace::migration::create(scratch.path()).unwrap();
            fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
            let worker = Sample {
                fault: "",
                calls: Cell::new(0),
            };
            let mut panel = Panel::default();
            panel.set_visible(true);
            for stage in 0..=2 {
                app.stage = stage;
                for _ in 0..3 {
                    ctx.frame(&mut surface, &mut app);
                }
                let r = app.hit;
                assert!(
                    r.w >= 120.
                        && r.h > 0.
                        && r.x >= 0.
                        && r.right() <= width + 0.5
                        && r.bottom() <= 340.,
                    "stage={stage} width={width} scale={scale} bounds={r:?}"
                );
                assert!(app.pending.is_none());
                if stage == 2 {
                    let cancel = app.cancel;
                    click(&mut ctx, &mut surface, &mut app, cancel);
                    assert!(app.cancelled && app.pending.is_none());
                    assert_eq!(load_ffx(&root, 4).unwrap().len(), 1);
                    assert_eq!(worker.calls.get(), 1);
                    app.cancelled = false;
                }
                click(&mut ctx, &mut surface, &mut app, r);
                assert_eq!(app.pending, Some(stage));
                match app.pending.take().expect("confirmed operation") {
                    0 => {
                        let response = Offer::review(item(false))
                            .unwrap()
                            .confirm()
                            .unwrap()
                            .execute(
                                &root,
                                &worker,
                                library::register_download,
                                &AtomicBool::new(false),
                            )
                            .unwrap();
                        assert!(matches!(response, Reply::Registered(_)));
                        assert!(load_ffx(&root, 4).unwrap().is_empty());
                    }
                    1 => {
                        let entry = library::entries(&root).unwrap().pop().unwrap();
                        library::edit(&root, &entry, library::Edit::Place(4)).unwrap();
                        assert_eq!(load_ffx(&root, 4).unwrap().len(), 1);
                    }
                    _ => {
                        let old = load_ffx(&root, 4).unwrap();
                        let entry = library::entries(&root).unwrap().pop().unwrap();
                        let prompt = library::request_removal(&mut panel, &entry).unwrap();
                        library::confirm_removal(&root, panel.answer(&prompt, true).unwrap())
                            .unwrap();
                        assert!(!old[0].current());
                        assert!(load_ffx(&root, 4).unwrap().is_empty());
                        assert!(library::entries(&root).unwrap().is_empty());
                    }
                }
                assert_eq!(worker.calls.get(), 1);
                assert_eq!(fs::read(root.join(FILE)).unwrap(), b"abc");
            }
        }
    }
}
