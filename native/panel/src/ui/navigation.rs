//! Real CPUI controls shared with the windowless layout test.
#[path = "preferences/labels.rs"]
pub mod labels;
use cpui::{Rect, Response, Ui};
use labels::tr;

#[derive(Clone, Copy, PartialEq, Hash, Debug)]
pub enum Tool {
    Motion,
    Easing,
    Layers,
    Presets,
    Alignment,
    Workspace,
    Library,
    Online,
}

const TOOLS: [(Tool, &str); 8] = [
    (Tool::Motion, "Fade"),
    (Tool::Easing, "Easing"),
    (Tool::Layers, "Quick"),
    (Tool::Presets, "Presets"),
    (Tool::Alignment, "Align"),
    (Tool::Workspace, "Workspace"),
    (Tool::Library, "Library"),
    (Tool::Online, "Online"),
];

impl Tool {
    pub fn navigation(&mut self, ui: &mut Ui<'_>) -> [Rect; TOOLS.len()] {
        let mut regions = [Rect::default(); TOOLS.len()];
        let columns = if ui.available_width() >= 392.0 { 4 } else { 2 };
        ui.column().w_fill().p(8).gap(4).children(|ui| {
            for (r, row) in TOOLS.chunks(columns).enumerate() {
                ui.row().gap(4).w_fill().children(|ui| {
                    for (c, &(tool, title)) in row.iter().enumerate() {
                        let response = ui.key(tool, |ui| {
                            let button = ui.button(tr(ui, title)).w_fill();
                            let button = if tool == *self {
                                button.primary()
                            } else {
                                button
                            };
                            button.response()
                        });
                        regions[r * columns + c] = response.rect();
                        if response.clicked() {
                            *self = tool;
                        }
                    }
                });
            }
        });
        regions
    }
}

/// Picking a destination does not place a tile or run a preset.
pub fn panels(ui: &mut Ui<'_>, current: u8, busy: bool) -> (Option<u8>, [Rect; 5]) {
    let mut next = None;
    let mut regions = [Rect::default(); 5];
    ui.row().gap(3).w_fill().children(|ui| {
        for panel in 1..=5 {
            let button = ui.button(panel.to_string()).disabled(busy).w_fill();
            let button = if panel == current {
                button.primary()
            } else {
                button
            };
            let response = button.response();
            regions[usize::from(panel - 1)] = response.rect();
            if response.clicked() && !busy {
                next = Some(panel);
            }
        }
    });
    (next, regions)
}

pub fn search_input(ui: &mut Ui<'_>, query: &mut String, focus: bool) -> [Rect; 2] {
    ui.row().gap(4).w_fill().children(|ui| {
        let placeholder = tr(ui, "Search presets");
        let input = ui
            .text_input(query)
            .placeholder(placeholder)
            .w_fill()
            .response();
        if focus {
            ui.focus(&input);
            ui.scroll_into_view(&input);
        }
        let clear = ui
            .button(tr(ui, "Clear"))
            .w(64)
            .disabled(query.is_empty())
            .response();
        if clear.clicked() {
            query.clear();
        }
        [input.rect(), clear.rect()]
    })
}

pub fn apply_selected(ui: &mut Ui<'_>, busy: bool) -> Response {
    ui.button(tr(ui, "Apply selected preset"))
        .w_fill()
        .disabled(busy)
        .response()
}

