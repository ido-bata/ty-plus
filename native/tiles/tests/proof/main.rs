//! Offscreen proof renders of the real panel UI modules at dock widths.
//!
//! `TY_PLUS_CAPTURE_LAYOUT=1` dumps PPM frames to
//! `.tmp/runs/panel-proof/<tag>-<screen>-<width>-<scale>x.ppm` and appends the
//! scripted operation record to `.tmp/runs/panel-proof/operations-<tag>.jsonl`.
//! `TY_PLUS_PROOF_TAG` names the run (default `current`).
//!
//! The fixture drives `Shelf`, `Tab`, `grid`, `position` and `quick` exactly
//! as `PanelApp::ui` does for the surfaces that do not need an AE host.
//! Host-bound editors (Fade, Easing, Align, Library, Online) are out of
//! scope for this harness; see the #1129 comparison record.
// Included panel modules are compiled without the panel crate's features and
// some of their fields only matter to `PanelApp`, not to this fixture.
#![allow(dead_code, unexpected_cfgs)]
mod ui;

use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
use serde_json::json;
use std::{
    fs,
    path::{Path, PathBuf},
};
use ty_plus_tiles::{
    library::{self, Edit},
    settings::Settings,
    Failed,
};
use ui::{grid::Item, navigation::Tool, shelf::Request};

/// This executable is not a loaded plugin. It cannot select an installation.
mod catalog {
    pub(crate) fn image() -> Option<std::path::PathBuf> {
        None
    }
}

/// `Shelf::start` only asks the lease whether the display is still active.
pub mod dock {
    #[derive(Clone)]
    pub struct Lease;
    impl Lease {
        pub fn active(&self) -> bool {
            true
        }
    }
}

fn workspace() -> (tempfile::TempDir, PathBuf) {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/proof");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch.canonicalize().unwrap()).unwrap();
    let root = ty_plus_workspace::migration::create(run.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    fs::create_dir_all(root.join("assets/workspace")).unwrap();
    for name in ["fade-in", "ease-out", "subtitle"] {
        fs::write(
            root.join(format!("assets/workspace/{name}.ffx")),
            b"fixture",
        )
        .unwrap();
    }
    fs::write(root.join("assets/workspace/review.js"), "// fixture").unwrap();
    let presets = json!({"version":1,"presets":[
        {"id":"fade-in","type":"preset","filePath":"assets/workspace/fade-in.ffx","title":"Fade in · 12 f"},
        {"id":"ease-out","type":"preset","filePath":"assets/workspace/ease-out.ffx","title":"Ease out title"},
        {"id":"subtitle","type":"preset","filePath":"assets/workspace/subtitle.ffx","title":"字幕フェード · Subtitle fade"},
        {"id":"review","type":"script","title":"Review selection","filePath":"assets/workspace/review.js"}
    ]});
    fs::write(root.join("presets/presets.json"), presets.to_string()).unwrap();
    let widgets = json!({"version":1,"widgets":[
        {"id":"align","type":"align"},
        {"id":"anchor","type":"anchor-point"},
        {"id":"info","type":"info"},
        {"id":"easing","type":"easing"},
        {"id":"quick","type":"quick-actions"},
        {"id":"search","type":"search"},
        {"id":"lock","type":"layout-lock"}
    ]});
    fs::write(root.join("widgets/widgets.json"), widgets.to_string()).unwrap();
    for panel in 1..=5 {
        let (items, placements) = match panel {
            1 => (
                r#"[
                    {"id":"tile-fade","x":0,"y":0,"width":2,"height":1},
                    {"id":"tile-ease","x":2,"y":0,"width":1,"height":1},
                    {"id":"tile-sub","x":0,"y":1,"width":1,"height":1},
                    {"id":"wsi:align","x":1,"y":1,"width":1,"height":1},
                    {"id":"wsi:search","x":2,"y":1,"width":1,"height":1},
                    {"id":"wsi:quick","x":0,"y":2,"width":1,"height":1},
                    {"id":"wsi:lock","x":1,"y":2,"width":1,"height":1},
                    {"id":"tile-review","x":2,"y":2,"width":1,"height":1}
                ]"#,
                r#"[
                    {"placementId":"tile-fade","presetRefId":"fade-in"},
                    {"placementId":"tile-ease","presetRefId":"ease-out"},
                    {"placementId":"tile-sub","presetRefId":"subtitle"},
                    {"placementId":"tile-review","presetRefId":"review"}
                ]"#,
            ),
            2 => (
                r#"[
                    {"id":"tile-fade2","x":0,"y":0,"width":1,"height":1},
                    {"id":"wsi:search","x":1,"y":0,"width":1,"height":1}
                ]"#,
                r#"[{"placementId":"tile-fade2","presetRefId":"fade-in"}]"#,
            ),
            _ => ("[]", "[]"),
        };
        let layout = json!({
            "version":2,
            "items":serde_json::from_str::<serde_json::Value>(items).unwrap(),
            "presetLayoutRoster":serde_json::from_str::<serde_json::Value>(placements).unwrap()
        });
        fs::write(
            root.join(format!("workspaces/workspace-{panel}.json")),
            layout.to_string(),
        )
        .unwrap();
    }
    // Saved fade/easing settings power the Quick tool and the shelf shortcuts.
    use ty_plus_operations::Definition;
    let motion = ty_plus_operations::motion::Motion {
        interval: 3,
        duration: 6,
        order: ty_plus_operations::motion::Order::BottomFirst,
    };
    let curve = ty_plus_operations::easing::Curve {
        outgoing: ty_plus_operations::easing::Handle {
            kind: ty_plus_operations::easing::Kind::Bezier,
            slope: 0.75,
            influence: 40.,
        },
        incoming: ty_plus_operations::easing::Handle {
            kind: ty_plus_operations::easing::Kind::Bezier,
            slope: 0.25,
            influence: 30.,
        },
    };
    Settings::read(&root)
        .replace("motion", &motion.save().unwrap(), || root.is_dir())
        .unwrap()
        .replace("easing", &curve.save().unwrap(), || root.is_dir())
        .unwrap();
    // Named saved operations for the Quick tool and the shelf's recipe row.
    for (title, kind) in [("Caption fade", "motion"), ("Title ease", "easing")] {
        let id = library::capture_settings(&root, title, kind).unwrap();
        let entry = library::entries(&root)
            .unwrap()
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap();
        if kind == "motion" {
            library::edit(&root, &entry, Edit::Place(1)).unwrap();
        }
    }
    (run, root)
}

