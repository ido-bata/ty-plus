use super::*;

fn fixture() -> (tempfile::TempDir, PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/workspace");
    fs::create_dir_all(&scratch).unwrap();
    let dir = tempfile::tempdir_in(scratch).unwrap();
    let folder = dir.path().join("作業フォルダー #1 +".repeat(7));
    fs::create_dir(&folder).unwrap();
    let root = crate::migration::create(&folder).unwrap();
    (dir, root)
}

#[test]
fn panel_defaults_and_owned_changes_match_the_cep_reader() {
    let (_dir, root) = fixture();
    let open = || root.is_dir();
    let raw = include_bytes!("../../tests/preferences.json");
    fs::write(root.join(APP), raw).unwrap();
    let snapshot = Snapshot::read(&root).unwrap();
    let mut prefs = snapshot.current().unwrap();
    assert_eq!(prefs, Preferences::default());
    prefs.japanese = true;
    prefs.alignment = false;
    prefs.palette.mode = Mode::Custom;
    prefs.palette.accent = 0xabcdef;
    snapshot.edit(prefs).apply(&root, open).unwrap();
    let mut expected: Value = serde_json::from_slice(raw).unwrap();
    expected["ui"]["language"] = json!("ja");
    expected["ui"]["theme"] = json!("custom");
    expected["ui"]["accentColor"] = json!("#abcdef");
    expected["gestures"]["alignment"] = json!(false);
    assert_eq!(files::document(&root, APP).unwrap(), expected);
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), raw);
}

fn fail_current_rename(root: &Path, restore: Edit, current: &[u8]) -> Failure {
    let interrupted = root.join("interrupted-write");
    let calls = std::cell::Cell::new(0);
    let result = restore.apply(root, || {
        calls.set(calls.get() + 1);
        if calls.get() == 3 {
            // Fail only the app.json rename, leaving backup publication possible.
            let output = fs::read_dir(root.join("settings"))
                .unwrap()
                .map(|entry| entry.unwrap().path())
                .find(|path| {
                    path.file_name()
                        .unwrap()
                        .to_string_lossy()
                        .starts_with("app.json.tmp-")
                        && fs::read(path).unwrap() != current
                })
                .unwrap();
            fs::rename(output, &interrupted).unwrap();
        }
        root.is_dir()
    });
    assert!(interrupted.is_file());
    result.unwrap_err()
}

#[test]
fn interrupted_restore_preserves_the_requested_version_across_restart() {
    let (_dir, root) = fixture();
    let previous = br#"{"version":2,"ui":{"language":"ja"},"extension":"old"}"#;
    let current = br#"{"version":2,"ui":{"language":"en"},"extension":"keep"}"#;
    fs::write(root.join(BACKUP), previous).unwrap();
    fs::write(root.join(APP), current).unwrap();
    let restore = Snapshot::read(&root).unwrap().restore().unwrap();
    assert!(matches!(
        fail_current_rename(&root, restore, current),
        Failure::Unchanged(_)
    ));
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), previous);
    assert_eq!(fs::read(root.join(APP)).unwrap(), current);
    let reopened = Snapshot::read(&root).unwrap();
    assert!(reopened.previous().unwrap().japanese);
    let receipt = reopened
        .restore()
        .unwrap()
        .apply(&root, || root.is_dir())
        .unwrap();
    assert_eq!(receipt.status, Saved::Restored);
    assert!(receipt.matches(&Snapshot::read(&root).unwrap()));
    let saved = files::document(&root, APP).unwrap();
    assert_eq!(saved["ui"]["language"], "ja");
    assert_eq!(saved["extension"], "keep");
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), current);
}

