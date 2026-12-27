//! Exercise the same workspace, preview and registration paths as the panel.
//! Only generated test data is transferred. Never execute fixture assets.
use serde_json::{json, Value};
use std::{
    cell::Cell,
    fs,
    path::{Path, PathBuf},
};
use ty_plus_tiles::{
    library::{self, Edit, Entry, New},
    load_ffx, preview,
    workspace::{Choice, Location},
};

const FOLDER: &str = "assets/workspace/presets/Title Pack";
const MAIN: &str = "assets/workspace/presets/Title Pack/Sub/Title.FFX";
const SIDE: &str = "assets/workspace/presets/Title Pack/Sub/title.GIF";
const META: &str = "assets/workspace/meta/caption.png";
const PRESETS: &str = "presets/presets.json";
const GROUPS: &str = "groups/groups.json";

struct Fixture {
    run: tempfile::TempDir,
    root: PathBuf,
    location: Location,
    visible: Cell<bool>,
}
impl Fixture {
    fn new() -> Self {
        let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1124");
        fs::create_dir_all(&scratch).unwrap();
        let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
        let location = Location::Preferences(run.path().join("preferences"));
        let parent = run.path().join("source");
        fs::create_dir(&parent).unwrap();
        let visible = Cell::new(true);
        let root = location
            .open(Choice::New(parent), || visible.get())
            .unwrap();
        fs::create_dir_all(root.join(FOLDER).join("Sub")).unwrap();
        fs::create_dir_all(root.join("assets/workspace/meta")).unwrap();
        fs::write(root.join(MAIN), b"test animation").unwrap();
        fs::write(root.join(FOLDER).join("Fade.ffx"), b"test fade").unwrap();
        fs::write(root.join(FOLDER).join("._Fade.ffx"), b"metadata").unwrap();
        let picture = image::RgbaImage::from_pixel(160, 80, image::Rgba([12, 34, 56, 255]));
        picture.save(root.join(SIDE)).unwrap();
        picture.save(root.join(META)).unwrap();
        Self {
            run,
            root,
            location,
            visible,
        }
    }

    fn directory(&self, name: &str) -> PathBuf {
        let folder = self.run.path().join(name);
        fs::create_dir(&folder).unwrap();
        folder
    }

    fn folder(&self) -> String {
        library::create(
            &self.root,
            "Titles",
            New::Folder {
                path: FOLDER.into(),
                recursive: true,
            },
        )
        .unwrap()
    }

    fn export(&self) -> PathBuf {
        self.location
            .export(&self.root, &self.directory("out"), || self.visible.get())
            .unwrap()
    }

    fn import(&self, source: &Path, destination: &Path) -> Result<PathBuf, ty_plus_tiles::Failed> {
        self.location.open(
            Choice::ImportPack {
                source: source.to_owned(),
                destination: destination.to_owned(),
            },
            || self.visible.get(),
        )
    }
}

fn entry(root: &Path, id: &str) -> Entry {
    library::entries(root)
        .unwrap()
        .into_iter()
        .find(|e| e.id == id)
        .unwrap()
}

fn document(root: &Path, name: &str) -> Value {
    serde_json::from_slice(&fs::read(root.join(name)).unwrap()).unwrap()
}

fn save(root: &Path, name: &str, value: Value) {
    fs::write(root.join(name), value.to_string()).unwrap();
}

#[test]
fn unregistering_a_member_expires_cached_results_including_the_empty_query() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    let id = fixture.folder();
    let group = entry(root, &id);
    let cached = library::entries(root).unwrap();
    let removed = library::members(&group, &cached)
        .into_iter()
        .find(|e| e.path.as_deref() == Some(MAIN))
        .unwrap();
    let mut panel = ty_plus_tiles::Panel::default();
    panel.set_visible(true);
    let before = fs::read(root.join(MAIN)).unwrap();
    let matches = || {
        let mut titles = library::matching(&cached, "Sub/Title.ffx")
            .into_iter()
            .map(|row| row.title.as_str())
            .collect::<Vec<_>>();
        titles.sort_unstable();
        titles
    };
    // A hit includes both the containing folder and its ancestor.
    assert_eq!(matches(), ["Sub", "Title", "Titles"]);
    let cancel = library::request_removal(&mut panel, removed).unwrap();
    assert!(panel.answer(&cancel, false).is_none());
    assert_eq!(matches(), ["Sub", "Title", "Titles"]);
    assert_eq!(library::members(&group, &cached).len(), 2);
    let ticket = library::request_removal(&mut panel, removed).unwrap();
    library::confirm_removal(root, panel.answer(&ticket, true).unwrap()).unwrap();
    assert!(!removed.visible());
    assert!(matches().is_empty());
    assert!(library::matching(&cached, "")
        .iter()
        .all(|row| row.id != removed.id));
    assert!(library::members(&group, &cached)
        .iter()
        .all(|row| row.id != removed.id));
    let fresh = library::entries(root).unwrap();
    assert!(library::matching(&fresh, "Sub/Title.ffx").is_empty());
    let remaining = library::members(&entry(root, &id), &fresh);
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].title, "Fade");
    assert_eq!(fs::read(root.join(MAIN)).unwrap(), before);
}

