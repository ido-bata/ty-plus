//! Shared CPUI input and shelf worker for isolated and installed workspaces.
#[path = "ui.rs"]
pub mod ui;

use cpui::{App, Context, Offscreen, Rect, Ui};
use std::{cell::Cell, path::PathBuf};
use ty_plus_tiles::{
    workspace::{Choice, Location},
    Failed,
};
use ui::{
    navigation::Tool,
    preferences::Action,
    shelf::{workspace_body, Request, Shelf},
};

pub mod catalog {
    pub fn image() -> Option<std::path::PathBuf> {
        None
    }
}

pub mod dock {
    pub struct Lease(pub std::path::PathBuf);

    impl Lease {
        pub fn active(&self) -> bool {
            self.0.is_dir()
        }
    }
}

#[derive(Default)]
pub struct Form {
    pub shelf: Shelf,
    pub wake: Option<cpui::Waker>,
    pub action: Option<Action>,
    pub areas: [Rect; 15],
    pub reject: bool,
    pub inspected: String,
    pub root: Option<PathBuf>,
    pub started: bool,
    pub requests: Vec<&'static str>,
    pub expire_at: Option<usize>,
    pub location: Option<Location>,
    pub switch_after_save: Option<PathBuf>,
    pub open_copy: Option<PathBuf>,
    pub editing: bool,
    pub transfer: bool,
}

impl Form {
    fn dispatch(&mut self, ui: &Ui<'_>, request: Request) {
        let root = self.root.clone().unwrap();
        let lease = dock::Lease(root.clone());
        let expire = self.expire_at.take();
        let location = self.location.clone().unwrap_or(Location::Isolated(root));
        let switch = self.switch_after_save.take();
        let calls = Cell::new(0);
        self.shelf.start_at(ui.waker(), lease, request, move || {
            calls.set(calls.get() + 1);
            if expire == Some(calls.get()) {
                return Err(Failed::Expired);
            }
            if let Some(next) = switch.as_ref().filter(|_| calls.get() == 5) {
                location.open(Choice::Open(next.clone()), || next.is_dir())?;
            }
            Ok(location.clone())
        });
    }
}

impl App for Form {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        self.wake = Some(ui.waker());
        self.shelf.poll();
        if self.root.is_some() && !self.started {
            self.started = true;
            self.dispatch(ui, Request::Choose(Choice::Resume));
        }
        if let Some(next) = self.open_copy.take() {
            self.dispatch(ui, Request::Choose(Choice::Open(next)));
        }
        self.shelf.appearance.apply(ui);
        self.shelf.transfer_status(ui);
        let busy = self.shelf.busy();
        let mut request = None;
        workspace_body(ui, Tool::Workspace, busy, |ui, _| {
            ui.text(ui::navigation::labels::tr(ui, &self.shelf.status))
                .w_fill();
            if self.transfer {
                request = self.shelf.location_controls(ui, busy || self.editing);
            } else if self.reject {
                let (_, areas) = self.shelf.appearance.draw(ui, false, |text| {
                    self.inspected = text.to_owned();
                    false
                });
                self.areas = areas;
            } else {
                request = self.shelf.chooser(ui, busy || self.editing);
                self.areas = self.shelf.appearance.areas;
            }
        });
        if let Some(request) = request {
            if self.transfer {
                self.requests.push(match &request {
                    Request::Backup(_) => "backup",
                    Request::Choose(Choice::Restore { .. }) => "open backup",
                    _ => panic!("unexpected transfer command"),
                });
                self.dispatch(ui, request);
                return;
            }
            let Request::Preferences(action) = request else {
                panic!("unexpected workspace action");
            };
            self.requests.push(match &action {
                Action::Reload => "reload",
                Action::Save(edit) if edit.is_restore() => "restore",
                Action::Save(_) => "save",
            });
            if self.root.is_some() {
                self.dispatch(ui, Request::Preferences(action));
            } else {
                self.action = Some(action);
            }
        }
    }
}

pub fn click(ctx: &mut Context, screen: &mut Offscreen, form: &mut Form, index: usize) {
    let area = form.areas[index];
    press_at(ctx, screen, form, area);
}

pub fn press_at(ctx: &mut Context, screen: &mut Offscreen, form: &mut Form, area: Rect) {
    assert!(
        area.w > 0. && area.h > 0. && area.bottom() <= 1120.,
        "{area:?}"
    );
    ctx.input.pointer = Some((area.x + area.w / 2., area.y + area.h / 2.));
    ctx.input.down = true;
    ctx.input.pressed = true;
    ctx.frame(screen, form);
    ctx.input.down = false;
    ctx.input.released = true;
    ctx.frame(screen, form);
    ctx.frame(screen, form);
}

pub fn settle(ctx: &mut Context, screen: &mut Offscreen, form: &mut Form) {
    let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
    ctx.frame(screen, form);
    while form.shelf.busy() {
        assert!(std::time::Instant::now() < until, "{}", form.shelf.status);
        std::thread::yield_now();
        ctx.frame(screen, form);
    }
    for _ in 0..3 {
        ctx.frame(screen, form);
    }
}

pub fn finish_palette(ctx: &mut Context, screen: &mut Offscreen, form: &mut Form) {
    // CPUI fades between palettes over twice the theme motion duration.
    // Advance the frame clock so the assertion is independent of CPU speed.
    let start = std::time::Instant::now();
    let step = std::time::Duration::from_millis(16);
    let frames = (2. * ctx.theme().motion / step.as_secs_f32()).ceil() as u32;
    for frame in 1..=frames + 1 {
        ctx.input.time = Some(start + step * frame);
        ctx.frame(screen, form);
    }
}
