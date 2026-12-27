use super::*;

#[test]
fn exporting_and_previewing_settings_never_commits_until_save() {
    let dir = fixture();
    let root = ty_plus_workspace::migration::create(dir.path()).unwrap();
    let path = root.join("settings/app.json");
    let original=br##"{"version":2,"ui":{"language":"en","theme":"dark","accentColor":"#123456","updateChannel":"beta"},"paths":{"scriptRoot":"/external"},"workspace":{"title":"Save"}}"##;
    fs::write(&path, original).unwrap();
    let mut form = Form::default();
    form.shelf.appearance.bind(Snapshot::read(&root).unwrap());
    let mut screen = Offscreen::new(240., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    click(&mut ctx, &mut screen, &mut form, 1);
    click(&mut ctx, &mut screen, &mut form, 2);
    click(&mut ctx, &mut screen, &mut form, 13);
    let expected = form.shelf.appearance.gestures().unwrap();
    assert!(!expected.alignment && expected.japanese);
    let mut value: serde_json::Value = serde_json::from_str(&expected.export()).unwrap();
    assert!(!expected.export().contains("external") && !expected.export().contains("beta"));
    value["settings"]["ui"]["updateChannel"] = serde_json::json!("stable");
    assert!(ty_plus_tiles::preferences::Preferences::import(&value.to_string()).is_err());
    click(&mut ctx, &mut screen, &mut form, 11);
    assert_eq!(ctx.locale(), Locale::en());
    click(&mut ctx, &mut screen, &mut form, 8);
    click(&mut ctx, &mut screen, &mut form, 14);
    assert_eq!(ctx.locale(), Locale::ja());
    assert_eq!(form.shelf.appearance.gestures(), Some(expected));
    assert!(form.action.is_none());
    assert_eq!(fs::read(&path).unwrap(), original);
    click(&mut ctx, &mut screen, &mut form, 3);
    let Action::Save(edit) = form.action.take().unwrap() else {
        panic!("save expected")
    };
    edit.apply(&root, || root.is_dir()).unwrap();
    assert_eq!(Snapshot::read(&root).unwrap().current(), Some(expected));
    let after: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    assert_eq!(after["ui"]["updateChannel"], "beta");
    assert_eq!(after["paths"]["scriptRoot"], "/external");
    assert_eq!(after["workspace"]["title"], "Save");
}

#[test]
fn workspace_backup_and_restore_are_real_inputs_and_commands() {
    let (dir, mut form, path) = workspace();
    let location = select_workspace(&dir, &mut form);
    form.transfer = true;
    let original = fs::read(&path).unwrap();
    let mut screen = Offscreen::new(240., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    fn press(
        screen: &mut Offscreen,
        ctx: &mut Context,
        form: &mut Form,
        label: &str,
        path: Option<&std::path::Path>,
    ) {
        let tree = ctx.accessibility();
        let (_, item) = tree
            .nodes
            .iter()
            .find(|(_, node)| node.label() == Some(label) || node.placeholder() == Some(label))
            .unwrap_or_else(|| panic!("missing {label}"));
        let bounds = item.bounds().unwrap();
        let area = Rect::new(
            bounds.x0 as f32,
            bounds.y0 as f32,
            (bounds.x1 - bounds.x0) as f32,
            (bounds.y1 - bounds.y0) as f32,
        );
        press_at(ctx, screen, form, area);
        if let Some(path) = path {
            ctx.input.text.push_str(path.to_str().unwrap());
        }
        settle(ctx, screen, form);
    }
    let backup = dir.path().join("控え #1");
    let restored = dir.path().join("復元 #2");
    fs::create_dir(&backup).unwrap();
    fs::create_dir(&restored).unwrap();
    press(
        &mut screen,
        &mut ctx,
        &mut form,
        "Empty destination folder",
        Some(&backup),
    );
    press(
        &mut screen,
        &mut ctx,
        &mut form,
        "Back up open workspace",
        None,
    );
    assert_eq!(form.requests, ["backup"]);
    assert!(
        backup.join("ty-plus-backup/manifest.json").is_file(),
        "{}",
        form.shelf.status
    );
    assert_eq!(
        location.settings_root().unwrap(),
        *form.root.as_ref().unwrap()
    );
    fs::write(&path, b"{damaged").unwrap();
    form.transfer = false;
    settle(&mut ctx, &mut screen, &mut form);
    click(&mut ctx, &mut screen, &mut form, 12);
    settle(&mut ctx, &mut screen, &mut form);
    assert!(form.shelf.root.is_none());
    assert!(form.shelf.status.contains("settings/app.json"));
    form.transfer = true;
    settle(&mut ctx, &mut screen, &mut form);
    press(
        &mut screen,
        &mut ctx,
        &mut form,
        "Original or native folder",
        Some(&backup.join("ty-plus-backup")),
    );
    let changed = fs::read(&path).unwrap();
    press(
        &mut screen,
        &mut ctx,
        &mut form,
        "Empty destination folder",
        Some(&restored),
    );
    press(
        &mut screen,
        &mut ctx,
        &mut form,
        "Restore and open backup",
        None,
    );
    assert_eq!(form.requests, ["backup", "reload", "open backup"]);
    let destination = restored.join("ty-plus").canonicalize().unwrap();
    assert_eq!(location.settings_root().unwrap(), destination);
    assert_eq!(fs::read(path).unwrap(), changed);
    assert_eq!(
        fs::read(destination.join("settings/app.json")).unwrap(),
        original
    );
    assert_eq!(form.shelf.root, Some(destination));
}

#[test]
fn legacy_colors_require_preview_and_damaged_css_never_blocks_the_panel() {
    let (dir, mut form, path) = workspace();
    let root = form.root.clone().unwrap();
    let css = root.join("styles/theme.css");
    fs::create_dir(root.join("styles")).unwrap();
    let invalid = b":root { --color-ty-accent:url(unknown); }";
    fs::write(&css, invalid).unwrap();
    let mut screen = Offscreen::new(320., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    let before = fs::read(&path).unwrap();
    assert!(Snapshot::read(&root).unwrap().legacy_colors().is_err());
    assert_eq!(
        ctx.theme().accent,
        Color::hex(ty_plus_tiles::preferences::Palette::default().accent)
    );
    assert_eq!(fs::read(&css).unwrap(), invalid);
    let css_text = ":root { --color-ty-accent: #204080; --other: preserved; }";
    fs::write(&css, css_text).unwrap();
    click(&mut ctx, &mut screen, &mut form, 12);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(
        ctx.theme().accent,
        Color::hex(ty_plus_tiles::preferences::Palette::default().accent)
    );
    let access = ctx.accessibility();
    let (_, node) = access
        .nodes
        .iter()
        .find(|(_, node)| node.label() == Some("Preview legacy theme colors"))
        .unwrap();
    let b = node.bounds().unwrap();
    press_at(
        &mut ctx,
        &mut screen,
        &mut form,
        Rect::new(
            b.x0 as f32,
            b.y0 as f32,
            (b.x1 - b.x0) as f32,
            (b.y1 - b.y0) as f32,
        ),
    );
    finish_palette(&mut ctx, &mut screen, &mut form);
    assert_eq!(ctx.theme().accent, Color::hex(0x204080));
    assert_eq!(fs::read(&path).unwrap(), before);
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(
        Snapshot::read(&root)
            .unwrap()
            .current()
            .unwrap()
            .palette
            .accent,
        0x204080
    );
    assert_eq!(fs::read_to_string(&css).unwrap(), css_text);
    assert!(dir.path().is_dir());
}

#[test]
fn cancelled_transfer_and_stale_subscription_cannot_modify_either_workspace() {
    use std::sync::mpsc::channel;
    use ty_plus_tiles::workspace::{Channel, Subscription};
    let (dir, mut form, path) = workspace();
    let location = select_workspace(&dir, &mut form);
    let mut screen = Offscreen::new(240., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    settle(&mut ctx, &mut screen, &mut form);
    let folder = dir.path().join("target");
    fs::create_dir(&folder).unwrap();
    let root = form.root.clone().unwrap();
    let before = fs::read(&path).unwrap();
    let (ready, waiting) = channel::<()>();
    let (started, enter) = channel::<()>();
    let slow = location.clone();
    let first = Cell::new(true);
    form.shelf.start_at(
        form.wake.clone().unwrap(),
        dock::Lease(root.clone()),
        Request::Backup(folder.clone()),
        move || {
            if first.replace(false) {
                started.send(()).unwrap();
                waiting
                    .recv_timeout(std::time::Duration::from_secs(5))
                    .unwrap();
            }
            Ok(slow.clone())
        },
    );
    enter
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    for _ in 0..3 {
        ctx.frame(&mut screen, &mut form);
    }
    let access = ctx.accessibility();
    let (_, node) = access
        .nodes
        .iter()
        .find(|(_, node)| node.label() == Some("Cancel transfer"))
        .unwrap();
    let b = node.bounds().unwrap();
    press_at(
        &mut ctx,
        &mut screen,
        &mut form,
        Rect::new(
            b.x0 as f32,
            b.y0 as f32,
            (b.x1 - b.x0) as f32,
            (b.y1 - b.y0) as f32,
        ),
    );
    ready.send(()).unwrap();
    settle(&mut ctx, &mut screen, &mut form);
    assert!(
        form.shelf.status.contains("Transfer cancelled"),
        "{}",
        form.shelf.status
    );
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
    let subscription = Subscription::read(&root).unwrap();
    let other = location
        .open(Choice::New(folder), || dir.path().is_dir())
        .unwrap();
    form.shelf.start_at(
        form.wake.clone().unwrap(),
        dock::Lease(root.clone()),
        Request::Subscribe(subscription, Channel::Beta),
        move || Ok(location.clone()),
    );
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(fs::read(&path).unwrap(), before);
    assert!(!other.join("settings/app.json").exists());
    assert!(form.shelf.root.is_none());
}