#[test]
fn old_ids_ancestors_siblings_and_repeated_placements_survive_an_independent_import() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    save(
        root,
        PRESETS,
        json!({"version":1,"presets":[
            {"id":"original","type":"preset","title":"字幕","description":"Lower third",
             "filePath":MAIN,"data":{"legacy":"keep"}}
        ]}),
    );
    save(
        root,
        GROUPS,
        json!({"version":1,"groups":[
            {"id":"old-group","title":"Sub","presetIds":["ppi:original"],
             "iconRules":[{"icon":{"type":"image","param":{"src":META}},"filter":{"tag":"a"}}]}
        ]}),
    );
    let group = fixture.folder();
    assert_eq!(fixture.folder(), group);
    let items = library::entries(root).unwrap();
    assert_eq!(items.len(), 4);
    let ordered = library::members(&entry(root, &group), &items);
    assert_eq!(
        ordered.iter().map(|e| e.title.as_str()).collect::<Vec<_>>(),
        ["Fade", "字幕"]
    );
    assert_eq!(entry(root, "old-group").members, ["original"]);
    for query in ["字幕", " LOWER THIRD ", "sub/title.ffx"] {
        assert_eq!(library::matching(&items, query).len(), 3);
    }
    let thumb = preview::read(root, &entry(root, "original"))
        .unwrap()
        .unwrap();
    assert!(thumb.path.ends_with("title.GIF"));
    assert_eq!(
        (thumb.width, thumb.height, thumb.rgba.len()),
        (64, 32, 8192)
    );
    assert!(entry(root, "original").icon.is_none());
    for panel in [1, 1, 3] {
        library::edit(root, &entry(root, "original"), Edit::Place(panel)).unwrap();
    }
    library::edit(root, &entry(root, "old-group"), Edit::Place(2)).unwrap();
    let copy = library::edit(
        root,
        &entry(root, "original"),
        Edit::Duplicate("Separate".into()),
    )
    .unwrap();
    library::edit(
        root,
        &entry(root, &copy),
        Edit::Description("Only this copy".into()),
    )
    .unwrap();
    preview::replace(root, &entry(root, &copy), Path::new(META), true).unwrap();
    preview::replace(root, &entry(root, &group), Path::new(META), false).unwrap();
    let expected = load_ffx(root, 1)
        .unwrap()
        .into_iter()
        .map(|t| t.placement_id)
        .collect::<Vec<_>>();
    assert_eq!(expected.len(), 2);
    let footage = "assets/workspace/footage/clip.mov";
    let plugin = "assets/workspace/effect.aex";
    fs::create_dir_all(root.join("assets/workspace/footage")).unwrap();
    for path in [footage, plugin] {
        fs::write(root.join(path), b"metadata only").unwrap();
        library::create(root, "External", New::Local(path.into())).unwrap();
    }
    save(root, "settings/app.json", json!({"private":"omit"}));
    let group_doc = document(root, GROUPS);
    let pack = fixture.export();
    assert!(pack.join(MAIN).is_file() && pack.join(SIDE).is_file() && pack.join(META).is_file());
    assert!(!pack.join("data/settings/app.json").exists());
    assert!(!pack.join(footage).exists() && !pack.join(plugin).exists());
    fs::rename(root, fixture.run.path().join("disconnected")).unwrap();
    let restored = fixture
        .import(&pack, &fixture.directory("restored"))
        .unwrap();
    assert_eq!(
        fixture
            .location
            .open(Choice::Resume, || fixture.visible.get())
            .unwrap(),
        restored
    );
    assert_eq!(document(&restored, GROUPS), group_doc);
    assert_eq!(entry(&restored, "original").panels, [1, 1, 3]);
    assert_eq!(entry(&restored, "original").description, "Lower third");
    assert!(entry(&restored, "original").icon.is_none());
    assert_eq!(entry(&restored, &copy).icon.as_deref(), Some(META));
    assert_eq!(entry(&restored, &copy).description, "Only this copy");
    assert!(entry(&restored, &copy).panels.is_empty());
    assert_eq!(entry(&restored, &group).picture.as_deref(), Some(META));
    assert_eq!(
        document(&restored, PRESETS)["presets"][0]["data"]["legacy"],
        "keep"
    );
    assert_eq!(
        load_ffx(&restored, 1)
            .unwrap()
            .into_iter()
            .map(|t| t.placement_id)
            .collect::<Vec<_>>(),
        expected
    );
    let replacement = "assets/workspace/presets/recovered.ffx";
    fs::rename(restored.join(MAIN), restored.join(replacement)).unwrap();
    assert!(load_ffx(&restored, 3).unwrap()[0].unavailable.is_some());
    library::edit(
        &restored,
        &entry(&restored, "original"),
        Edit::Relink(replacement.into()),
    )
    .unwrap();
    assert_eq!(entry(&restored, &copy).path.as_deref(), Some(MAIN));
    assert!(load_ffx(&restored, 3).unwrap()[0].unavailable.is_none());
    assert_eq!(entry(&restored, "old-group").members, ["original"]);
}

