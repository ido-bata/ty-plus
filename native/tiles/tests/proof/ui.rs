//! Panel UI modules compiled into this test crate so the offscreen proof
//! renders the same controls the dock uses. `super::` inside each module
//! resolves to this `ui` module, mirroring `panel/src/ui/`.
#[path = "../../../panel/src/ui/background.rs"]
pub mod background;
#[path = "../../../panel/src/ui/grid.rs"]
pub mod grid;
#[path = "../../../panel/src/ui/navigation.rs"]
pub mod navigation;
#[path = "../../../panel/src/ui/position.rs"]
pub mod position;
#[path = "../../../panel/src/ui/preferences/mod.rs"]
pub mod preferences;
#[path = "../../../panel/src/ui/quick.rs"]
pub mod quick;
#[path = "../../../panel/src/ui/shelf.rs"]
pub mod shelf;

use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
use navigation::Tool;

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
            shelf::workspace_body(ui, self.tool, self.pending, |ui, status_only| {
                if status_only {
                    ui.text("Checking workspace…");
                    return;
                }
                self.field = ui.text_input(&mut self.draft).w_fill().response().rect();
                let apply = navigation::apply_selected(ui, self.pending);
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
