//! The user brings one .ffx, not a prepared workspace tree.
use std::{
    fs,
    path::{Path, PathBuf},
};
use ty_plus_tiles::{
    library::{self, AnimationImport, Edit, New},
    load_ffx, Activation, Failed, Panel, Target,
};
use ty_plus_workspace::migration;

fn fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1146");
    fs::create_dir_all(&scratch).unwrap();
    let dir = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = migration::create(dir.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    let source = dir.path().join("字幕 #1.FFX");
    fs::write(&source, b"original fixture").unwrap();
    (dir, root, source)
}

#[test]
fn bringing_a_local_preset_leaves_the_original_independent_of_registration_and_placement() {
    let (_dir, root, source) = fixture();
    assert!(library::create(&root, "字幕 #1", New::Local(source.clone())).is_err());
    let review = AnimationImport::inspect(&root, &source).unwrap();
    assert_eq!(review.title(), "字幕 #1");
    assert!(library::entries(&root).unwrap().is_empty());
    let approved = review.register(&root, || root.is_dir()).unwrap();
    assert_eq!(
        approved,
        AnimationImport::inspect(&root, &source)
            .unwrap()
            .register(&root, || root.is_dir())
            .unwrap()
    );
    let items = library::entries(&root).unwrap();
    assert_eq!(items.len(), 1);
    let entry = &items[0];
    assert_eq!(entry, &approved);
    assert!(entry.panels.is_empty());
    let local = entry.path.as_deref().unwrap();
    assert!(local.starts_with("assets/workspace/presets/"));
    assert_eq!(
        fs::read(root.join(local)).unwrap(),
        fs::read(&source).unwrap()
    );
    assert!(load_ffx(&root, 1).unwrap().is_empty());
    library::edit(&root, entry, Edit::Place(1)).unwrap();
    fs::write(&source, b"updated outside the workspace").unwrap();
    let tile = load_ffx(&root, 1).unwrap().pop().unwrap();
    let mut panel = Panel::default();
    panel.set_visible(true);
    let mut applied = vec![];
    for id in [7, 8] {
        let read = || Target {
            project: "Film".into(),
            comp: 9,
            layers: vec![id],
            position: "0 @ 24 fps".into(),
        };
        Activation::input(&mut panel, &tile, true, || Ok(read()))
            .unwrap()
            .unwrap()
            .run(&root, |ready| {
                ready.apply(
                    || Some(read()),
                    |path, target| {
                        assert_eq!(fs::read(path).unwrap(), b"original fixture");
                        applied.push(target.layers.clone());
                        Ok(String::new())
                    },
                )
            })
            .unwrap();
    }
    assert_eq!(applied, [vec![7], vec![8]]);
    assert_eq!(fs::read(&source).unwrap(), b"updated outside the workspace");
}

const FOLDER: &str = "assets/workspace/presets";

fn register(root: &Path, source: &Path) -> Result<String, Failed> {
    AnimationImport::inspect(root, source)?
        .register(root, || root.is_dir())
        .map(|entry| entry.id)
}

#[test]
fn cancellation_or_stale_approval_does_not_publish_the_copy() {
    let (_dir, root, source) = fixture();
    let (_other_dir, other, _) = fixture();
    let review = || AnimationImport::inspect(&root, &source).unwrap();
    drop(review());
    assert!(review().register(&other, || root.is_dir()).is_err());
    assert!(library::entries(&other).unwrap().is_empty());
    assert_eq!(review().register(&root, || false), Err(Failed::Expired));
    let previous = review();
    fs::write(&source, b"modified fixture").unwrap();
    assert!(previous.register(&root, || root.is_dir()).is_err());
    let stale = review();
    fs::rename(&source, source.with_extension("bak")).unwrap();
    assert!(stale.register(&root, || root.is_dir()).is_err());
    assert!(!root.join(FOLDER).exists());
    assert!(library::entries(&root).unwrap().is_empty());
    fs::write(&source, b"fresh bytes").unwrap();
    register(&root, &source).unwrap();
    assert_eq!(library::entries(&root).unwrap().len(), 1);
}