#[test]
fn failure_keeps_the_previous_workspace_and_never_publishes_a_partial_target() {
    let fixture = Fixture::new();
    fixture.folder();
    let parent = fixture.directory("destination");
    let count = Cell::new(0);
    let cancelled = fixture.location.export(&fixture.root, &parent, || {
        count.set(count.get() + 1);
        count.get() < 4
    });
    assert!(cancelled.is_err());
    assert!(fs::read_dir(&parent).unwrap().next().is_none());
    let pack = fixture.export();
    let index = document(&pack, "manifest.json");
    save(&pack, "manifest.json", json!({"version":2,"files":{}}));
    assert!(fixture.import(&pack, &parent).is_err());
    save(&pack, "manifest.json", index);
    let original = fs::read(pack.join(MAIN)).unwrap();
    fs::write(pack.join(MAIN), b"changed").unwrap();
    assert!(fixture.import(&pack, &parent).is_err());
    fs::write(pack.join(MAIN), original).unwrap();
    fs::write(pack.join(SIDE), b"changed").unwrap();
    assert!(fixture.import(&pack, &parent).is_err());
    assert!(fs::read_dir(&parent).unwrap().next().is_none());
    assert_eq!(
        fixture
            .location
            .open(Choice::Resume, || fixture.visible.get())
            .unwrap(),
        fixture.root
    );
    fs::write(parent.join("keep"), b"existing").unwrap();
    assert!(fixture.import(&pack, &parent).is_err());
    assert_eq!(fs::read(parent.join("keep")).unwrap(), b"existing");
    let mut doc = document(&fixture.root, PRESETS);
    doc["version"] = json!(99);
    save(&fixture.root, PRESETS, doc.clone());
    assert!(fixture
        .location
        .export(&fixture.root, &fixture.directory("rejected"), || fixture
            .visible
            .get())
        .is_err());
    assert_eq!(document(&fixture.root, PRESETS), doc);
}