#[test]
fn interrupted_repair_keeps_the_damaged_bytes_and_can_retry_after_restart() {
    let (_dir, root) = fixture();
    let previous = br#"{"version":2,"ui":{"language":"ja"},"extension":"keep"}"#;
    let broken = b"{invalid\xff";
    fs::write(root.join(BACKUP), previous).unwrap();
    fs::write(root.join(APP), broken).unwrap();
    let repair = Snapshot::read(&root).unwrap().restore().unwrap();
    assert!(matches!(
        fail_current_rename(&root, repair, broken),
        Failure::DamagedCopyOnly
    ));
    assert_eq!(fs::read(root.join(APP)).unwrap(), broken);
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), previous);
    assert!(fs::read_dir(root.join("settings"))
        .unwrap()
        .flatten()
        .any(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("app-damaged-")
                && fs::read(entry.path()).unwrap() == broken
        }));
    let reopened = Snapshot::read(&root).unwrap();
    let receipt = reopened
        .restore()
        .unwrap()
        .apply(&root, || root.is_dir())
        .unwrap();
    assert_eq!(receipt.status, Saved::Repaired);
    assert_eq!(fs::read(root.join(APP)).unwrap(), previous);
    assert!(receipt.matches(&Snapshot::read(&root).unwrap()));
}

#[test]
fn failed_backup_rotation_and_unknown_readback_are_not_unchanged() {
    let (_dir, root) = fixture();
    let previous = br#"{"ui":{"language":"ja"}}"#;
    let current = br#"{"ui":{"language":"en"},"keep":2}"#;
    let open = || root.is_dir();
    fs::write(root.join(BACKUP), previous).unwrap();
    fs::write(root.join(APP), current).unwrap();
    let restore = Snapshot::read(&root).unwrap().restore().unwrap();
    let result = restore.publish(&root, open, |from, _| {
        assert_eq!(fs::read(from)?, current);
        Err(io::Error::other("Backup unavailable."))
    });
    assert!(matches!(result, Err(Failure::BackupIncomplete)));
    assert!(Snapshot::read(&root).unwrap().current().unwrap().japanese);
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), previous);
    assert!(fs::read_dir(root.join("settings"))
        .unwrap()
        .flatten()
        .any(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("app-previous-")
                && fs::read(entry.path()).unwrap() == current
        }));
    let edit = Snapshot::read(&root).unwrap().edit(Preferences::default());
    let result = edit.publish(&root, open, |from, to| {
        fs::rename(from, to)?;
        fs::write(root.join(APP), b"{}")
    });
    assert!(matches!(result, Err(Failure::Unknown(_))));
}

#[test]
fn restore_refuses_concurrent_changes_to_another_owned_setting() {
    let (_dir, root) = fixture();
    let previous = br#"{"ui":{"language":"ja"}}"#;
    let current = br#"{"ui":{"language":"en","theme":"light"},"keep":2}"#;
    fs::write(root.join(BACKUP), previous).unwrap();
    fs::write(root.join(APP), EMPTY).unwrap();
    let restore = Snapshot::read(&root).unwrap().restore().unwrap();
    fs::write(root.join(APP), current).unwrap();
    assert!(matches!(
        restore.apply(&root, || root.is_dir()),
        Err(Failure::Unchanged(_))
    ));
    assert_eq!(fs::read(root.join(APP)).unwrap(), current);
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), previous);
}

