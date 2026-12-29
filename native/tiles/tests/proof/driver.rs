#[path = "package_migration.rs"]
mod package_migration;

use crate::{fixture, ui::PanelApp, workspace::workspace};
use cpui::{accesskit::Role, Context, Offscreen, Theme};
use serde_json::json;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use ty_plus_tiles::{
    settings::Settings,
    workspace::{Board, Channel, Choice, Location, Subscription},
};

#[path = "tasks/operations.rs"]
mod operations;
#[path = "tasks/personal.rs"]
mod personal;

struct Dock {
    ctx: Context,
    app: PanelApp,
    host: fixture::AeContext,
    surface: Offscreen,
    output: Option<PathBuf>,
    width: f32,
    height: f32,
    step: usize,
    task: &'static str,
}

impl Dock {
    fn frame(&mut self) {
        self.ctx.frame(&mut self.surface, &mut self.app);
    }

    fn settle(&mut self) {
        let start = Instant::now();
        for _ in 0..3 {
            self.frame();
            while self.app.pending() {
                assert!(start.elapsed() < Duration::from_secs(10), "{}", self.task);
                std::thread::sleep(Duration::from_millis(2));
                self.frame();
            }
        }
    }

    fn labels(&self) -> Vec<String> {
        self.ctx
            .accessibility()
            .nodes
            .iter()
            .filter_map(|(_, n)| {
                n.label()
                    .or(n.placeholder())
                    .or(n.value())
                    .map(str::to_owned)
            })
            .collect()
    }

    fn expect(&self, text: &str) {
        let labels = self.labels();
        assert!(
            labels.iter().any(|s| s.contains(text)),
            "{text}: {labels:?}"
        );
    }

    fn visible(&self, label: &str) {
        let tree = self.ctx.accessibility();
        let bounds = tree
            .nodes
            .iter()
            .map(|(_, node)| node)
            .find(|node| {
                node.label()
                    .or(node.value())
                    .is_some_and(|text| text.contains(label))
            })
            .and_then(|node| node.bounds())
            .unwrap_or_else(|| panic!("Missing {label}: {:?}", self.labels()));
        assert!(
            bounds.y0 >= 24.
                && bounds.y1 <= f64::from(self.height)
                && bounds.x0 >= 0.
                && bounds.x1 <= f64::from(self.width)
                && bounds.x1 > bounds.x0
                && bounds.y1 > bounds.y0,
            "{label}: {bounds:?}"
        );
    }

    fn log(&mut self, action: &str, label: &str, elapsed: Duration) {
        self.step += 1;
        if let Some(dir) = &self.output {
            let mut file = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(dir.join("inputs.jsonl"))
                .unwrap();
            writeln!(
                file,
                "{}",
                json!({"task": self.task, "step":self.step, "action":action, "target":label,
                       "elapsed_us": elapsed.as_micros(), "host_results":self.host.applied(), "changes":self.host.changes()})
            )
            .unwrap();
        }
    }

    fn shot(&self, name: &str) {
        if let Some(dir) = &self.output {
            let image = self.surface.snapshot();
            let mut bytes = format!("P6\n{} {}\n255\n", image.width, image.height).into_bytes();
            for pixel in &image.pixels {
                bytes.extend_from_slice(&pixel.to_be_bytes()[1..]);
            }
            fs::write(dir.join(format!("{name}.ppm")), bytes).unwrap();
        }
    }