const WIDTHS: [f32; 3] = [240., 360., 600.];
const SCALES: [f32; 2] = [1., 2.];
const HEIGHT: f32 = 480.;

#[derive(Clone, Copy, PartialEq)]
enum Screen {
    Chooser,
    Presets,
    Quick,
    Edit,
    Busy,
}

impl Screen {
    fn name(self) -> &'static str {
        match self {
            Screen::Chooser => "chooser",
            Screen::Presets => "presets",
            Screen::Quick => "quick",
            Screen::Edit => "presets-edit",
            Screen::Busy => "presets-busy",
        }
    }
}

struct Proof {
    tool: Tool,
    screen: Screen,
    shelf: ui::shelf::Shelf,
    settings: Option<Settings>,
    lease: dock::Lease,
    started: bool,
    waker: Option<cpui::Waker>,
    hits: Vec<(String, Item, Rect)>,
    nav_regions: [Rect; 8],
    apply_rect: Option<Rect>,
    operations: Vec<serde_json::Value>,
}

impl Proof {
    fn new(screen: Screen, root: Option<PathBuf>) -> Self {
        let mut shelf = ui::shelf::Shelf::default();
        if let Some(root) = root {
            shelf.root = Some(root);
        }
        if screen == Screen::Busy {
            shelf.status = "Checking preset…".into();
        }
        Self {
            tool: match screen {
                Screen::Quick => Tool::Layers,
                Screen::Chooser => Tool::Workspace,
                _ => Tool::Presets,
            },
            screen,
            shelf,
            settings: None,
            lease: dock::Lease,
            started: false,
            waker: None,
            hits: Vec::new(),
            nav_regions: [Rect::default(); 8],
            apply_rect: None,
            operations: Vec::new(),
        }
    }

    fn record(&mut self, task: &str, action: &str, detail: serde_json::Value) {
        self.operations.push(json!({
            "screen": self.screen.name(),
            "task": task,
            "action": action,
            "detail": detail,
        }));
    }

    fn tile_rect(&self, id: &str) -> Option<Rect> {
        self.hits
            .iter()
            .find(|(hit, _, _)| hit == id)
            .map(|(_, _, rect)| *rect)
    }
}

