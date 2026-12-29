//! Exercise the same CPUI hit regions, editor and file-backed history as the dock.
#[path = "../../../panel/src/dock/display.rs"]
pub mod display;
#[path = "../../../panel/src/ui/grid.rs"]
pub mod grid;
mod membership;
#[path = "../../../panel/src/ui/navigation.rs"]
pub mod navigation;
mod operations;
#[path = "../../../panel/src/ui/position.rs"]
pub mod position;
#[path = "../../../panel/src/ui/quick.rs"]
pub mod quick;

use cpui::{App, Context, Key, Offscreen, Rect, Theme, Ui};
use grid::{Frame, Intent, Item, Registration, Tab};
use serde_json::json;
use std::{collections::BTreeMap, fs, path::Path, sync::Arc};
use ty_plus_tiles::{
    library::{self, Entry},
    load_ffx,
    workspace::{Board, Change},
    FfxTile,
};

fn workspace() -> (tempfile::TempDir, std::path::PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/1121");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = ty_plus_workspace::migration::create(run.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    fs::write(root.join("assets/workspace/example.ffx"), b"fixture").unwrap();
    fs::write(root.join("assets/workspace/example.js"), "// fixture").unwrap();
    let presets = json!({"version":1,"presets":[
        {"id":"p","type":"preset","filePath":"assets/workspace/example.ffx",
         "title":"字幕のフェードと表示位置を調整するプリセット".repeat(3)},
        {"id":"s","type":"script","title":"Review","filePath":"assets/workspace/example.js"}
    ]});
    fs::write(root.join("presets/presets.json"), presets.to_string()).unwrap();
    let widgets = json!({"version":1,"widgets":[{"id":"widget","type":"align"}]});
    fs::write(root.join("widgets/widgets.json"), widgets.to_string()).unwrap();
    for panel in 1..=5 {
        let layout = json!({
            "version":2,
            "items":[
                {"id":"copy","x":1,"y":0,"width":2,"height":1},
                {"id":"wsi:widget","x":0,"y":1,"width":1,"height":2,"legacy":true},
                {"id":"first","x":0,"y":0,"width":1,"height":1},
                {"id":"s1","x":1,"y":1,"width":1,"height":1}
            ],
            "presetLayoutRoster":[
                {"placementId":"copy","presetRefId":"p"},
                {"placementId":"s1","presetRefId":"s"},
                {"placementId":"first","presetRefId":"p"}
            ],
            "keep":panel
        });
        fs::write(
            root.join(format!("workspaces/workspace-{panel}.json")),
            layout.to_string(),
        )
        .unwrap();
    }
    (run, root)
}

#[derive(Default)]
struct Dock {
    tabs: [Tab; 5],
    panel: u8,
    animations: Vec<FfxTile>,
    rows: Vec<Entry>,
    recipes: Vec<library::Recipe>,
    frame: Frame,
    events: Vec<Intent>,
    buttons: BTreeMap<&'static str, Rect>,
    edit: Option<Change>,
    busy: bool,
}

impl Dock {
    fn open(&mut self, root: &Path, panel: u8) {
        self.panel = panel;
        self.animations = load_ffx(root, panel).unwrap();
        self.rows = library::entries(root).unwrap();
        self.recipes = library::recipes(root, panel).unwrap();
        let tab = &mut self.tabs[usize::from(panel - 1)];
        let board = Tab::resume(tab.board.clone(), Board::read(root, panel).unwrap());
        tab.install(board, &self.animations, None);
    }

    fn commit(&mut self, root: &Path) -> bool {
        let tab = &mut self.tabs[usize::from(self.panel - 1)];
        let mut next = (**tab.board.as_ref().unwrap()).clone();
        let active = || tab.unlocked;
        let changed = next.edit(root, self.edit.take().unwrap(), active).unwrap();
        let reloaded = Tab::resume(Some(Arc::new(next)), Board::read(root, self.panel).unwrap());
        self.animations = load_ffx(root, self.panel).unwrap();
        tab.install(reloaded, &self.animations, None);
        changed
    }

    fn rect(&self, id: &str) -> Rect {
        self.frame
            .hits
            .iter()
            .find(|hit| hit.placement == id)
            .unwrap()
            .response
            .rect()
    }
}

impl App for Dock {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        let tab = &mut self.tabs[usize::from(self.panel - 1)];
        let registrations = self.rows.iter().enumerate().filter_map(|(index, entry)| {
            (entry.kind == "script").then_some(Registration {
                id: &entry.id,
                placement: None,
                revision: &entry.revision,
                title: &entry.title,
                kind: "Script",
                item: Item::Library(index),
                reason: None,
            })
        });
        ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
            let operations = self
                .recipes
                .iter()
                .enumerate()
                .filter_map(Registration::operation);
            self.frame = tab.show(
                ui,
                self.panel,
                self.busy,
                &self.animations,
                registrations.chain(operations),
            );
            if let Some(intent) = self.frame.intent.take() {
                self.events.push(intent);
            }
            self.buttons.clear();
            if let Some(command) = position::edit(ui, tab, self.busy, |key, response| {
                self.buttons.insert(key, response.rect());
            }) {
                self.edit = Some(command);
            }
        });
    }
}