    fn point(&mut self, text: &str) -> (f32, f32) {
        for _ in 0..20 {
            let tree = self.ctx.accessibility();
            let node = if let Some(index) = text.strip_prefix("spin:") {
                tree.nodes
                    .iter()
                    .map(|(_, n)| n)
                    .filter(|n| n.role() == Role::SpinButton)
                    .nth(index.parse().unwrap())
            } else {
                tree.nodes.iter().map(|(_, n)| n).find(|n| {
                    !matches!(n.role(), Role::Label | Role::Heading)
                        && [n.label(), n.placeholder()].into_iter().flatten().any(|s| {
                            text.strip_prefix('*')
                                .map_or(s == text, |part| s.contains(part))
                        })
                })
            };
            let mut delta = 100.;
            if let Some(n) = node {
                let r = n.bounds().unwrap();
                let x = ((r.x0 + r.x1) / 2.) as f32;
                let y = ((r.y0 + r.y1) / 2.) as f32;
                // AccessKit reports full bounds even under the fixed tool strip.
                let top = if matches!(
                    text,
                    "Board"
                        | "ボード"
                        | "Adjust"
                        | "Library"
                        | "Setup"
                        | "設定"
                        | "Local"
                        | "Online"
                        | "Fade"
                        | "Easing"
                        | "Quick"
                        | "Align"
                ) {
                    0.
                } else if tree
                    .nodes
                    .iter()
                    .any(|(_, n)| matches!(n.label(), Some("Local" | "Quick")))
                {
                    54.
                } else {
                    self.app.viewport_top.max(28.)
                };
                if y > top && y < self.height && x > 0. && x < self.width {
                    assert!(!n.is_disabled(), "disabled: {text} {:?}", self.labels());
                    return (x, y);
                }
                if y <= top {
                    delta = -100.;
                }
            }
            let start = Instant::now();
            self.ctx.input.pointer = Some((self.width - 12., self.height - 25.));
            self.ctx.input.scroll = delta;
            if self.app.pending() {
                self.frame();
                self.frame();
            } else {
                self.settle();
            }
            self.log("scroll", text, start.elapsed());
        }
        self.shot("failure");
        panic!("{}: cannot reach {text}: {:?}", self.task, self.labels());
    }

    fn click(&mut self, text: &str) {
        let point = self.point(text);
        let start = Instant::now();
        self.ctx.input.pointer = Some(point);
        self.ctx.input.down = true;
        self.ctx.input.pressed = true;
        self.frame();
        self.ctx.input.down = false;
        self.ctx.input.released = true;
        self.frame();
        self.log("click", text, start.elapsed());
    }

    fn press(&mut self, text: &str) {
        self.click(text);
        let start = Instant::now();
        self.settle();
        self.log("settle", text, start.elapsed());
    }

    fn enter(&mut self, label: &str, value: &str) {
        self.press(label);
        let start = Instant::now();
        self.ctx.input.text.push_str(value);
        self.settle();
        self.log("text", label, start.elapsed());
    }

    fn increment(&mut self, field: &str) {
        self.press(field);
        let start = Instant::now();
        self.ctx.input.push_key(cpui::Key::Up);
        self.settle();
        self.log("key", "Up", start.elapsed());
    }

    fn drag(&mut self, label: &str, resize: bool, delta: (f32, f32), name: &str) {
        let (x, y) = self.point(label);
        // The reference fixture uses a 48 px cell and a 4 px gutter.
        let inset = if resize { 19. } else { 0. };
        let start = Instant::now();
        self.ctx.input.pointer = Some((x + inset, y + inset));
        self.ctx.input.down = true;
        self.ctx.input.pressed = true;
        self.frame();
        for fraction in [0.25, 0.5, 0.75, 1.] {
            self.ctx.input.pointer = Some((
                x + inset + delta.0 * fraction,
                y + inset + delta.1 * fraction,
            ));
            self.frame();
        }
        self.frame();
        self.shot(name);
        self.ctx.input.down = false;
        self.ctx.input.released = true;
        self.frame();
        self.settle();
        self.log("drag", name, start.elapsed());
    }

    fn applied(&mut self, kind: &str) {
        self.settle();
        let writes = self.host.applied();
        assert!(
            writes.last().is_some_and(|v| v.contains(kind)),
            "{writes:?} {:?}",
            self.labels()
        );
        self.log("result", kind, Duration::ZERO);
    }