impl App for Proof {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        self.waker = Some(ui.waker());
        if let Some(settings) = self.shelf.poll() {
            self.settings = Some(settings);
        }
        if !self.started && self.shelf.root.is_some() {
            self.started = true;
            self.shelf
                .start(ui.waker(), self.lease.clone(), Request::Switch(1));
        }
        let busy = self.shelf.busy();
        self.hits.clear();
        self.shelf.appearance.apply(ui);
        let tools = self.tool.navigation(ui);
        self.nav_regions = tools;
        let mut request = None;
        ui.key(self.tool, |ui| {
            ui::shelf::workspace_body(ui, self.tool, busy, |ui, status_only| {
                // `Controls::show` with no host observation.
                ui.text(ui::navigation::labels::tr(ui, "Open a composition."));
                if busy {
                    ui.text(ui::navigation::labels::tr(ui, &self.shelf.status))
                        .w_fill();
                    if status_only {
                        return;
                    }
                }
                match self.tool {
                    Tool::Layers => {
                        let settings = self
                            .settings
                            .as_ref()
                            .ok_or_else(|| Failed::Unchanged("Choose a workspace first.".into()));
                        let _ = ui::quick::saved(ui, settings, true, busy, |_, _| {});
                        ui::quick::search(
                            ui,
                            self.shelf.named.as_deref(),
                            &mut self.shelf.operation_query,
                        );
                        let named = self.shelf.named.as_deref();
                        let query = self.shelf.operation_query.clone();
                        let _ = ui::quick::named(ui, named, &query, busy, |_, _| {});
                        ui.text("Project and layers (host-bound, not rendered offscreen)")
                            .w_fill();
                        return;
                    }
                    Tool::Workspace => {}
                    Tool::Presets => {
                        ui.heading(ui::navigation::labels::tr(ui, "Presets"))
                            .w_fill();
                    }
                    _ => {
                        ui.text(format!(
                            "{:?} (host-bound, not rendered offscreen)",
                            self.tool
                        ))
                        .w_fill();
                        return;
                    }
                }
                if !busy {
                    ui.text(ui::navigation::labels::tr(ui, &self.shelf.status))
                        .w_fill();
                }
                if self.tool == Tool::Workspace || self.shelf.root.is_none() {
                    request = self.shelf.chooser(ui, busy);
                    return;
                }
                request = self.shelf.tabs(ui, busy);
                if request.is_some() {
                    return;
                }
                let grid = self.shelf.grid(ui, busy);
                self.hits = grid
                    .hits
                    .iter()
                    .map(|hit| (hit.placement.clone(), hit.item, hit.response.rect()))
                    .collect();
                match grid.intent {
                    Some(ui::grid::Intent::Apply(index)) => {
                        let title = self
                            .shelf
                            .tiles
                            .get(index)
                            .map(|tile| tile.title.clone())
                            .unwrap_or_default();
                        self.record("apply-preset", "double-click", json!({"tile": title}));
                    }
                    Some(ui::grid::Intent::Open(item)) => {
                        self.record("open-widget", "click", json!({"item": format!("{item:?}")}));
                    }
                    _ => {}
                }
                if let Some(tile) = self.shelf.chosen() {
                    let title = tile.title.clone();
                    ui.text(&title).w_fill();
                    let response = ui::navigation::apply_selected(ui, busy);
                    self.apply_rect = Some(response.rect());
                    if response.clicked() {
                        self.record("apply-preset", "apply-selected", json!({"tile": title}));
                    }
                } else {
                    self.apply_rect = None;
                }
                let recipes = self
                    .shelf
                    .items
                    .as_ref()
                    .map(|items| items.recipes.as_slice());
                let query = self.shelf.query().to_owned();
                let _ = ui::quick::named(ui, recipes, &query, busy, |_, _| {});
                if let Some(edit) = self.shelf.layout(ui, busy) {
                    request = Some(edit);
                }
            })
        });
        if let Some(request) = request {
            self.shelf.start(ui.waker(), self.lease.clone(), request);
        }
    }
}

fn settle(ctx: &mut Context, surface: &mut Offscreen, app: &mut Proof, frames: usize) {
    for _ in 0..frames {
        ctx.frame(surface, app);
    }
}