#[test]
fn a_damaged_first_copy_can_be_rescued_without_downgrading_newer_settings() {
    let (_dir, root) = fixture();
    let open = || root.is_dir();
    let path = root.join(APP);
    fs::write(&path, b"{").unwrap();
    let broken = Snapshot::read(&root).unwrap();
    assert!(broken.damaged());
    broken.restore().unwrap().apply(&root, open).unwrap();
    assert_eq!(
        Snapshot::read(&root).unwrap().current(),
        Some(Preferences::default())
    );
    fs::write(root.join(BACKUP), EMPTY).unwrap();
    fs::write(&path, br#"{"version":3}"#).unwrap();
    let future = Snapshot::read(&root).unwrap();
    assert!(!future.damaged());
    assert!(future.current().is_none());
    assert!(future.restore().is_none());
}

#[test]
fn a_replaced_backup_cannot_be_restored_or_silently_overwritten_if_unreadable() {
    let (_dir, root) = fixture();
    let open = || root.is_dir();
    let path = root.join(APP);
    let backup = root.join(BACKUP);
    fs::write(&path, b"{}").unwrap();
    fs::write(&backup, br#"{"ui":{"language":"ja"}}"#).unwrap();
    let base = Snapshot::read(&root).unwrap();
    let edit = base.restore().unwrap();
    assert!(edit.is_restore());
    fs::write(&backup, b"{").unwrap();
    assert!(edit.apply(&root, open).is_err());
    let fresh = Snapshot::read(&root).unwrap();
    assert_eq!(fresh.current(), Some(Preferences::default()));
    assert!(fresh.restore().is_none());
    let change = fresh.edit(Preferences {
        japanese: true,
        ..Default::default()
    });
    assert!(change.apply(&root, open).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"{}");
    assert_eq!(fs::read(backup).unwrap(), b"{");
}

#[test]
fn disjoint_edits_merge_but_conflicts_and_newer_layouts_are_never_overwritten() {
    let (_dir, root) = fixture();
    let open = || root.is_dir();
    let path = root.join(APP);
    let doc = json!({
        "version":2, "ui":{"language":"en","theme":"system","updateChannel":"beta",
            "panel":{"opaqueExtension":true}}, "gestures":{"keep":5},
        "workspace":{"workspacePanels":{"panel5":{"widgets":[{"id":"a"}]}}}
    });
    fs::write(&path, doc.to_string()).unwrap();
    let original = Snapshot::read(&root).unwrap();
    let mut language = original.current().unwrap();
    language.japanese = true;
    let mut color = original.current().unwrap();
    color.palette.accent = 0x123456;
    color.palette.panel_opacity = 78;
    color.alignment = false;
    original.edit(language).apply(&root, open).unwrap();
    original.edit(color).apply(&root, open).unwrap();
    let saved = fs::read(&path).unwrap();
    let result: Value = serde_json::from_slice(&saved).unwrap();
    assert_eq!(result["workspace"], doc["workspace"]);
    assert_eq!(result["ui"]["language"], "ja");
    assert_eq!(result["ui"]["accentColor"], "#123456");
    assert_eq!(result["ui"]["panel"]["opacity"], 78);
    assert_eq!(result["ui"]["panel"]["opaqueExtension"], true);
    assert_eq!(result["ui"]["updateChannel"], "beta");
    assert_eq!(result["gestures"]["keep"], 5);
    assert_eq!(result["gestures"]["alignment"], false);
    let mut stale = color;
    stale.palette.accent = 0xabcdef;
    assert!(original.edit(stale).apply(&root, open).is_err());
    assert_eq!(fs::read(&path).unwrap(), saved);
    let latest = Snapshot::read(&root).unwrap();
    assert_eq!(latest.previous(), Some(language));
    let mut unrelated = result;
    unrelated["workspace"]["snapshots"] = json!({"saved":1});
    fs::write(&path, unrelated.to_string()).unwrap();
    latest.restore().unwrap().apply(&root, open).unwrap();
    let restored = Snapshot::read(&root).unwrap();
    assert_eq!(restored.current(), Some(language));
    assert_eq!(
        files::document(&root, APP).unwrap()["workspace"],
        unrelated["workspace"]
    );
}

#[test]
fn repair_requires_confirmation_and_keeps_a_byte_identical_copy_of_the_failure() {
    let (_dir, root) = fixture();
    let visible = std::cell::Cell::new(true);
    let open = || visible.get() && root.is_dir();
    let path = root.join(APP);
    let before = br#"{ "version":2,"ui":{"language":"ja"},"keep":true }"#;
    fs::write(&path, before).unwrap();
    let old = Snapshot::read(&root).unwrap();
    old.edit(Preferences::default()).apply(&root, open).unwrap();
    let damaged = b"{ invalid bytes \xff";
    fs::write(&path, damaged).unwrap();
    let repair = Snapshot::read(&root).unwrap();
    assert!(repair.current().is_none());
    assert!(repair
        .edit(Preferences::default())
        .apply(&root, open)
        .is_err());
    visible.set(false);
    assert!(repair.restore().unwrap().apply(&root, open).is_err());
    visible.set(true);
    assert_eq!(fs::read(&path).unwrap(), damaged);
    fs::write(&path, b"[]").unwrap();
    assert!(repair.restore().unwrap().apply(&root, open).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"[]");
    fs::write(&path, damaged).unwrap();
    repair.restore().unwrap().apply(&root, open).unwrap();
    assert_eq!(fs::read(&path).unwrap(), before);
    assert!(fs::read_dir(root.join("settings"))
        .unwrap()
        .flatten()
        .any(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("app-damaged-")
                && fs::read(entry.path()).unwrap() == damaged
        }));
}

#[test]
fn changed_workspace_denied_access_or_closed_session_leave_the_original_alone() {
    let (_dir, root) = fixture();
    let open = || root.is_dir();
    let (_other, other) = fixture();
    let path = root.join(APP);
    fs::write(&path, b"{}").unwrap();
    let state = Snapshot::read(&root).unwrap();
    let changed = Preferences {
        japanese: true,
        ..Default::default()
    };
    assert!(state.edit(changed).apply(&other, open).is_err());
    assert!(!other.join(APP).exists());
    let previous = br#"{"ui":{"language":"ja"}}"#;
    fs::write(root.join(BACKUP), previous).unwrap();
    let calls = std::cell::Cell::new(0);
    assert!(state
        .edit(changed)
        .apply(&root, || {
            calls.set(calls.get() + 1);
            calls.get() < 3
        })
        .is_err());
    assert_eq!(calls.get(), 3);
    assert_eq!(fs::read(&path).unwrap(), b"{}");
    assert_eq!(fs::read(root.join(BACKUP)).unwrap(), previous);
    let original = fs::metadata(&path).unwrap().permissions();
    let mut readonly = original.clone();
    readonly.set_readonly(true);
    fs::set_permissions(&path, readonly).unwrap();
    assert!(state.edit(changed).apply(&root, open).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"{}");
    fs::set_permissions(&path, original).unwrap();
    for bad in [
        r#"{"version":3}"#,
        r#"{"ui":{"theme":"unknown"}}"#,
        r#"{"ui":{"language":"xx"}}"#,
        r#"{"gestures":null}"#,
        r#"{"ui":{"widget":{"opacity":101}}}"#,
        r#"{"ui":{"accentColor":"bad"}}"#,
    ] {
        fs::write(&path, bad).unwrap();
        assert!(Snapshot::read(&root).unwrap().current().is_none());
        assert!(state.edit(changed).apply(&root, open).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), bad);
    }
}

