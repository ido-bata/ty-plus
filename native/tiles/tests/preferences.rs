//! Use the actual dock controls without a window, an AE session or a network.
#[path = "proof/appearance.rs"]
pub mod appearance;
pub use appearance::{catalog, dock};
use appearance::{click, press_at, settle, ui::preferences::Action, Form};
use cpui::{Appearance, Color, Context, Locale, Offscreen, Rect, Theme};
use std::{fs, path::PathBuf};
use ty_plus_tiles::{
    preferences::Snapshot,
    workspace::{Choice, Location},
};

fn fixture() -> tempfile::TempDir {
    let scratch = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    tempfile::tempdir_in(scratch).unwrap()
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
    form.shelf.appearance.bind(Snapshot::read(&root).unwrap());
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
    assert!(form.shelf.appearance.dirty());
    form.shelf
        .appearance
        .refresh(Snapshot::read(&root).unwrap());
    assert!(form.shelf.appearance.dirty());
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
    reopened
        .shelf
        .appearance
        .bind(Snapshot::read(&root).unwrap());
    let mut fresh = Context::new(Theme::light());
    fresh.frame(&mut screen, &mut reopened);
    assert_eq!(fresh.locale(), Locale::ja());
    assert_eq!(fresh.appearance(), Appearance::Dark);
    assert_eq!(fresh.theme().accent, ctx.theme().accent);
}