fn settle(ctx: &mut Context, surface: &mut Offscreen, dock: &mut Dock) {
    for _ in 0..3 {
        ctx.frame(surface, dock);
    }
}

fn click(ctx: &mut Context, surface: &mut Offscreen, dock: &mut Dock, area: Rect) {
    assert!(area.w > 8. && area.h > 8.);
    // The far corner distinguishes the full saved footprint from one grid unit.
    ctx.input.pointer = Some((area.right() - 6., area.bottom() - 6.));
    ctx.input.down = true;
    ctx.input.pressed = true;
    ctx.frame(surface, dock);
    ctx.input.down = false;
    ctx.input.released = true;
    settle(ctx, surface, dock);
}

#[test]
fn a_dirty_draft_blocks_other_tiles_and_layout_commands_until_cancelled() {
    let (_run, root) = workspace();
    let mut dock = Dock::default();
    dock.open(&root, 1);
    dock.tabs[0].unlocked = true;
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(360., 600., 1.).unwrap();
    settle(&mut ctx, &mut surface, &mut dock);
    let other = dock.rect("first");
    let widget = dock.rect("wsi:widget");
    click(&mut ctx, &mut surface, &mut dock, widget);
    dock.tabs[0].selected.as_mut().unwrap().1.x = 3;
    settle(&mut ctx, &mut surface, &mut dock);
    let draft = dock.tabs[0].selected.clone();
    assert!(dock.tabs[0].dirty());
    click(&mut ctx, &mut surface, &mut dock, other);
    assert_eq!(dock.tabs[0].selected, draft);
    assert!(dock.edit.is_none() && dock.events.is_empty());
    let tree = ctx.accessibility();
    for label in [
        "Add widget",
        "Undo layout",
        "Redo layout",
        "Save position snapshot",
        "Restore positions",
        "Delete snapshot",
    ] {
        assert!(
            !tree
                .nodes
                .iter()
                .any(|(_, node)| node.label() == Some(label) && !node.is_disabled()),
            "{label} is enabled"
        );
    }
    let cancel = dock.buttons["Cancel changes"];
    click(&mut ctx, &mut surface, &mut dock, cancel);
    assert!(!dock.tabs[0].dirty());
    assert_eq!(dock.rect("wsi:widget"), widget);
    click(&mut ctx, &mut surface, &mut dock, other);
    assert_eq!(dock.tabs[0].selected.as_ref().unwrap().0, "first");
}

#[test]
fn duplicate_and_widget_hits_follow_geometry_and_keyboard_order_at_each_scale() {
    let (_run, root) = workspace();
    for width in [240., 360., 600.] {
        for scale in [1., 2.] {
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, 360., scale).unwrap();
            let mut dock = Dock::default();
            dock.open(&root, 1);
            settle(&mut ctx, &mut surface, &mut dock);
            let order: Vec<_> = dock
                .frame
                .hits
                .iter()
                .map(|h| h.placement.as_str())
                .collect();
            assert_eq!(order, ["first", "copy", "wsi:widget", "s1"]);
            let first = dock.rect("first");
            let copy = dock.rect("copy");
            let widget = dock.rect("wsi:widget");
            assert_eq!((first.w, first.h), (48., 48.));
            assert_eq!((copy.x - first.x, copy.w, copy.h), (52., 100., 48.));
            assert_eq!((widget.y - first.y, widget.w, widget.h), (52., 48., 100.));
            assert!(copy.right() <= width);
            click(&mut ctx, &mut surface, &mut dock, first);
            assert_eq!(dock.tabs[0].chosen().unwrap().placement_id, "first");
            ctx.input.push_key(Key::Tab);
            settle(&mut ctx, &mut surface, &mut dock);
            assert!(dock.frame.hits[1].response.focused());
            ctx.input.push_key(Key::Enter);
            settle(&mut ctx, &mut surface, &mut dock);
            assert_eq!(dock.tabs[0].chosen().unwrap().placement_id, "copy");
            assert!(dock.events.is_empty());
            click(&mut ctx, &mut surface, &mut dock, copy);
            assert_eq!(dock.tabs[0].chosen().unwrap().placement_id, "copy");
            click(&mut ctx, &mut surface, &mut dock, widget);
            assert_eq!(dock.events, [Intent::Open(Item::Align)]);
            let script = dock.rect("s1");
            click(&mut ctx, &mut surface, &mut dock, script);
            assert_eq!(dock.events.last(), Some(&Intent::Open(Item::Library(1))));
            dock.busy = true;
            settle(&mut ctx, &mut surface, &mut dock);
            click(&mut ctx, &mut surface, &mut dock, widget);
            assert_eq!(dock.events.len(), 2);
        }
    }
}