#[test]
fn a_pending_workspace_keeps_drafts_editable_without_dispatching() {
    struct Editor {
        tool: Tool,
        field: Rect,
        draft: String,
        apply: Rect,
        requests: u32,
        pending: bool,
    }

    impl App for Editor {
        fn ui(&mut self, ui: &mut Ui<'_>) {
            ui::shelf::workspace_body(ui, self.tool, self.pending, |ui, status_only| {
                if status_only {
                    ui.text("Checking workspace…");
                    return;
                }
                self.field = ui.text_input(&mut self.draft).w_fill().response().rect();
                let apply = ui::navigation::apply_selected(ui, self.pending);
                self.apply = apply.rect();
                if apply.clicked() {
                    self.requests += 1;
                }
            });
        }
    }

    for tool in [
        Tool::Presets,
        Tool::Layers,
        Tool::Workspace,
        Tool::Motion,
        Tool::Easing,
        Tool::Alignment,
        Tool::Library,
        Tool::Online,
    ] {
        let mut ctx = Context::new(Theme::dark());
        let mut surface = Offscreen::new(240., 240., 1.).unwrap();
        let mut editor = Editor {
            tool,
            field: Rect::default(),
            draft: "12".into(),
            apply: Rect::default(),
            requests: 0,
            pending: false,
        };
        for _ in 0..3 {
            ctx.frame(&mut surface, &mut editor);
        }
        let field = editor.field;
        let apply = editor.apply;
        assert!(field.w > 0. && apply.w > 0.);
        editor.pending = true;
        for _ in 0..3 {
            ctx.frame(&mut surface, &mut editor);
        }
        click(&mut ctx, &mut surface, &mut editor, field);
        ctx.input.text.push('3');
        ctx.frame(&mut surface, &mut editor);
        assert_eq!(
            editor.draft.contains('3'),
            matches!(tool, Tool::Motion | Tool::Easing | Tool::Alignment),
            "{tool:?}"
        );
        click(&mut ctx, &mut surface, &mut editor, apply);
        assert_eq!(editor.requests, 0);
    }
}

fn click(ctx: &mut Context, surface: &mut Offscreen, app: &mut impl App, area: Rect) {
    ctx.input.pointer = Some((area.x + area.w / 2., area.y + area.h / 2.));
    ctx.input.down = true;
    ctx.input.pressed = true;
    ctx.frame(surface, app);
    ctx.input.down = false;
    ctx.input.released = true;
    ctx.frame(surface, app);
}

fn double_click(ctx: &mut Context, surface: &mut Offscreen, app: &mut Proof, area: Rect) {
    click(ctx, surface, app, area);
    click(ctx, surface, app, area);
}

fn tag() -> String {
    std::env::var("TY_PLUS_PROOF_TAG").unwrap_or_else(|_| "current".into())
}

fn directory() -> PathBuf {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/panel-proof");
    fs::create_dir_all(&directory).unwrap();
    directory
}

fn shot(
    ctx: &mut Context,
    surface: &mut Offscreen,
    app: &mut Proof,
    screen: Screen,
    width: f32,
    scale: f32,
) {
    settle(ctx, surface, app, 3);
    app.operations.push(json!({
        "screen": screen.name(),
        "task": "layout-metrics",
        "action": format!("{width}@{scale}x"),
        "detail": {
            "nav": app.nav_regions.iter().map(|r| [r.x, r.y, r.w, r.h]).collect::<Vec<_>>(),
            "tiles": app.hits.iter().map(|(id, _, r)| json!({"id": id, "rect": [r.x, r.y, r.w, r.h]})).collect::<Vec<_>>(),
            "apply": app.apply_rect.map(|r| [r.x, r.y, r.w, r.h]),
        },
    }));
    let image = surface.snapshot();
    let mut ppm = format!("P6\n{} {}\n255\n", image.width, image.height).into_bytes();
    for color in &image.pixels {
        ppm.extend_from_slice(&color.to_be_bytes()[1..]);
    }
    fs::write(
        directory().join(format!("{}-{}-{width}-{scale}x.ppm", tag(), screen.name())),
        ppm,
    )
    .unwrap();
}

fn append_operations(app: &Proof) {
    let mut lines = String::new();
    for op in &app.operations {
        lines.push_str(&serde_json::to_string(op).unwrap());
        lines.push('\n');
    }
    if !lines.is_empty() {
        use std::io::Write;
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(directory().join(format!("operations-{}.jsonl", tag())))
            .unwrap();
        file.write_all(lines.as_bytes()).unwrap();
    }
}

