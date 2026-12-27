//! Production CPUI controls to a typed, in-memory transform host.
#[path = "../../panel/src/ui/alignment/arrange.rs"]
mod arrange;
#[path = "../../panel/src/ui/grid.rs"]
pub mod grid;

use arrange::{Mode, Parameters};
use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
use ty_plus_operations::{
    selection::Selection,
    spatial::{self, Bounds, Channel, Layer, Scene, Transforms, Vector},
};
use ty_plus_tiles::{Failed, Panel};

struct Host {
    scene: Scene,
    calls: Vec<(u32, Channel)>,
}

impl Transforms for Host {
    fn read(&self) -> Result<Scene, String> {
        Ok(self.scene.clone())
    }

    fn set(&mut self, id: u32, channel: Channel, value: Vector) -> Result<(), String> {
        let layer = self
            .scene
            .layers
            .iter_mut()
            .find(|layer| layer.id == id)
            .unwrap();
        self.calls.push((id, channel));
        match channel {
            Channel::Position => layer.position = value,
            Channel::Anchor => layer.anchor = value,
        }
        Ok(())
    }
}

struct View {
    host: Host,
    panel: Panel,
    mode: Mode,
    parameters: Parameters,
    tabs: [Rect; 3],
    options: Vec<Rect>,
    apply: Option<Rect>,
    summary: Vec<String>,
    groups: usize,
    revision: u64,
}

impl View {
    fn new() -> Self {
        let v = |xy| Vector { xy, z: None };
        let layer = |id, index, xy| Layer {
            id,
            index,
            source: Bounds {
                min: [0., 0.],
                max: [100., 100.],
            },
            anchor: v([50., 50.]),
            position: v(xy),
            scale: v([100., 100.]),
            rotation: 0.,
        };
        let scene = Scene {
            target: Selection::new("Scene".into(), 7, &[4, 6]).unwrap(),
            time: 1.25,
            size: [320., 240.],
            layers: vec![layer(4, 1, [120., 120.]), layer(6, 0, [260., 200.])],
        };
        let mut panel = Panel::default();
        panel.set_visible(true);
        Self {
            host: Host {
                scene,
                calls: vec![],
            },
            panel,
            mode: Mode::Time,
            parameters: Parameters::default(),
            tabs: Default::default(),
            options: vec![],
            apply: None,
            summary: vec![],
            groups: 0,
            revision: 0,
        }
    }
}

impl App for View {
    fn ui(&mut self, ui: &mut Ui<'_>) {
        ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
            let previous = (self.mode, self.parameters);
            self.tabs = arrange::tabs(ui, &mut self.mode).map(|response| response.rect());
            self.options = self
                .parameters
                .controls(ui, self.mode)
                .iter()
                .map(|r| r.rect())
                .collect();
            if previous != (self.mode, self.parameters) {
                self.revision += 1;
            }
            self.apply = None;
            let Some(operation) = self.parameters.operation(self.mode) else {
                return;
            };
            let plan = match operation.plan(&self.host.scene) {
                Ok(plan) => plan,
                Err(message) => {
                    self.summary = vec![message];
                    return;
                }
            };
            self.summary = arrange::summary(&plan);
            let apply = arrange::review(ui, &plan, self.revision, false);
            self.apply = Some(apply.rect());
            if apply.clicked() {
                let request = self.panel.begin(plan).unwrap();
                let fresh = self.host.read().unwrap();
                request
                    .try_dispatch(
                        |shown| shown.definition.plan(&fresh).map_err(Failed::Unchanged),
                        |plan| {
                            self.groups += 1;
                            spatial::write(&mut self.host, &plan)
                                .map_err(|_| Failed::Unknown("write".into()))
                        },
                    )
                    .unwrap();
            }
        });
    }
}

struct Dock {
    ctx: Context,
    surface: Offscreen,
    view: View,
}

impl Dock {
    fn draw(&mut self) {
        for _ in 0..3 {
            self.ctx.frame(&mut self.surface, &mut self.view);
        }
    }

    fn click(&mut self, area: Rect) {
        assert!(
            area.w > 0. && area.h > 0. && area.y >= 0. && area.bottom() <= 720.,
            "{area:?}"
        );
        self.ctx.input.pointer = Some((area.x + area.w / 2., area.y + area.h / 2.));
        self.ctx.input.pressed = true;
        self.ctx.input.down = true;
        self.ctx.frame(&mut self.surface, &mut self.view);
        self.ctx.input.down = false;
        self.ctx.input.released = true;
        self.draw();
    }
}