    fn tasks(&mut self, root: &Path) {
        self.settle();
        self.shot("first");
        self.enter("Original or native folder", root.to_str().unwrap());
        self.press("Open native copy");
        self.expect("Fade in");
        self.shot("board");
        let fade = "*Fade in";
        let hover = self.point(fade);
        self.ctx.input.pointer = Some(hover);
        self.settle();
        self.shot("hover");
        self.press(fade);
        self.shot("selected");
        assert!(self.host.applied().is_empty());
        self.press("Apply selected preset");
        self.applied("ffx");
        assert_eq!(self.host.applied().len(), 1);
        self.task = "repeat";
        self.press("Apply selected preset");
        self.applied("ffx");
        assert_eq!(self.host.applied().len(), 2);
        self.shot("repeat");
        self.press("2");
        self.expect("Fade in");
        assert!(!self.labels().iter().any(|s| s.contains("Ease out title")));
        self.press("3");
        self.shot("empty");
        self.press("2");
        self.task = "layout";
        self.press("Edit layout");
        self.press(fade);
        self.expect("Save position and size");
        self.shot("edit");
        self.drag(fade, false, (0., 52.), "move");
        self.drag(fade, true, (52., 0.), "resize");
        let original = Board::read(root, 2).unwrap().unwrap();
        assert!(original
            .cells()
            .any(|(id, r)| id == "tile-fade2" && r.y == 0 && r.width == 1));
        self.press("Save position and size");
        self.shot("saved");
        let board = Board::read(root, 2).unwrap().unwrap();
        assert!(board
            .cells()
            .any(|(id, r)| id == "tile-fade2" && r.y == 1 && r.width == 2));
        self.press("Done");
        self.press("1");
        self.expect("Ease out title");
        assert_eq!(self.host.applied().len(), 2);

        self.task = "fade";
        self.press("Adjust");
        self.shot("fade");
        let saved = Settings::read(root);
        self.press("Use saved");
        self.press("Bottom layer first");
        self.press("Apply fade");
        self.applied("fade");
        self.press("Save fade");
        let current = Settings::read(root);
        assert_ne!(saved.get("motion").unwrap(), current.get("motion").unwrap());
        self.press("Quick");
        self.shot("quick");
        self.press("Saved fade");
        self.press("Apply fade");
        self.applied("fade");
        assert_eq!(self.host.applied().len(), 4);
        self.task = "target";
        let target = self.point("Apply fade");
        self.ctx.input.pointer = Some(target);
        self.ctx.input.down = true;
        self.ctx.input.pressed = true;
        self.frame();
        self.host.select(vec![]);
        self.ctx.input.down = false;
        self.ctx.input.released = true;
        self.settle();
        self.log("cancelled-press", "Apply fade", Duration::ZERO);
        self.shot("no-target");
        assert!(!self
            .ctx
            .accessibility()
            .nodes
            .iter()
            .any(|(_, n)| n.label() == Some("Apply fade") && !n.is_disabled()));
        assert_eq!(self.host.applied().len(), 4);
        self.host.select(vec![1]);
        self.settle();
        self.task = "easing";
        self.press("Easing");
        self.press("Use saved");
        self.press("Ease both ends");
        self.shot("curve");
        self.press("Preview target");
        self.press("Apply to two keys");
        self.applied("easing");
        self.press("Save curve");
        let reread = Settings::read(root);
        assert_ne!(
            current.get("easing").unwrap(),
            reread.get("easing").unwrap()
        );
        self.press("Quick");
        self.press("Saved easing");
        self.press("Apply to two keys");
        self.applied("easing");
        assert_eq!(self.host.applied().len(), 6);

        self.task = "recovery";
        self.press("Library");
        self.shot("library");
        self.press("Online");
        let before = ty_plus_tiles::library::entries(root).unwrap();
        fixture::network("offline");
        self.press("Search catalog");
        self.expect("Offline");
        self.shot("offline");
        fixture::network("wait");
        self.click("Search catalog");
        self.frame();
        self.expect("Searching all catalog items");
        self.shot("pending");
        self.press("Cancel request");
        self.expect("Cancel");
        self.shot("cancel");
        assert_eq!(before, ty_plus_tiles::library::entries(root).unwrap());
        fixture::network("online");
        self.task = "acquire";
        self.press("Search catalog");
        self.shot("results");
        self.press("*Studio fade");
        self.expect("Studio fade");
        self.shot("offer");
        self.press("Download and register");
        assert!(!self.labels().iter().any(|s| s.contains("Applied easing")));
        self.shot("registered");
        assert!(ty_plus_tiles::library::entries(root)
            .unwrap()
            .iter()
            .any(|e| e.title == "Studio fade"));
        let registered = ty_plus_tiles::library::entries(root).unwrap();
        let original = registered
            .iter()
            .find(|e| e.title == "Studio fade")
            .unwrap();
        assert!(original.panels.is_empty());
        self.expect("Registered in Library");
        self.press("Open in Library");
        self.expect("Verified download");
        self.expect(&original.id);
        self.shot("detail");
        assert_eq!(self.host.applied().len(), 6);
        self.press("Place on panel 1");
        let entries = ty_plus_tiles::library::entries(root).unwrap();
        let entry = entries.iter().find(|e| e.title == "Studio fade").unwrap();
        assert_eq!(entry.id, original.id);
        assert_eq!(entry.panels, [1]);
        self.expect("Placed. Nothing has run.");
        self.shot("destination");
        let board = Board::read(root, 1).unwrap().unwrap();
        assert!(board
            .cells()
            .any(|(k, _)| board.registration(k) == Some(entry.id.as_str())));
        assert_eq!(self.host.applied().len(), 6);
        self.press("Show on panel 1");
        self.expect("Studio fade selected");
        self.shot("ready");
        assert_eq!(self.host.applied().len(), 6);
        self.press("Apply selected preset");
        self.applied("ffx");
        assert_eq!(self.host.applied().len(), 7);
        let path = root
            .join(entry.path.as_deref().unwrap())
            .canonicalize()
            .unwrap();
        let writes = self.host.presets();
        assert_eq!(writes.len(), 3);
        assert_eq!(writes[2].0, path);
        assert_eq!(writes[2].1.layers, [1]);
        self.expect("Applied preset.");
        self.visible("Studio composition");
        self.visible("Applied preset.");
        self.shot("placed");
        self.task = "reuse";
        self.host.select(vec![8]);
        self.settle();
        self.press("Apply selected preset");
        self.applied("ffx");
        let writes = self.host.presets();
        assert_eq!(writes.len(), 4);
        assert_eq!(writes[3].0, path);
        assert_eq!(writes[3].1.layers, [8]);
        self.visible("Studio composition");
        self.visible("Applied preset.");
        self.shot("reused");

        // Find the same registration independently. Editing metadata is not an application.
        self.task = "organize";
        self.press("Library");
        self.press("Back to library");
        self.enter("Find a preset or group", "Studio");
        self.shot("library");
        self.press("*Studio fade");
        self.expect(&original.id);
        self.press("Edit registration");
        self.shot("metadata");
        self.press("Back to library");
        assert_eq!(ty_plus_tiles::library::entries(root).unwrap(), entries);
        assert_eq!(self.host.applied().len(), 8);
        self.task = "settings";
        self.press("Setup");
        self.shot("settings");
        self.press("beta");
        self.press("Save update channel");
        self.expect("Saved the");
        assert_eq!(
            Subscription::read(root).unwrap().current,
            Some(Channel::Beta)
        );
        self.package_migration(root);
        self.task = "guardrails";
        self.press("Board");
        self.press("2");
        self.press("Edit layout");
        self.press(fade);
        self.drag(fade, false, (0., -52.), "occupied");
        self.expect("occupied");
        assert!(!self
            .ctx
            .accessibility()
            .nodes
            .iter()
            .any(|(_, n)| { n.label() == Some("Save position and size") && !n.is_disabled() }));
        self.press("Cancel changes");
        let reread = Board::read(root, 2).unwrap().unwrap();
        assert!(reread
            .cells()
            .any(|(id, r)| id == "tile-fade2" && r.y == 1 && r.width == 2));
        self.press("Add widget");
        let writes = self.host.applied().len();
        self.press("Board tools");
        self.enter("Search widgets", "InFo");
        self.expect("No matching widgets.");
        self.press("Clear");
        self.expect("Quick actions");
        self.enter("Search widgets", "none-found");
        let start = Instant::now();
        self.ctx.input.push_key(cpui::Key::Escape);
        self.settle();
        self.log("key", "Escape", start.elapsed());
        self.expect("Add widget");
        self.press("Add widget");
        self.expect("Layer info");
        self.press("Back to layout");
        self.press("Add widget");
        self.enter("Search widgets", "InFo");
        self.press("Layers");
        self.press("Show details");
        self.visible("Layer info");
        self.visible("Project and layer info");
        assert!(!self.labels().iter().any(|s| s.contains("Drag to move.")));
        self.shot("widget-search");
        self.press("Compact list");
        self.visible("Layer info");
        self.shot("widget-compact");
        self.press("Layer info");
        assert_eq!(self.host.applied().len(), writes);
        let saved = Board::read(root, 2).unwrap().unwrap();
        assert_eq!(
            saved
                .widgets()
                .iter()
                .filter(|(_, kind)| *kind == "info")
                .count(),
            1
        );
        self.press("Done");
        self.press("1");
        self.press("2");
        self.expect("Project and layer info");
        self.shot("widget");
        self.press("*Project and layer info");
        self.expect("Project and layers");
        self.shot("layers");
        self.press("Library");
        self.press("Back to library");
        self.press("Clear");
        self.enter("Find a preset or group", "Studio");
        self.press("*Studio fade");
        self.expect(&original.id);
        self.press("Edit registration");
        self.shot("modify");
        let before_removal = ty_plus_tiles::library::entries(root).unwrap();
        self.press("Remove…");
        self.shot("confirm");
        self.press("Cancel");
        assert_eq!(
            before_removal,
            ty_plus_tiles::library::entries(root).unwrap()
        );
        assert_eq!(self.host.applied().len(), 10);
    }

