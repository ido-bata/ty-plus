#![cfg(feature = "installed")]

use std::fs;
use ty_plus_tiles::{
    selected_root,
    settings::Settings,
    workspace::{Choice, Location},
};

#[test]
fn no_marker_or_preference_can_authorize_a_product_write() {
    let folder = tempfile::tempdir().unwrap();
    let root = ty_plus_workspace::migration::create(folder.path()).unwrap();
    let original = root.join("settings/app.json");
    fs::write(&original, b"{}").unwrap();
    assert!(selected_root(&root).is_err());
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    assert!(ty_plus_tiles::library::named_recipes(&root).is_err());
    assert!(Settings::read(&root).get("motion").is_err());
    let preferences = folder.path().join("preferences");
    let active = || root.is_dir() && original.is_file();
    assert!(active());
    for location in [
        Location::Preferences(preferences.clone()),
        Location::Isolated(root.clone()),
        Location::Installed(root.join("TyPlus.aex")),
    ] {
        assert!(location.settings_root().is_err());
        assert!(location.open(Choice::Resume, active).is_err());
        assert!(location.open(Choice::Open(root.clone()), active).is_err());
    }
    assert!(Settings::read(&root)
        .replace("motion", b"{}", active)
        .is_err());
    assert!(!root.join(".ty-plus-motion.json").exists());
    assert!(!preferences.exists());
    assert_eq!(fs::read(original).unwrap(), b"{}");
}