fn run_screen(screen: Screen, root: Option<&Path>) {
    let mut app = Proof::new(screen, root.map(Path::to_owned));
    let mut pending = None;
    for width in WIDTHS {
        for scale in SCALES {
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, HEIGHT, scale).unwrap();
            app.settle_frames(&mut ctx, &mut surface, screen);
            if screen == Screen::Busy && pending.is_none() {
                app.shelf.status = "Checking workspace…".into();
                pending = Some(app.shelf.hold_pending());
            }
            shot(&mut ctx, &mut surface, &mut app, screen, width, scale);
            if screen == Screen::Busy {
                assert!(app.shelf.busy());
            }
        }
    }
    if let Some(disconnect) = pending {
        disconnect();
        assert!(app.shelf.poll().is_none());
        assert!(!app.shelf.busy());
    }
    append_operations(&app);
}

impl Proof {
    fn wait_for_panel(&mut self, ctx: &mut Context, surface: &mut Offscreen, number: u8) {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        ctx.frame(surface, self);
        while self.shelf.busy() {
            assert!(
                std::time::Instant::now() < deadline,
                "{}",
                self.shelf.status
            );
            std::thread::yield_now();
            ctx.frame(surface, self);
        }
        assert_eq!(self.shelf.number, number, "{}", self.shelf.status);
        assert!(self.settings.is_some(), "{}", self.shelf.status);
        settle(ctx, surface, self, 3);
    }

    fn settle_frames(&mut self, ctx: &mut Context, surface: &mut Offscreen, screen: Screen) {
        if !self.started && self.shelf.root.is_some() {
            self.wait_for_panel(ctx, surface, 1);
        }
        settle(ctx, surface, self, 10);
        if screen == Screen::Edit {
            // Unlock layout editing, then pick a tile through the real
            // grid intent so `position::edit` has a selection to show.
            self.shelf.tabs[0].unlocked = true;
            settle(ctx, surface, self, 3);
            if let Some(rect) = self.tile_rect("tile-fade") {
                click(ctx, surface, self, rect);
                self.record("edit-layout", "select-tile", json!({"tile": "tile-fade"}));
                settle(ctx, surface, self, 3);
            }
        }
    }
}

#[test]
#[cfg(feature = "installed")]
fn an_unidentified_plugin_cannot_open_a_workspace_in_the_dock() {
    let mut app = Proof::new(Screen::Chooser, None);
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(240., HEIGHT, 1.).unwrap();
    ctx.frame(&mut surface, &mut app);
    app.shelf.start(
        app.waker.clone().unwrap(),
        app.lease.clone(),
        Request::Choose(ty_plus_tiles::workspace::Choice::Resume),
    );
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while app.shelf.busy() {
        assert!(std::time::Instant::now() < deadline);
        settle(&mut ctx, &mut surface, &mut app, 1);
    }
    assert_eq!(app.shelf.status, "Cannot locate the installed plugin.");
    assert!(app.shelf.root.is_none());
    assert!(app.settings.is_none());
    assert!(app.shelf.tiles.is_empty());
}

#[test]
fn proof_renders() {
    if std::env::var_os("TY_PLUS_CAPTURE_LAYOUT").is_none() {
        return;
    }
    let (_run, root) = workspace();
    run_screen(Screen::Chooser, None);
    run_screen(Screen::Presets, Some(&root));
    run_screen(Screen::Quick, Some(&root));
    run_screen(Screen::Edit, Some(&root));
    run_screen(Screen::Busy, Some(&root));
}