    fn start_empty(&mut self, home: PathBuf) {
        self.task = "new-workspace";
        std::env::set_var("TY_PLUS_PROOF_HOME", &home);
        self.host = fixture::AeContext::default();
        self.app = PanelApp::offscreen(self.host.clone());
        self.settle();
        self.press("Start empty");
        let root = Location::Preferences(home.clone())
            .open(Choice::Resume, || home.is_dir())
            .unwrap();
        assert!(ty_plus_tiles::library::entries(&root).unwrap().is_empty());
        self.shot("created");
        self.press("Browse online");
        self.press("Search catalog");
        self.press("*Studio fade");
        self.press("Download and register");
        self.press("Open in Library");
        self.press("Place on panel 1");
        assert!(self.host.applied().is_empty());
        self.press("Show on panel 1");
        self.expect("Studio fade selected");
        self.press("Apply selected preset");
        self.applied("ffx");
        assert_eq!(self.host.applied().len(), 1);
        self.shot("first-apply");
        self.task = "retarget";
        self.host.select(vec![2]);
        self.settle();
        self.press("Apply selected preset");
        self.applied("ffx");
        assert_eq!(
            self.host
                .presets()
                .into_iter()
                .map(|(_, t)| t.layers)
                .collect::<Vec<_>>(),
            [vec![1], vec![2]]
        );
        self.shot("retarget");
        self.visible("Studio composition");
        self.visible("Applied preset.");
        self.task = "layout-return";
        self.press("Edit layout");
        self.press("Library");
        self.press("Show on panel 1");
        self.expect("Editing layout");
        assert!(!self.labels().iter().any(|s| s == "Apply selected preset"));
        self.expect("Exit layout editing");
        self.shot("locked");
        self.press("Done");
        self.expect("Apply selected preset");
        assert_eq!(self.host.applied().len(), 2);
    }

