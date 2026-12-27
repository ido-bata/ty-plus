//! Use the actual dock controls without a window, an AE session or a network.
#[path = "../../panel/src/ui/preferences/labels.rs"]
pub(crate) mod labels;
mod navigation {
    pub(crate) use crate::labels;
}
#[path = "../../panel/src/ui/preferences/mod.rs"]
mod preferences;

use cpui::{App, Appearance, Color, Context, Locale, Offscreen, Rect, Theme, Ui};
use preferences::{Action, Editor};
use std::fs;
use ty_plus_tiles::preferences::Snapshot;

fn fixture() -> tempfile::TempDir {
    let scratch = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    tempfile::tempdir_in(scratch).unwrap()
}

#[derive(Default)]
struct Form {
    editor: Editor,
    action: Option<Action>,
    areas: [Rect; 11],
    reject: bool,
    inspected: String,
}

impl App for Form {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        self.editor.apply(ui);
        ui.scroll().fill().px(8).py(4).gap(4).children(|ui| {
            let (action, areas) = if self.reject {
                self.editor.draw(ui, false, |text| {
                    self.inspected = text.to_owned();
                    false
                })
            } else {
                self.editor.ui(ui, false)
            };
            self.areas = areas;
            if action.is_some() {
                self.action = action;
            }
        });
    }
}

fn click(ctx: &mut Context, screen: &mut Offscreen, form: &mut Form, index: usize) {
    let area = form.areas[index];
    assert!(
        area.w > 0. && area.h > 0. && area.bottom() <= 1120.,
        "{index} {area:?}"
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

#[test]
fn preview_real_controls_then_commit_and_reopen_the_same_appearance() {
    let dir = fixture();
    let root = ty_plus_workspace::migration::create(dir.path()).unwrap();
    let open = || root.is_dir();
    let path = root.join("settings/app.json");
    let data = br##"{"version":2,"ui":{"theme":"custom","accentColor":"#cc77dd",
        "textColor":"#ddeeff","updateChannel":"beta","widget":{"backgroundColor":"#334455","opacity":100},
        "panel":{"backgroundColor":"#001122","opacity":100}},"workspace":{"extra":1}}"##;
    fs::write(&path, data).unwrap();
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::light());
    let mut form = Form::default();
    form.editor.bind(Snapshot::read(&root).unwrap());
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    assert_eq!(ctx.theme().accent, Color::hex(0xcc77dd));
    assert_eq!(ctx.theme().foreground, Color::hex(0xddeeff));
    assert_eq!(ctx.theme().surface, Color::hex(0x334455));
    assert_eq!(ctx.theme().background, Color::hex(0x001122));
    click(&mut ctx, &mut screen, &mut form, 1);
    click(&mut ctx, &mut screen, &mut form, 2);
    assert_eq!(ctx.locale(), Locale::ja());
    assert!(form.editor.dirty());
    form.editor.refresh(Snapshot::read(&root).unwrap());
    assert!(form.editor.dirty());
    assert_eq!(fs::read(&path).unwrap(), data);
    assert!(form.action.is_none());
    click(&mut ctx, &mut screen, &mut form, 3);
    let Some(Action::Save(change)) = form.action.take() else {
        panic!("missing save")
    };
    change.apply(&root, open).unwrap();
    let saved: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    assert_eq!(saved["ui"]["language"], "ja");
    assert_eq!(saved["ui"]["updateChannel"], "beta");
    assert_eq!(saved["gestures"]["alignment"], false);
    assert_eq!(saved["workspace"]["extra"], 1);
    let mut reopened = Form::default();
    reopened.editor.bind(Snapshot::read(&root).unwrap());
    let mut fresh = Context::new(Theme::light());
    fresh.frame(&mut screen, &mut reopened);
    assert_eq!(fresh.locale(), Locale::ja());
    assert_eq!(fresh.appearance(), Appearance::Dark);
    assert_eq!(fresh.theme().accent, ctx.theme().accent);
}