#[test]
fn reloading_cep_settings_changes_both_axes_and_the_hit_target_without_editing_files() {
    let (_run, root) = workspace();
    let mut dock = Dock::default();
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(360., 400., 2.).unwrap();
    dock.open(&root, 1);
    settle(&mut ctx, &mut surface, &mut dock);
    let first = dock.rect("first");
    let old_copy = dock.rect("copy");
    let settings = root.join("settings/app.json");
    let source = json!({"workspace":{"grid":{"cellSize":"95.6","gap":12,"radius":9}},"keep":true})
        .to_string();
    fs::write(&settings, &source).unwrap();
    dock.open(&root, 1);
    settle(&mut ctx, &mut surface, &mut dock);
    let copy = dock.rect("copy");
    let widget = dock.rect("wsi:widget");
    assert_eq!((copy.x - first.x, copy.w, copy.h), (108., 204., 96.));
    assert_eq!((widget.y - first.y, widget.w, widget.h), (108., 96., 204.));
    // Six pixels inside the former copy now fall in the gap between tiles.
    let former_hit = Rect::new(old_copy.x, old_copy.y, 56., old_copy.h);
    click(&mut ctx, &mut surface, &mut dock, former_hit);
    assert!(dock.tabs[0].chosen().is_none());
    click(&mut ctx, &mut surface, &mut dock, copy);
    assert_eq!(dock.tabs[0].chosen().unwrap().placement_id, "copy");
    assert_eq!(fs::read_to_string(settings).unwrap(), source);
}

#[test]
fn widget_move_and_resize_are_undoable_after_switching_all_five_panels() {
    let (_run, root) = workspace();
    let mut dock = Dock::default();
    dock.open(&root, 1);
    let path = root.join("workspaces/workspace-1.json");
    let original: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(240., 900., 1.).unwrap();
    dock.tabs[0].unlocked = true;
    settle(&mut ctx, &mut surface, &mut dock);
    let before = dock.rect("wsi:widget");
    click(&mut ctx, &mut surface, &mut dock, before);
    assert!(dock.events.is_empty());
    let save = dock.buttons["Save position snapshot"];
    click(&mut ctx, &mut surface, &mut dock, save);
    assert!(dock.commit(&root));
    let (id, draft) = dock.tabs[0].selected.as_mut().unwrap();
    assert_eq!(id.as_str(), "wsi:widget");
    draft.x = 1;
    draft.y = 2;
    draft.width = 2;
    draft.height = 1;
    settle(&mut ctx, &mut surface, &mut dock);
    let apply = dock.buttons["Save position and size"];
    click(&mut ctx, &mut surface, &mut dock, apply);
    assert!(dock.commit(&root));
    settle(&mut ctx, &mut surface, &mut dock);
    let after = dock.rect("wsi:widget");
    assert_eq!((after.x - before.x, after.y - before.y), (52., 52.));
    assert_eq!((after.w, after.h), (100., 48.));
    dock.tabs[0].unlocked = false;
    settle(&mut ctx, &mut surface, &mut dock);
    click(&mut ctx, &mut surface, &mut dock, before);
    assert!(dock.events.is_empty());
    click(&mut ctx, &mut surface, &mut dock, after);
    assert_eq!(dock.events, [Intent::Open(Item::Align)]);
    dock.tabs[0].unlocked = true;
    for number in 2..=5 {
        dock.open(&root, number);
        settle(&mut ctx, &mut surface, &mut dock);
        assert_eq!(dock.rect("wsi:widget"), before);
        let tab = &mut dock.tabs[usize::from(number - 1)];
        assert!(!tab.unlocked && tab.selected.is_none());
        tab.query = format!("independent {number}");
    }
    dock.open(&root, 1);
    assert!(dock.tabs[0].unlocked && dock.tabs[0].query.is_empty());
    for (label, expected) in [
        ("Undo layout", before),
        ("Redo layout", after),
        ("Restore positions", before),
        ("Delete snapshot", before),
    ] {
        settle(&mut ctx, &mut surface, &mut dock);
        let button = dock.buttons[label];
        click(&mut ctx, &mut surface, &mut dock, button);
        assert!(dock.commit(&root));
        settle(&mut ctx, &mut surface, &mut dock);
        assert_eq!(dock.rect("wsi:widget"), expected);
    }
    let restored: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    assert_eq!(restored, original);
    let restore = dock.buttons["Restore positions"];
    click(&mut ctx, &mut surface, &mut dock, restore);
    assert!(!dock.commit(&root));
    for number in 2..=5 {
        let path = root.join(format!("workspaces/workspace-{number}.json"));
        let read: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(read["items"], original["items"]);
        assert_eq!(dock.tabs[number - 1].query, format!("independent {number}"));
    }
}