pub fn preset(ui: &mut Ui<'_>, title: &str, selected: bool, disabled: bool) -> Response {
    // Keep the hit target bounded. Show the complete name below on selection.
    let limit = (ui.available_width().max(0.0) as usize).saturating_sub(36);
    let mut used = 0;
    let short = title
        .char_indices()
        .find(|(_, ch)| {
            used += if ch.is_ascii() { 9 } else { 16 };
            used > limit
        })
        .map(|(offset, _)| format!("{}…", &title[..offset]));
    let button = ui
        .button(short.as_deref().unwrap_or(title))
        .w_fill()
        .disabled(disabled);
    let button = if selected { button.primary() } else { button };
    button.response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use cpui::{App, Context, Offscreen, Theme};
    struct Fixture {
        destination: u8,
        regions: Vec<Rect>,
        title: String,
        query: String,
        applied: usize,
    }
    impl App for Fixture {
        fn ui(&mut self, ui: &mut Ui<'_>) {
            let mut tool = Tool::Presets;
            self.regions = tool.navigation(ui).to_vec();
            ui.scroll().fill().px(8).py(4).gap(6).children(|ui| {
                ui.text("Titles · 3 selected layers").w_fill();
                let (selection, tabs) = panels(ui, self.destination, false);
                self.regions.extend(tabs);
                if let Some(panel) = selection {
                    self.destination = panel;
                }
                self.regions
                    .extend(search_input(ui, &mut self.query, false));
                ui.heading("Animation presets").w_fill();
                for (index, name) in [self.title.as_str(), "字幕 · Subtitle fade"]
                    .into_iter()
                    .enumerate()
                {
                    let response = ui.key(index, |ui| preset(ui, name, index == 0, false));
                    self.regions.push(response.rect());
                    if response.double_clicked() {
                        self.applied += 1;
                    }
                }
                ui.text(&self.title).w_fill();
                let button = apply_selected(ui, false);
                self.regions.push(button.rect());
                if button.clicked() {
                    self.applied += 1;
                }
            });
            assert_eq!(tool, Tool::Presets);
        }
    }

    fn click(context: &mut Context, target: &mut Offscreen, app: &mut Fixture, index: usize) {
        let area = app.regions[index];
        context.input.pointer = Some((area.x + area.w / 2., area.y + area.h / 2.));
        context.input.down = true;
        context.input.pressed = true;
        context.frame(target, app);
        context.input.down = false;
        context.input.released = true;
        context.frame(target, app);
    }

    #[test]
    fn committing_a_search_or_clearing_it_never_activates_the_selected_preset() {
        let mut app = Fixture {
            destination: 1,
            regions: Vec::new(),
            title: "字幕".to_owned(),
            query: String::new(),
            applied: 0,
        };
        let mut target = Offscreen::new(240., 480., 2.).unwrap();
        let mut ctx = Context::new(Theme::dark());
        for _ in 0..3 {
            ctx.frame(&mut target, &mut app);
        }
        let search = TOOLS.len() + 5;
        click(&mut ctx, &mut target, &mut app, search);
        ctx.input.preedit = "じまく".into();
        ctx.frame(&mut target, &mut app);
        assert!(app.query.is_empty());
        ctx.input.preedit.clear();
        ctx.input.text.push_str("字幕");
        ctx.input.push_key(cpui::Key::Enter);
        ctx.frame(&mut target, &mut app);
        ctx.frame(&mut target, &mut app);
        assert_eq!(app.query, "字幕");
        click(&mut ctx, &mut target, &mut app, search + 1);
        assert!(app.query.is_empty());
        for index in [3, 4, 1, 2, 0] {
            click(&mut ctx, &mut target, &mut app, TOOLS.len() + index);
            assert_eq!(usize::from(app.destination), index + 1);
        }
        click(&mut ctx, &mut target, &mut app, search + 2);
        assert_eq!(app.applied, 0);
        click(&mut ctx, &mut target, &mut app, search + 4);
        ctx.frame(&mut target, &mut app);
        assert_eq!(app.applied, 1);
    }

    #[test]
    fn controls_fit_and_do_not_overlap_at_dock_widths() {
        let mut app = Fixture {
            destination: 1,
            regions: Vec::new(),
            title: "字幕のフェードと表示位置を調整するプリセット".repeat(2),
            // Measure the clickable Clear button. A disabled CPUI response
            // has no hit rectangle; the input test starts with an empty query.
            query: "字幕".to_owned(),
            applied: 0,
        };
        for width in [240, 360, 600] {
            for scale in [1, 2] {
                let height = 480;
                let mut target = Offscreen::new(width as f32, height as f32, scale as f32).unwrap();
                let mut context = Context::new(Theme::dark());
                for _ in 0..3 {
                    context.frame(&mut target, &mut app);
                }
                let shot = target.snapshot();
                assert_eq!(app.applied, 0);
                assert_eq!((shot.width, shot.height), (width * scale, height * scale));
                assert!(shot.pixels.windows(2).any(|pair| pair[0] != pair[1]));
                for (index, r) in app.regions.iter().enumerate() {
                    let is_tab = (TOOLS.len()..TOOLS.len() + 5).contains(&index);
                    assert!(
                        r.x >= 0.
                            && r.y >= 0.
                            && r.w >= if is_tab { 36. } else { 64. }
                            && r.h > 0.
                            && r.right() <= width as f32 + 0.5
                            && r.bottom() <= height as f32 + 0.5,
                        "{width} @ {scale}x: {index} {r:?}"
                    );
                    for other in &app.regions[..index] {
                        assert!(
                            r.right() <= other.x
                                || r.x >= other.right()
                                || r.bottom() <= other.y
                                || r.y >= other.bottom(),
                            "{r:?} overlaps {other:?}"
                        );
                    }
                }
                if std::env::var_os("TY_PLUS_CAPTURE_LAYOUT").is_some() {
                    let directory = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                        .join("../../.tmp/runs/panel-proof");
                    std::fs::create_dir_all(&directory).unwrap();
                    let mut ppm = format!("P6\n{} {}\n255\n", shot.width, shot.height).into_bytes();
                    for color in &shot.pixels {
                        ppm.extend_from_slice(&color.to_be_bytes()[1..]);
                    }
                    std::fs::write(directory.join(format!("presets-{width}-{scale}x.ppm")), ppm)
                        .unwrap();
                }
            }
        }
    }
}