#[test]
fn oversized_settings_or_backup_block_loading_without_changing_the_copy() {
    let (_dir, root) = fixture();
    let mut oversized = b"{}".to_vec();
    oversized.resize(LIMIT + 1, b' ');
    for key in [APP, BACKUP] {
        fs::write(root.join(key), &oversized).unwrap();
        assert!(Snapshot::read(&root).is_err());
        assert_eq!(fs::read(root.join(key)).unwrap(), oversized);
        fs::write(root.join(key), b"{}").unwrap();
    }
    assert_eq!(
        Snapshot::read(&root).unwrap().current(),
        Some(Preferences::default())
    );
}

#[test]
fn round_trip_owned_theme_tokens_without_evaluating_styles_or_overwriting_others() {
    let theme = Palette {
        mode: Mode::Custom,
        accent: 0x01afff,
        text: 0x111111,
        panel: 0xfff1fe,
        widget: 0xaabbcc,
        panel_opacity: 31,
        widget_opacity: 99,
    };
    assert_eq!(Palette::default().import(&theme.export()).unwrap(), theme);
    let oversized = format!("{}{}", theme.export(), " ".repeat(65_536));
    assert!(theme.import(&oversized).is_err());
    assert_eq!(
        theme
            .import(r##"{"color-ty-accent":"#ffffff"}"##)
            .unwrap()
            .accent,
        0xffffff
    );
    for bad in [
        "[]",
        "{}",
        r#"{"color-ty-bg-app":"url(unsafe)"}"#,
        r#"{"text-r":"1"}"#,
        r#"{"color-ty-widget-bg":"rgba(12,13,14,2.1)"}"#,
        r##"{"accent-r":"1","accent-g":"2","accent-b":"3","color-ty-accent":"#ffffff"}"##,
        r#"{"workspace":{"snapshots":null}}"#,
    ] {
        assert!(theme.import(bad).is_err());
    }
}