    fn import_copy(&mut self, parent: &Path, light: bool) {
        self.task = "import";
        let (_original, source) = workspace(light);
        let home = parent.join("import-location");
        let destination = parent.join("destination");
        fs::create_dir(&destination).unwrap();
        let file = source.join("workspaces/workspace-1.json");
        let original = fs::read(&file).unwrap();
        std::env::set_var("TY_PLUS_PROOF_HOME", &home);
        self.host = fixture::AeContext::default();
        self.app = PanelApp::offscreen(self.host.clone());
        self.settle();
        self.enter("Original or native folder", source.to_str().unwrap());
        self.enter("Empty destination folder", destination.to_str().unwrap());
        self.press("Copy from original");
        self.expect("Fade in");
        let copy = Location::Preferences(home)
            .open(Choice::Resume, || source.is_dir())
            .unwrap();
        assert_eq!(copy, destination.join("ty-plus").canonicalize().unwrap());
        self.click("*Fade in");
        self.click("*Fade in");
        self.applied("ffx");
        assert_eq!(
            self.host
                .presets()
                .into_iter()
                .map(|(_, t)| t.layers)
                .collect::<Vec<_>>(),
            [vec![1]]
        );
        assert_eq!(fs::read(file).unwrap(), original);
        self.shot("imported");
        self.task = "appearance";
        self.press("Setup");
        let mut reload = "Reload workspace";
        for (japanese, label) in [(true, "作業環境を再読込"), (false, "Reload workspace")] {
            let snapshot = ty_plus_tiles::preferences::Snapshot::read(&copy).unwrap();
            let mut next = snapshot.current().unwrap();
            next.japanese = japanese;
            snapshot.edit(next).apply(&copy, || copy.is_dir()).unwrap();
            self.press(reload);
            self.expect(label);
            if japanese {
                self.shot("japanese");
                let writes = self.host.applied();
                self.press("ボード");
                self.press("配置を編集");
                self.press("ウィジェットを追加");
                self.enter("ウィジェットを検索", "プロジェクト");
                self.press("詳細を表示");
                self.visible("レイヤー情報");
                self.visible("プロジェクトとレイヤーの情報");
                self.shot("widget-japanese");
                self.press("配置編集に戻る");
                self.press("完了");
                self.press("設定");
                assert_eq!(self.host.applied(), writes);
            }
            reload = label;
        }
        self.press("Board");
        self.expect("Fade in");
        let release = self.app.hold_workspace();
        self.frame();
        self.frame();
        self.expect("Fade in");
        self.shot("busy");
        release();
        self.settle();
        assert_eq!(
            self.host
                .presets()
                .into_iter()
                .map(|(_, t)| t.layers)
                .collect::<Vec<_>>(),
            [vec![1]]
        );
    }
}