#[test]
fn a_second_choice_cannot_publish_a_file_replaced_while_waiting_for_the_lock() {
    let (_dir, root, source) = fixture();
    let review = AnimationImport::inspect(&root, &source).unwrap();
    // Replace the source after staging but before publishing the reviewed bytes.
    let result = review.register(&root, || {
        if root.join(FOLDER).is_dir() {
            fs::write(&source, b"new file").unwrap();
        }
        true
    });
    assert!(result.is_err(), "source replacement silently approved");
    assert!(library::entries(&root).unwrap().is_empty());
    assert_eq!(fs::read(&source).unwrap(), b"new file");
}

#[test]
fn losing_the_workspace_lease_never_publishes_a_registration() {
    let (_dir, root, source) = fixture();
    let marker = root.join(".ty-plus-test-copy");
    let held = root.join("previous-marker");
    let review = AnimationImport::inspect(&root, &source).unwrap();
    let result = review.register(&root, || {
        if marker.is_file() {
            fs::rename(&marker, &held).unwrap();
        }
        true
    });
    fs::rename(&held, &marker).unwrap();
    assert!(result.is_err());
    assert!(library::entries(&root).unwrap().is_empty());
    assert!(!root.join(FOLDER).exists());
}

#[test]
fn interrupted_after_publication_keeps_one_reusable_copy() {
    let (_dir, root, source) = fixture();
    let destination = root.join(FOLDER);
    let review = AnimationImport::inspect(&root, &source).unwrap();
    let result = review.register(&root, || {
        !destination.is_dir() || fs::read_dir(&destination).unwrap().next().is_none()
    });
    assert!(matches!(result, Err(Failed::Partial(_))), "{result:?}");
    assert!(library::entries(&root).unwrap().is_empty());
    assert_eq!(fs::read_dir(&destination).unwrap().count(), 1);
    register(&root, &source).unwrap();
    assert_eq!(fs::read_dir(&destination).unwrap().count(), 1);
    assert_eq!(library::entries(&root).unwrap().len(), 1);
}

#[test]
fn repeated_content_keeps_user_metadata_and_never_picks_an_ambiguous_owner() {
    let (dir, root, source) = fixture();
    let id = register(&root, &source).unwrap();
    let entry = || library::entries(&root).unwrap().pop().unwrap();
    library::edit(&root, &entry(), Edit::Rename("User title".into())).unwrap();
    library::edit(&root, &entry(), Edit::Place(2)).unwrap();
    let existing = entry();
    let second = dir.path().join("Another.ffx");
    fs::copy(&source, &second).unwrap();
    assert_eq!(register(&root, &second).unwrap(), id);
    assert_eq!(entry(), existing);
    library::edit(
        &root,
        &existing,
        Edit::Duplicate("Intentional second".into()),
    )
    .unwrap();
    assert!(
        register(&root, &second).is_err(),
        "picked an arbitrary copy"
    );
    assert_eq!(library::entries(&root).unwrap().len(), 2);
    assert_eq!(load_ffx(&root, 2).unwrap().len(), 1);
}

#[test]
fn never_replaces_existing_data_at_the_destination() {
    let (_dir, root, source) = fixture();
    register(&root, &source).unwrap();
    let entry = library::entries(&root).unwrap().pop().unwrap();
    let destination = root.join(entry.path.as_ref().unwrap());
    fs::write(&destination, b"previous user data").unwrap();
    assert!(register(&root, &source).is_err());
    assert_eq!(fs::read(&destination).unwrap(), b"previous user data");
    assert_eq!(fs::read(&source).unwrap(), b"original fixture");
    assert_eq!(library::entries(&root).unwrap().len(), 1);
}

