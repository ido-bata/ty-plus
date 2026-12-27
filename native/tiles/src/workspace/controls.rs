//! Drive appearance recovery and library image resolution on the same
//! migrated generation that supplies Quick and the panel placements.
use crate::{
    appearance::{click, settle, Form},
    library,
    preferences::Snapshot,
    preview,
    workspace::{Choice, Location},
    Activation, Panel, Target,
};
use cpui::{Context, Locale, Offscreen, Theme};
use std::{fs, path::Path};
use ty_plus_workspace::library as records;

const PRESET: &str = "assets/workspace/Title.ffx";
const SIDE: &str = "assets/workspace/Title.png";
const CARD: &str = "assets/workspace/Card.png";
pub(super) const SETTINGS: &str = "settings/app.json";
pub(super) const ORIGINAL: &[u8] = br#"{"version":2,"keep":"untouched"}"#;
pub(super) const PRESETS: &str = "presets/presets.json";

pub(super) fn seed(root: &Path) {
    fs::write(root.join(SETTINGS), ORIGINAL).unwrap();
    fs::write(root.join(PRESET), b"fixture preset").unwrap();
    for (file, red) in [(SIDE, 25), (CARD, 75)] {
        image::RgbaImage::from_pixel(80, 40, image::Rgba([red, 50u8, 150, 255]))
            .save(root.join(file))
            .unwrap();
    }
    let key = records::create(root, "Title", records::New::Local(PRESET.into())).unwrap();
    let entry = records::entries(root)
        .unwrap()
        .into_iter()
        .find(|e| e.id == key)
        .unwrap();
    records::edit(root, &entry, records::Edit::Place(1)).unwrap();
}

pub(super) fn replace_thumbnail(root: &Path) {
    let preset = || {
        library::entries(root)
            .unwrap()
            .into_iter()
            .find(|e| e.path.as_deref() == Some(PRESET))
            .unwrap()
    };
    let original = preset();
    let side = preview::read(root, &original).unwrap().unwrap();
    assert_eq!((side.width, side.height, side.rgba[0]), (64, 32, 25));
    let preserved = fs::read(root.join(SIDE)).unwrap();
    preview::replace(root, &original, Path::new(CARD), false).unwrap();
    let selected = preset();
    assert_eq!(selected.picture.as_deref(), Some(CARD));
    let card = preview::read(root, &selected).unwrap().unwrap();
    assert_eq!((card.width, card.height, card.rgba[0]), (64, 32, 75));
    assert_eq!(fs::read(root.join(SIDE)).unwrap(), preserved);
    assert_eq!(crate::load_ffx(root, 1).unwrap()[0].preset_id, selected.id);
}

pub(super) fn denied(root: &Path) {
    let before = fs::read(root.join(PRESETS)).unwrap();
    // Even an already-resolved layout from the lower storage layer cannot
    // authorize a product dispatch for the original or a revoked generation.
    let tile = ty_plus_workspace::presets::load_ffx(root, 1)
        .unwrap()
        .pop()
        .unwrap();
    let mut panel = Panel::default();
    panel.set_visible(true);
    let action = Activation::input(&mut panel, &tile, true, || {
        Ok(Target {
            project: "Fixture".into(),
            comp: 1,
            position: "0/24".into(),
            layers: vec![11],
        })
    })
    .unwrap()
    .unwrap();
    let mut submitted = 0;
    let result = action.run(root, |_| {
        submitted += 1;
        Ok("Unexpected submission".into())
    });
    assert_eq!(submitted, 0);
    assert!(result.is_err());
    assert!(crate::load_ffx(root, 1).is_err());
    let entry = records::entries(root)
        .unwrap()
        .into_iter()
        .find(|e| e.path.as_deref() == Some(PRESET))
        .unwrap();
    let alternative = if entry.picture.is_some() { SIDE } else { CARD };
    assert!(preview::read(root, &entry).is_err());
    assert!(preview::replace(root, &entry, Path::new(alternative), false).is_err());
    assert_eq!(fs::read(root.join(PRESETS)).unwrap(), before);
    assert!(Location::Isolated(root.into()).settings_root().is_err());
    assert!(Location::Installed(root.join("TyPlus.aex"))
        .settings_root()
        .is_err());
}