// The test process shares the host preference path across storage workers.
static HOME: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[path = "tasks/overwrite.rs"]
mod overwrite;

#[test]
fn production_tasks() {
    let _home = HOME.lock().unwrap_or_else(|e| e.into_inner());
    let capture = std::env::var_os("TY_PLUS_PROOF_TAG").map(|tag| {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/panel-proof");
        assert!(tag
            .to_str()
            .unwrap()
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-'));
        fs::create_dir_all(&dir).unwrap();
        let run = dir.join(tag);
        fs::create_dir(&run).expect("use a fresh run tag");
        run
    });
    let mut sizes = vec![(360, 480, 1, false)];
    if capture.is_some() {
        sizes.extend([
            (240, 480, 1, false),
            (600, 480, 1, false),
            (240, 480, 2, false),
            (360, 480, 2, false),
            (600, 480, 2, false),
            (360, 320, 1, true),
        ]);
    }
    for (w, h, s, light) in sizes {
        let (_run, root) = workspace(light);
        let home = _run.path().join("preferences");
        std::env::set_var("TY_PLUS_PROOF_HOME", &home);
        let host = fixture::AeContext::default();
        let mut dock = Dock {
            ctx: Context::new(if light { Theme::light() } else { Theme::dark() }),
            app: PanelApp::offscreen(host.clone()),
            host,
            surface: Offscreen::new(w as f32, h as f32, s as f32).unwrap(),
            output: capture.as_ref().map(|dir| {
                let path = dir.join(format!("{w}-{h}-{s}x"));
                fs::create_dir(&path).unwrap();
                path
            }),
            width: w as f32,
            height: h as f32,
            step: 0,
            task: "first",
        };
        dock.ctx.set_system_dark(!light);
        dock.tasks(&root);
        dock.operations(&root);
        assert_eq!(
            Location::Preferences(home)
                .open(Choice::Resume, || root.join(".ty-plus-test-copy").is_file())
                .unwrap(),
            root
        );
        dock.start_empty(_run.path().join("fresh"));
        dock.import_copy(_run.path(), light);
        dock.personal_preset(_run.path(), light);
    }
}