#[test]
fn position_and_anchor_tabs_review_then_apply_once_each() {
    for width in [240., 360.] {
        let mut dock = Dock {
            ctx: Context::new(Theme::dark()),
            surface: Offscreen::new(width, 720., 1.).unwrap(),
            view: View::new(),
        };
        dock.draw();
        assert!(dock.view.apply.is_none());
        dock.click(dock.view.tabs[1]);
        dock.click(dock.view.options[6]);
        assert!(dock.view.apply.is_none());
        assert!(dock.view.summary[0].contains("three layers"));
        dock.click(dock.view.options[0]);
        assert!(dock
            .view
            .summary
            .iter()
            .any(|line| line.contains("(120.000, 200.000)")));
        assert!(dock.view.host.calls.is_empty());
        dock.click(dock.view.apply.unwrap());
        assert_eq!(dock.view.groups, 1);
        assert_eq!(dock.view.host.calls, [(6, Channel::Position)]);
        assert!(dock.view.apply.is_none());
        dock.click(dock.view.tabs[2]);
        assert_eq!(dock.view.options.len(), 10);
        for (index, area) in dock.view.options.iter().enumerate().take(9) {
            assert!(area.w > 40. && area.x >= 0. && area.right() <= width + 0.5);
            for previous in &dock.view.options[..index] {
                assert!(area.x >= previous.right() || area.y >= previous.bottom());
            }
        }
        dock.click(dock.view.options[0]);
        assert_eq!(dock.view.groups, 1);
        assert!(dock
            .view
            .summary
            .iter()
            .any(|line| line.contains("Anchor") && line.contains("(0.000, 0.000)")));
        dock.click(dock.view.apply.unwrap());
        assert_eq!(dock.view.groups, 2);
        assert_eq!(dock.view.host.calls.len(), 5);
        assert_eq!(dock.view.host.scene.layers[0].position.xy, [70., 70.]);
        assert_eq!(dock.view.host.scene.layers[1].position.xy, [70., 150.]);
        assert!(dock.view.apply.is_none());
        dock.click(dock.view.options[9]);
        assert!(dock
            .view
            .summary
            .iter()
            .any(|line| line.contains("Position") && line.contains("(0.000, 0.000)")));
        assert_eq!(dock.view.groups, 2);
    }
}

#[test]
fn installed_align_and_anchor_widgets_have_independent_click_targets() {
    use grid::{Frame, Intent, Item, Tab};
    use std::{fs, path::Path};
    use ty_plus_tiles::workspace::Board;
    #[derive(Default)]
    struct Placements {
        tab: Tab,
        frame: Frame,
        intents: Vec<Intent>,
    }
    impl App for Placements {
        fn ui(&mut self, ui: &mut Ui<'_>) {
            ui.scroll().fill().px(8).py(4).children(|ui| {
                self.frame = self.tab.show(ui, 1, false, &[], std::iter::empty());
                if let Some(intent) = self.frame.intent.take() {
                    self.intents.push(intent);
                }
            });
        }
    }
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    let dir = tempfile::tempdir_in(scratch).unwrap();
    let root = ty_plus_workspace::migration::create(dir.path()).unwrap();
    fs::write(root.join(".ty-plus-test-copy"), []).unwrap();
    let widgets = serde_json::json!({"version":1, "widgets":[
        {"id":"align1", "type":"align"}, {"id":"anchor1", "type":"anchor-point"}
    ]});
    let layout = serde_json::json!({"version":2, "items":[
        {"id":"wsi:align1","x":0,"y":0,"width":1,"height":1},
        {"id":"wsi:anchor1","x":1,"y":0,"width":2,"height":1}
    ], "presetLayoutRoster":[]});
    fs::write(root.join("widgets/widgets.json"), widgets.to_string()).unwrap();
    fs::write(root.join("workspaces/workspace-1.json"), layout.to_string()).unwrap();
    let mut view = Placements::default();
    view.tab
        .install(Tab::resume(None, Board::read(&root, 1).unwrap()), &[]);
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(240., 160., 1.).unwrap();
    for _ in 0..3 {
        ctx.frame(&mut surface, &mut view);
    }
    assert_eq!(view.frame.hits.len(), 2);
    for index in 0..2 {
        let area = view.frame.hits[index].response.rect();
        ctx.input.pointer = Some((area.right() - 4., area.bottom() - 6.));
        ctx.input.pressed = true;
        ctx.input.down = true;
        ctx.frame(&mut surface, &mut view);
        ctx.input.down = false;
        ctx.input.released = true;
        ctx.frame(&mut surface, &mut view);
    }
    assert_eq!(
        view.intents,
        [Intent::Open(Item::Align), Intent::Open(Item::Anchor)]
    );
}