#[test]
fn cancelling_import_or_reading_a_malformed_catalog_retains_the_active_copy() {
    let fixture = Fixture::new();
    fixture.folder();
    let pack = fixture.export();
    let parent = fixture.directory("cancelled");
    let before = fs::read(fixture.root.join(PRESETS)).unwrap();
    fixture.visible.set(false);
    assert!(matches!(
        fixture.import(&pack, &parent),
        Err(ty_plus_tiles::Failed::Expired)
    ));
    fixture.visible.set(true);
    let count = Cell::new(0);
    let transfer = fixture.location.open(
        Choice::ImportPack {
            source: pack.clone(),
            destination: parent.clone(),
        },
        || {
            count.set(count.get() + 1);
            fixture.visible.get() && count.get() < 4
        },
    );
    assert!(transfer.is_err());
    assert!(count.get() >= 4);
    assert!(fs::read_dir(&parent).unwrap().next().is_none());
    for name in ["data/presets/presets.json", "data/groups/groups.json"] {
        let original = fs::read(pack.join(name)).unwrap();
        for bad in [json!([]), json!("invalid"), json!(null)] {
            save(&pack, name, bad.clone());
            assert!(fixture.import(&pack, &parent).is_err());
            assert_eq!(document(&pack, name), bad);
            assert!(fs::read_dir(&parent).unwrap().next().is_none());
        }
        fs::write(pack.join(name), original).unwrap();
    }
    assert_eq!(
        fixture
            .location
            .open(Choice::Resume, || fixture.visible.get())
            .unwrap(),
        fixture.root
    );
    assert_eq!(fs::read(fixture.root.join(PRESETS)).unwrap(), before);
    assert!(fixture.import(&pack, &parent).is_ok());
}

#[test]
fn read_a_legacy_workspace_prefix_without_guessing_external_files() {
    let fixture = Fixture::new();
    fixture.folder();
    let pack = fixture.export();
    fs::rename(
        pack.join("manifest.json"),
        fixture.run.path().join("modern-index"),
    )
    .unwrap();
    fs::rename(pack.join("assets/workspace"), pack.join("workspace")).unwrap();
    fs::rename(
        pack.join("assets"),
        fixture.run.path().join("modern-assets"),
    )
    .unwrap();
    let mut doc = document(&pack, "data/presets/presets.json");
    let target = &mut doc["presets"][0]["filePath"];
    let path = target
        .as_str()
        .unwrap()
        .strip_prefix("assets/")
        .unwrap()
        .to_owned();
    *target = json!("workspace/../../outside.ffx");
    save(&pack, "data/presets/presets.json", doc.clone());
    let destination = fixture.directory("restored");
    assert!(fixture.import(&pack, &destination).is_err());
    doc["presets"][0]["filePath"] = json!(path);
    save(&pack, "data/presets/presets.json", doc);
    let restored = fixture.import(&pack, &destination).unwrap();
    assert_eq!(fs::read(restored.join(MAIN)).unwrap(), b"test animation");
    assert!(restored.join(SIDE).is_file());
}

#[test]
fn invalid_oversized_and_changed_images_leave_the_catalog_untouched() {
    let fixture = Fixture::new();
    let root = &fixture.root;
    let id = library::create(root, "Title", New::Local(MAIN.into())).unwrap();
    let before = document(root, PRESETS);
    let selected = entry(root, &id);
    fs::write(root.join(SIDE), b"broken").unwrap();
    assert!(preview::read(root, &selected).is_err());
    assert!(preview::replace(root, &selected, Path::new(SIDE), true).is_err());
    image::RgbaImage::new(2049, 1)
        .save(root.join(META))
        .unwrap();
    assert!(preview::replace(root, &selected, Path::new(META), false).is_err());
    fs::File::options()
        .write(true)
        .open(root.join(META))
        .unwrap()
        .set_len((8 << 20) + 1)
        .unwrap();
    assert!(preview::replace(root, &selected, Path::new(META), false).is_err());
    assert!(library::edit(
        root,
        &selected,
        Edit::Picture {
            path: META.into(),
            sha256: "changed".into(),
            icon: false,
        }
    )
    .is_err());
    assert_eq!(document(root, PRESETS), before);
}

#[cfg(unix)]
#[test]
fn links_cannot_expand_the_folder_or_pack_boundary() {
    let fixture = Fixture::new();
    let outside = fixture.run.path().join("outside.ffx");
    fs::write(&outside, b"private").unwrap();
    let link = fixture.root.join(FOLDER).join("link.ffx");
    std::os::unix::fs::symlink(&outside, &link).unwrap();
    assert!(library::create(
        &fixture.root,
        "Folder",
        New::Folder {
            path: FOLDER.into(),
            recursive: true
        }
    )
    .is_err());
    assert!(library::entries(&fixture.root).unwrap().is_empty());
    assert!(library::create(&fixture.root, "Link", New::Local(link)).is_err());
    assert_eq!(fs::read(outside).unwrap(), b"private");
}

mod review;