#[test]
fn review_rejects_non_presets_empty_files_directories_and_non_local_paths() {
    let (dir, root, source) = fixture();
    let directory = dir.path().join("folder.ffx");
    fs::create_dir(&directory).unwrap();
    let empty = dir.path().join("empty.ffx");
    fs::write(&empty, []).unwrap();
    let script = source.with_extension("jsx");
    fs::copy(&source, &script).unwrap();
    let escape = directory.join("..").join(source.file_name().unwrap());
    for invalid in [
        &directory,
        &empty,
        &script,
        &escape,
        Path::new("relative.ffx"),
    ] {
        assert!(AnimationImport::inspect(&root, invalid).is_err());
    }
    assert!(library::entries(&root).unwrap().is_empty());
}

#[cfg(unix)]
#[test]
fn review_and_confirmation_refuse_source_and_destination_links() {
    use std::os::unix::fs::symlink;
    let (dir, root, source) = fixture();
    let alias = dir.path().join("alias");
    symlink(dir.path(), &alias).unwrap();
    let nested = alias.join(source.file_name().unwrap());
    assert!(AnimationImport::inspect(&root, &nested).is_err());
    let review = AnimationImport::inspect(&root, &source).unwrap();
    let old = source.with_extension("old.ffx");
    fs::rename(&source, &old).unwrap();
    symlink(&old, &source).unwrap();
    assert!(AnimationImport::inspect(&root, &source).is_err());
    assert!(review.register(&root, || root.is_dir()).is_err());
    let external = dir.path().join("external");
    fs::create_dir(&external).unwrap();
    fs::create_dir_all(root.join("assets/workspace")).unwrap();
    symlink(&external, root.join(FOLDER)).unwrap();
    assert!(register(&root, &old).is_err());
    assert!(library::entries(&root).unwrap().is_empty());
    assert_eq!(fs::read_dir(&external).unwrap().count(), 0);
}

#[test]
fn two_reviews_before_the_first_confirmation_share_one_copy_and_one_registration() {
    let (_dir, root, source) = fixture();
    let first = AnimationImport::inspect(&root, &source).unwrap();
    let second = AnimationImport::inspect(&root, &source).unwrap();
    let saved = first.register(&root, || root.is_dir()).unwrap();
    let reused = second.register(&root, || root.is_dir()).unwrap();
    assert_eq!(reused, saved);
    assert_eq!(library::entries(&root).unwrap(), [saved]);
    assert_eq!(fs::read_dir(root.join(FOLDER)).unwrap().count(), 1);
    assert!(load_ffx(&root, 1).unwrap().is_empty());
}

#[test]
fn confirmation_never_changes_a_previous_registration_when_the_source_is_revised() {
    let (_dir, root, source) = fixture();
    let previous = register(&root, &source).unwrap();
    let entry = library::entries(&root).unwrap().pop().unwrap();
    library::edit(&root, &entry, Edit::Place(1)).unwrap();
    fs::write(&source, b"revised outside").unwrap();
    let current = register(&root, &source).unwrap();
    assert_ne!(previous, current);
    let entries = library::entries(&root).unwrap();
    assert_eq!(entries.len(), 2);
    let earlier = entries.iter().find(|e| e.id == previous).unwrap();
    let later = entries.iter().find(|e| e.id == current).unwrap();
    assert_eq!(earlier.panels, [1]);
    assert!(later.panels.is_empty());
    assert_eq!(
        fs::read(root.join(earlier.path.as_ref().unwrap())).unwrap(),
        b"original fixture"
    );
    assert_eq!(
        fs::read(root.join(later.path.as_ref().unwrap())).unwrap(),
        b"revised outside"
    );
}

#[cfg(unix)]
#[test]
fn a_control_character_in_the_displayed_source_path_must_not_enter_the_review() {
    let (dir, root, source) = fixture();
    let folder = dir.path().join("first\nsecond");
    fs::create_dir(&folder).unwrap();
    let hidden = folder.join("preset.ffx");
    fs::copy(source, &hidden).unwrap();
    assert!(AnimationImport::inspect(&root, &hidden).is_err());
}