#[test]
fn preview_import_reset_and_recover_a_damaged_copy_after_confirmation() {
    let dir = fixture();
    let folder = dir.path().join("コピー先 #1 +");
    fs::create_dir(&folder).unwrap();
    let open = || dir.path().is_dir();
    let location = Location::Preferences(dir.path().join("control"));
    let root = location.open(Choice::New(folder), open).unwrap();
    let path = root.join("settings/app.json");
    let mut form = Form::default();
    form.shelf.appearance.bind(Snapshot::read(&root).unwrap());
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
    assert!(form.shelf.appearance.dirty());
    click(&mut ctx, &mut screen, &mut form, 8);
    assert!(!form.shelf.appearance.dirty());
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
    form.shelf
        .appearance
        .bind(Snapshot::read(&repair_root).unwrap());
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
    form.shelf.appearance.bind(Snapshot::read(&root).unwrap());
    let mut screen = Offscreen::new(320., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    click(&mut ctx, &mut screen, &mut form, 5);
    assert_eq!(
        form.shelf.appearance.message(),
        "Enter 1 to 2000 characters."
    );
    click(&mut ctx, &mut screen, &mut form, 4);
    let draft = "読み込み #1 + 日本語".repeat(48);
    ctx.input.text.push_str(&draft);
    ctx.frame(&mut screen, &mut form);
    ctx.frame(&mut screen, &mut form);
    form.reject = true;
    click(&mut ctx, &mut screen, &mut form, 5);
    assert_eq!(form.inspected, draft);
    assert_eq!(
        form.shelf.appearance.message(),
        "Cannot preview the draft. Nothing was sent."
    );
    form.reject = false;
    click(&mut ctx, &mut screen, &mut form, 5);
    assert_eq!(
        form.shelf.appearance.message(),
        "Draft checked. Nothing was sent."
    );
    assert!(form.action.is_none());
    assert!(!root.join("settings/app.json").exists());
}

fn workspace() -> (tempfile::TempDir, Form, PathBuf) {
    let dir = fixture();
    let root = ty_plus_workspace::migration::create(dir.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    let path = root.join("settings/app.json");
    fs::write(&path, br#"{"version":2,"keep":{"name":"Save"}}"#).unwrap();
    let form = Form {
        root: Some(root),
        ..Form::default()
    };
    (dir, form, path)
}

#[test]
fn workspace_controls_discard_save_and_reload_both_languages_without_an_edit() {
    let (_dir, mut form, path) = workspace();
    let before = fs::read(&path).unwrap();
    let mut screen = Offscreen::new(240., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(ctx.locale(), Locale::en());
    click(&mut ctx, &mut screen, &mut form, 1);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(ctx.locale(), Locale::ja());
    click(&mut ctx, &mut screen, &mut form, 11);
    assert_eq!(ctx.locale(), Locale::en());
    assert!(form.requests.is_empty());
    assert_eq!(fs::read(&path).unwrap(), before);

    click(&mut ctx, &mut screen, &mut form, 6);
    ctx.input
        .text
        .push_str(r##"{"color-ty-accent":"#3366ff"}"##);
    settle(&mut ctx, &mut screen, &mut form);
    click(&mut ctx, &mut screen, &mut form, 7);
    // CPUI fades between palettes over twice the theme motion duration.
    // Advance the frame clock so the assertion is independent of CPU speed.
    let start = std::time::Instant::now();
    let step = std::time::Duration::from_millis(16);
    let frames = (2. * ctx.theme().motion / step.as_secs_f32()).ceil() as u32;
    for frame in 1..=frames + 1 {
        ctx.input.time = Some(start + step * frame);
        ctx.frame(&mut screen, &mut form);
    }
    assert_eq!(ctx.theme().accent, Color::hex(0x3366ff));
    form.editing = true;
    settle(&mut ctx, &mut screen, &mut form);
    // Disabled widgets have no hit region. Drive their rendered bounds instead.
    for label in [
        "日本語",
        "Alignment gestures",
        "Save",
        "Reset colors",
        "Discard",
        "Reload",
    ] {
        let tree = ctx.accessibility();
        let (_, node) = tree
            .nodes
            .iter()
            .find(|(_, node)| node.label() == Some(label))
            .unwrap_or_else(|| panic!("missing {label}"));
        assert!(node.is_disabled(), "{label}");
        let bounds = node.bounds().unwrap();
        let area = Rect {
            x: bounds.x0 as f32,
            y: bounds.y0 as f32,
            w: (bounds.x1 - bounds.x0) as f32,
            h: (bounds.y1 - bounds.y0) as f32,
        };
        press_at(&mut ctx, &mut screen, &mut form, area);
    }
    assert!(form.requests.is_empty());
    assert_eq!(fs::read(&path).unwrap(), before);
    assert_eq!(ctx.locale(), Locale::en());
    assert_eq!(ctx.theme().accent, Color::hex(0x3366ff));

    form.editing = false;
    settle(&mut ctx, &mut screen, &mut form);
    for (index, locale, language) in [(1, Locale::ja(), "ja"), (0, Locale::en(), "en")] {
        click(&mut ctx, &mut screen, &mut form, index);
        settle(&mut ctx, &mut screen, &mut form);
        click(&mut ctx, &mut screen, &mut form, 3);
        settle(&mut ctx, &mut screen, &mut form);
        assert_eq!(form.shelf.status, "Settings saved.");
        assert!(!form.shelf.appearance.dirty());
        click(&mut ctx, &mut screen, &mut form, 12);
        settle(&mut ctx, &mut screen, &mut form);
        assert_eq!(ctx.locale(), locale);
        assert_eq!(ctx.theme().accent, Color::hex(0x3366ff));
        let saved: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(saved["ui"]["language"], language);
        assert_eq!(saved["ui"]["theme"], "custom");
        assert_eq!(saved["keep"]["name"], "Save");
        assert!(saved.get("gestures").is_none());
    }
    assert_eq!(form.requests, ["save", "reload", "save", "reload"]);
}

#[test]
fn workspace_separates_expiry_before_publish_from_lost_acknowledgement() {
    let (_dir, mut form, path) = workspace();
    let before = fs::read(&path).unwrap();
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    click(&mut ctx, &mut screen, &mut form, 1);
    settle(&mut ctx, &mut screen, &mut form);
    // Resolution 1 selects the copy, 2..4 guard the write, 5 reopens it.
    form.expire_at = Some(4);
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(form.shelf.status, "Settings changed. Reload before saving.");
    assert_eq!(fs::read(&path).unwrap(), before);
    assert!(form.shelf.appearance.dirty());
    form.expire_at = Some(5);
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert!(form
        .shelf
        .status
        .starts_with("Cannot verify saved settings."));
    assert_ne!(fs::read(&path).unwrap(), before);
    assert_eq!(form.areas[3].w, 0.);
    click(&mut ctx, &mut screen, &mut form, 12);
    settle(&mut ctx, &mut screen, &mut form);
    assert!(!form.shelf.appearance.dirty());
    assert_eq!(ctx.locale(), Locale::ja());
    click(&mut ctx, &mut screen, &mut form, 9);
    click(&mut ctx, &mut screen, &mut form, 9);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(form.shelf.status, "Settings restored.");
    assert_eq!(ctx.locale(), Locale::en());
    assert_eq!(form.requests, ["save", "save", "reload", "restore"]);
}

fn select_workspace(dir: &tempfile::TempDir, form: &mut Form) -> Location {
    let selected = Location::Preferences(dir.path().join("choice"));
    let first = form.root.as_ref().unwrap();
    selected
        .open(Choice::Open(first.clone()), || first.is_dir())
        .unwrap();
    form.location = Some(selected.clone());
    selected
}

#[test]
fn changed_location_reload_discards_the_previous_preview_and_binds_the_current_copy() {
    let (dir, mut form, first_path) = workspace();
    let (_other, candidate, second_path) = workspace();
    let second = candidate.root.unwrap();
    let selected = select_workspace(&dir, &mut form);
    let original = fs::read(&second_path).unwrap();
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    form.shelf.operation_query = "old filter".into();
    click(&mut ctx, &mut screen, &mut form, 1);
    settle(&mut ctx, &mut screen, &mut form);
    form.switch_after_save = Some(second.clone());
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(selected.settings_root().unwrap(), second);
    assert!(form
        .shelf
        .status
        .starts_with("Cannot verify saved settings."));
    assert_eq!(form.areas[3].w, 0.);
    click(&mut ctx, &mut screen, &mut form, 12);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(
        form.shelf.root.as_ref(),
        Some(&second),
        "{}",
        form.shelf.status
    );
    assert!(!form.shelf.appearance.dirty());
    assert!(form.shelf.operation_query.is_empty());
    assert_eq!(ctx.locale(), Locale::en());
    assert_eq!(form.requests, ["save", "reload"]);
    assert_eq!(fs::read(second_path).unwrap(), original);
    let first: serde_json::Value = serde_json::from_slice(&fs::read(first_path).unwrap()).unwrap();
    assert_eq!(first["ui"]["language"], "ja");
}

#[test]
fn changed_location_oversized_previous_file_does_not_commit_the_choice() {
    let (dir, mut form, first_path) = workspace();
    let (_other, candidate, second_path) = workspace();
    let second = candidate.root.unwrap();
    let selected = select_workspace(&dir, &mut form);
    let first = selected.settings_root().unwrap();
    let original = fs::read(&first_path).unwrap();
    let previous = second.join("settings/app.previous.json");
    let mut oversized = b"{}".to_vec();
    oversized.resize(1_048_577, b' ');
    fs::write(&previous, &oversized).unwrap();
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    form.open_copy = Some(second);
    settle(&mut ctx, &mut screen, &mut form);
    assert!(form.shelf.status.contains("settings size"));
    assert_eq!(selected.settings_root().unwrap(), first);
    assert_eq!(form.shelf.root, Some(first));
    assert_eq!(fs::read(first_path).unwrap(), original);
    assert_eq!(fs::read(second_path).unwrap(), original);
    assert_eq!(fs::read(previous).unwrap(), oversized);
}

#[test]
fn changed_location_failure_after_commit_retires_the_old_workspace() {
    let (dir, mut form, _) = workspace();
    let (_other, candidate, _) = workspace();
    let second = candidate.root.unwrap();
    let selected = select_workspace(&dir, &mut form);
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    form.shelf.operation_query = "old filter".into();
    let lock = second.join("locks/persistence.lock");
    fs::create_dir_all(&lock).unwrap();
    form.open_copy = Some(second.clone());
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(selected.settings_root().unwrap(), second);
    assert!(form.shelf.root.is_none());
    assert!(form.shelf.operation_query.is_empty());
    assert_eq!(form.areas[3].w, 0.);
    fs::rename(lock, second.join("released-lock")).unwrap();
    click(&mut ctx, &mut screen, &mut form, 12);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(form.shelf.root, Some(second));
    assert_eq!(form.requests, ["reload"]);
}