#[test]
fn preview_import_reset_and_recover_a_damaged_copy_after_confirmation() {
    use ty_plus_tiles::workspace::{Choice, Location};
    let dir = fixture();
    let folder = dir.path().join("コピー先 #1 +");
    fs::create_dir(&folder).unwrap();
    let open = || dir.path().is_dir();
    let location = Location::Preferences(dir.path().join("control"));
    let root = location.open(Choice::New(folder), open).unwrap();
    let path = root.join("settings/app.json");
    let mut form = Form::default();
    form.editor.bind(Snapshot::read(&root).unwrap());
    let mut screen = Offscreen::new(320., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    click(&mut ctx, &mut screen, &mut form, 6);
    ctx.input
        .text
        .push_str(r##"{"color-ty-accent":"#1234ff"}"##);
    ctx.frame(&mut screen, &mut form);
    ctx.frame(&mut screen, &mut form);
    click(&mut ctx, &mut screen, &mut form, 7);
    assert!(form.editor.dirty());
    click(&mut ctx, &mut screen, &mut form, 8);
    assert!(!form.editor.dirty());
    assert!(!path.exists());
    click(&mut ctx, &mut screen, &mut form, 7);
    click(&mut ctx, &mut screen, &mut form, 3);
    let Some(Action::Save(change)) = form.action.take() else {
        panic!("missing save")
    };
    assert!(!change.is_restore());
    change.apply(&root, open).unwrap();
    let saved = Snapshot::read(&root).unwrap();
    assert_eq!(saved.current().unwrap().palette.accent, 0x1234ff);
    let before = fs::read(&path).unwrap();
    saved.edit(Default::default()).apply(&root, open).unwrap();
    fs::write(&path, b"not JSON").unwrap();
    assert!(location.open(Choice::Resume, open).is_err());
    let repair_root = location.settings_root().unwrap();
    assert_eq!(repair_root, root);
    form.editor.bind(Snapshot::read(&repair_root).unwrap());
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    click(&mut ctx, &mut screen, &mut form, 9);
    assert!(form.action.is_none());
    click(&mut ctx, &mut screen, &mut form, 10);
    assert!(form.action.is_none());
    click(&mut ctx, &mut screen, &mut form, 9);
    assert!(form.action.is_none());
    assert_eq!(fs::read(&path).unwrap(), b"not JSON");
    click(&mut ctx, &mut screen, &mut form, 9);
    let Some(Action::Save(repair)) = form.action.take() else {
        panic!("missing recovery")
    };
    assert!(repair.is_restore());
    repair.apply(&repair_root, open).unwrap();
    assert_eq!(location.open(Choice::Resume, open).unwrap(), root);
    assert_eq!(fs::read(path).unwrap(), before);
}

#[test]
fn feedback_is_a_local_draft_even_when_the_preview_fails() {
    let dir = fixture();
    let root = ty_plus_workspace::migration::create(dir.path()).unwrap();
    let mut form = Form::default();
    form.editor.bind(Snapshot::read(&root).unwrap());
    let mut screen = Offscreen::new(320., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    click(&mut ctx, &mut screen, &mut form, 5);
    assert_eq!(form.editor.message(), "Enter 1 to 2000 characters.");
    click(&mut ctx, &mut screen, &mut form, 4);
    ctx.input.text.push_str("読み込み #1 + 日本語");
    ctx.frame(&mut screen, &mut form);
    ctx.frame(&mut screen, &mut form);
    form.reject = true;
    click(&mut ctx, &mut screen, &mut form, 5);
    assert_eq!(form.inspected, "読み込み #1 + 日本語");
    assert_eq!(
        form.editor.message(),
        "Cannot preview the draft. Nothing was sent."
    );
    form.reject = false;
    click(&mut ctx, &mut screen, &mut form, 5);
    assert_eq!(form.editor.message(), "Draft checked. Nothing was sent.");
    assert!(form.action.is_none());
    assert!(!root.join("settings/app.json").exists());
}