#[test]
fn a_position_only_change_moves_the_hit_and_an_old_snapshot_cannot_restore_a_removed_tile() {
    use ty_plus_tiles::Panel;
    let (_run, root) = workspace();
    let mut dock = Dock::default();
    dock.open(&root, 3);
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(360., 400., 2.).unwrap();
    settle(&mut ctx, &mut surface, &mut dock);
    let before = dock.rect("wsi:widget");
    let mut board = Board::read(&root, 3).unwrap().unwrap();
    let active = || root.is_dir();
    assert!(board.edit(&root, Change::SaveSnapshot, active).unwrap());
    let moved = Change::Place {
        id: "wsi:widget".into(),
        rect: ty_plus_tiles::workspace::Rect {
            x: 2,
            y: 1,
            width: 1,
            height: 2,
        },
    };
    assert!(board.edit(&root, moved, active).unwrap());
    dock.open(&root, 3);
    settle(&mut ctx, &mut surface, &mut dock);
    let after = dock.rect("wsi:widget");
    assert_eq!((before.w, before.h), (after.w, after.h));
    assert_eq!((after.x - before.x, after.y - before.y), (104., 0.));
    click(&mut ctx, &mut surface, &mut dock, before);
    assert!(dock.events.is_empty());
    click(&mut ctx, &mut surface, &mut dock, after);
    assert_eq!(dock.events, [Intent::Open(Item::Align)]);
    let mut owner = Panel::default();
    owner.set_visible(true);
    let row = dock.rows.iter().find(|entry| entry.id == "p").unwrap();
    let ticket = library::request_removal(&mut owner, row).unwrap();
    library::confirm_removal(&root, owner.answer(&ticket, true).unwrap()).unwrap();
    settle(&mut ctx, &mut surface, &mut dock);
    assert!(dock
        .frame
        .hits
        .iter()
        .all(|h| !matches!(h.item, Item::Ffx(_))));
    assert!(board.edit(&root, Change::Undo, active).is_err());
    let mut fresh = Board::read(&root, 3).unwrap().unwrap();
    assert!(fresh.edit(&root, Change::RestoreSnapshot, active).is_err());
    for panel in 1..=5 {
        assert!(load_ffx(&root, panel).unwrap().is_empty());
    }
}

#[test]
fn observed_reopen_revokes_previous_display_without_revoking_independent_menu() {
    use display::Display;
    use std::cell::Cell;
    use ty_plus_tiles::{Failed, Panel, Request};
    let mut display = Display::default();
    let before_first_frame = display.clone();
    assert!(display.reopen());
    assert!(!before_first_frame.active());
    let mut panel = Panel::default();
    panel.set_visible(true);
    let calls = Cell::new(0);
    let shown = Cell::new(true);
    let dispatch = |request: Request<u32>, owner: Option<&Display>| {
        request.dispatch(
            |id| Some(*id),
            |id| {
                if owner.is_some_and(|token| !token.observe(|| shown.get())) {
                    return Err(Failed::Hidden);
                }
                calls.set(calls.get() + 1);
                Ok(id)
            },
        )
    };
    let queued = panel.begin(4).unwrap();
    let old = display.clone();
    // No wait, frame or polling tick between the explicit events.
    display.close();
    assert!(display.reopen());
    assert_eq!(dispatch(queued, Some(&old)), Err(Failed::Hidden));
    assert_eq!(calls.get(), 0);
    assert_eq!(dispatch(Request::menu(4), None), Ok(4));
    assert_eq!(dispatch(panel.begin(4).unwrap(), Some(&display)), Ok(4));
    assert_eq!(calls.get(), 2);
    let previous = display.clone();
    assert!(display.reopen());
    assert!(!previous.active());
    let during_read = display.clone();
    assert!(!during_read.observe(|| display.reopen()));
    let mut replacement = Display::default();
    assert!(replacement.reopen());
    assert!(!display.reopen());
    assert!(!display.active());
    // v0.2.0 exposes only the final boolean for an unobserved hide and
    // re-show of the same view. Record the counterexample without dispatch.
    let hidden_between_samples = [true, false, true];
    let unseen = replacement.clone();
    assert!(unseen.observe(|| hidden_between_samples[2]));
    replacement.close();
    assert!(!unseen.active());
}