pub(super) fn save_reload_recover(root: &Path, location: Location) -> Form {
    let path = root.join(SETTINGS);
    let new_form = || Form {
        root: Some(root.into()),
        location: Some(location.clone()),
        ..Form::default()
    };
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    let mut ctx = Context::new(Theme::dark());
    let mut form = new_form();
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(
        form.shelf.root.as_deref(),
        Some(root),
        "{}",
        form.shelf.status
    );
    click(&mut ctx, &mut screen, &mut form, 6);
    ctx.input
        .text
        .push_str(r##"{"color-ty-accent":"#3366ff"}"##);
    settle(&mut ctx, &mut screen, &mut form);
    click(&mut ctx, &mut screen, &mut form, 7);
    click(&mut ctx, &mut screen, &mut form, 1);
    assert_eq!(fs::read(&path).unwrap(), ORIGINAL);
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(form.shelf.status, "Settings saved.");
    let saved = fs::read(&path).unwrap();
    let json: serde_json::Value = serde_json::from_slice(&saved).unwrap();
    assert_eq!(json["keep"], "untouched");
    click(&mut ctx, &mut screen, &mut form, 12);
    settle(&mut ctx, &mut screen, &mut form);
    let chosen = Snapshot::read(&location.settings_root().unwrap())
        .unwrap()
        .current()
        .unwrap();
    assert_eq!(ctx.locale(), Locale::ja());
    assert!(chosen.japanese);
    assert_eq!(chosen.palette.accent, 0x3366ff);

    // A second edit rotates the first complete document into the backup.
    click(&mut ctx, &mut screen, &mut form, 0);
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(form.requests, ["save", "reload", "save"]);
    assert_eq!(
        fs::read(root.join("settings/app.previous.json")).unwrap(),
        saved
    );
    fs::write(&path, b"truncated").unwrap();
    assert!(location.open(Choice::Resume, || true).is_err());
    let mut recovered = new_form();
    settle(&mut ctx, &mut screen, &mut recovered);
    assert!(recovered.shelf.root.is_none());
    assert_eq!(
        recovered.shelf.status,
        "Check settings/app.json before restoring."
    );
    click(&mut ctx, &mut screen, &mut recovered, 9);
    assert_eq!(fs::read(&path).unwrap(), b"truncated");
    click(&mut ctx, &mut screen, &mut recovered, 9);
    settle(&mut ctx, &mut screen, &mut recovered);
    assert_eq!(recovered.requests, ["restore"]);
    assert_eq!(
        recovered.shelf.status,
        "Settings recovered. Damaged file kept."
    );
    assert_eq!(recovered.shelf.root.as_deref(), Some(root));
    assert_eq!(fs::read(&path).unwrap(), saved);
    assert_eq!(Snapshot::read(root).unwrap().current(), Some(chosen));
    assert_eq!(ctx.locale(), Locale::ja());
    recovered
}

pub(super) fn expired(mut form: Form) {
    let path = form.root.as_ref().unwrap().join(SETTINGS);
    let before = fs::read(&path).unwrap();
    let mut ctx = Context::new(Theme::dark());
    let mut screen = Offscreen::new(360., 1120., 1.).unwrap();
    settle(&mut ctx, &mut screen, &mut form);
    click(&mut ctx, &mut screen, &mut form, 0);
    click(&mut ctx, &mut screen, &mut form, 3);
    settle(&mut ctx, &mut screen, &mut form);
    assert_eq!(form.requests, ["restore", "save"]);
    assert!(form.shelf.root.is_none());
    assert!(form.location.unwrap().settings_root().is_err());
    assert_eq!(fs::read(path).unwrap(), before);
}