#[test]
fn reloading_the_same_panel_rereads_the_language_without_applying_a_preset() {
    fn reload(ctx: &Context, label: &str) -> Rect {
        let tree = ctx.accessibility();
        let (_, button) = tree
            .nodes
            .iter()
            .find(|(_, n)| n.role() == cpui::accesskit::Role::Button && n.label() == Some(label))
            .unwrap_or_else(|| panic!("missing button {label}"));
        let b = button.bounds().unwrap();
        assert!(b.x0 >= 0. && b.x1 <= 240. && b.y0 >= 0. && b.y1 <= f64::from(HEIGHT));
        Rect {
            x: b.x0 as f32,
            y: b.y0 as f32,
            w: (b.x1 - b.x0) as f32,
            h: (b.y1 - b.y0) as f32,
        }
    }

    let (_run, root) = workspace();
    let mut app = Proof::new(Screen::Presets, Some(root.clone()));
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(240., HEIGHT, 1.).unwrap();
    app.wait_for_panel(&mut ctx, &mut surface, 1);
    let english = reload(&ctx, "Reload workspace");
    for (japanese, label) in [(true, "作業環境を再読込"), (false, "Reload workspace")] {
        let snapshot = ty_plus_workspace::preferences::Snapshot::read(&root).unwrap();
        let mut next = snapshot.current().unwrap();
        next.japanese = japanese;
        snapshot
            .edit(next)
            .apply(&root, || {
                app.shelf.root.as_ref() == Some(&root) && app.lease.active()
            })
            .unwrap();
        click(&mut ctx, &mut surface, &mut app, english);
        app.wait_for_panel(&mut ctx, &mut surface, 1);
        let button = reload(&ctx, label);
        assert_eq!(button, english);
        assert_eq!(button.h, Theme::dark().control_height_sm);
        assert!(app.tile_rect("tile-fade").is_some());
        assert!(app.operations.is_empty());
    }
}

#[test]
fn proof_operations() {
    let (_run, root) = workspace();
    let mut app = Proof::new(Screen::Presets, Some(root.clone()));
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(360., HEIGHT, 2.).unwrap();
    app.wait_for_panel(&mut ctx, &mut surface, 1);

    // Task: pick a placed preset, then apply it to the AE selection.
    let fade = app.tile_rect("tile-fade").expect("fade tile rendered");
    click(&mut ctx, &mut surface, &mut app, fade);
    settle(&mut ctx, &mut surface, &mut app, 3);
    app.record("select-preset", "click", json!({"tile": "tile-fade"}));
    assert!(app.shelf.chosen().is_some());
    let apply = app.apply_rect.expect("selected preset has an apply button");
    click(&mut ctx, &mut surface, &mut app, apply);
    settle(&mut ctx, &mut surface, &mut app, 3);

    // Task: apply another preset with a double-click.
    let ease = app.tile_rect("tile-ease").expect("easing preset rendered");
    double_click(&mut ctx, &mut surface, &mut app, ease);
    settle(&mut ctx, &mut surface, &mut app, 3);
    let applied: Vec<_> = app
        .operations
        .iter()
        .filter(|op| op["task"] == "apply-preset")
        .map(|op| (op["action"].as_str(), op["detail"]["tile"].as_str()))
        .collect();
    assert_eq!(
        applied,
        [
            (Some("apply-selected"), Some("Fade in · 12 f")),
            (Some("double-click"), Some("Ease out title"))
        ]
    );

    // A pending reader must leave the grid visible without accepting old input.
    let previous = app.hits.len();
    let intents = app.operations.len();
    let disconnect = app.shelf.hold_pending();
    settle(&mut ctx, &mut surface, &mut app, 3);
    assert_eq!(app.hits.len(), previous);
    assert!(app.tile_rect("tile-fade").is_some());
    double_click(&mut ctx, &mut surface, &mut app, fade);
    click(&mut ctx, &mut surface, &mut app, apply);
    assert!(app.shelf.busy());
    assert_eq!(app.operations.len(), intents);
    disconnect();
    settle(&mut ctx, &mut surface, &mut app, 3);
    assert!(!app.shelf.busy());

    // Task: switch to panel 2 through the numbered tabs' request.
    let waker = app.waker.clone().expect("waker");
    app.shelf
        .start(waker, app.lease.clone(), Request::Switch(2));
    app.wait_for_panel(&mut ctx, &mut surface, 2);
    assert!(app.tile_rect("tile-fade2").is_some());
    assert!(app.tile_rect("tile-fade").is_none());
    app.record("switch-panel", "request", json!({"panel": 2}));

    // Task: open the Align widget from the grid.
    app.shelf.start(
        app.waker.clone().unwrap(),
        app.lease.clone(),
        Request::Switch(1),
    );
    app.wait_for_panel(&mut ctx, &mut surface, 1);
    let widget = app
        .tile_rect("wsi:align")
        .expect("alignment widget restored");
    click(&mut ctx, &mut surface, &mut app, widget);
    settle(&mut ctx, &mut surface, &mut app, 3);
    assert!(app
        .operations
        .iter()
        .any(|op| op["task"] == "open-widget" && op["detail"]["item"] == "Align"));
    if std::env::var_os("TY_PLUS_CAPTURE_LAYOUT").is_some() {
        append_operations(&app);
    }
}
