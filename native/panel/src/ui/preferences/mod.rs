//! The editor works on an in-memory preview. Applying it produces a storage
//! request; drawing and editing never touch disk or call the host.
use super::navigation::labels::tr;
use cpui::{Appearance, Color, Locale, Rect, Theme, Ui};
use ty_plus_tiles::preferences::{Edit, Mode, Palette, Preferences, Snapshot};

pub enum Action {
    Save(Box<Edit>),
    Reload,
}

#[derive(Default)]
pub struct Editor {
    snapshot: Option<Snapshot>,
    draft: Preferences,
    tokens: String,
    feedback: String,
    message: &'static str,
    confirm: bool,
    verify: bool,
    #[cfg(test)]
    pub(crate) areas: [Rect; 15],
}

fn colors(mut theme: Theme, palette: Palette) -> Theme {
    let default = Palette::default();
    let custom = palette.mode == Mode::Custom;
    let blend = |base: Color, rgb, opacity: u8| {
        if opacity == 100 {
            Color::hex(rgb)
        } else {
            base.mix(Color::hex(rgb), f32::from(opacity) / 100.)
        }
    };
    if custom || palette.panel != default.panel || palette.panel_opacity != default.panel_opacity {
        theme.background = blend(theme.background, palette.panel, palette.panel_opacity);
    }
    if custom
        || palette.widget != default.widget
        || palette.widget_opacity != default.widget_opacity
    {
        theme.surface = blend(theme.background, palette.widget, palette.widget_opacity);
        theme.secondary = theme.surface;
    }
    if custom || palette.text != default.text {
        theme.foreground = Color::hex(palette.text);
        theme.secondary_foreground = theme.foreground;
    }
    theme.with_accent(Color::hex(palette.accent))
}

fn swatch(ui: &mut Ui<'_>, title: &str, rgb: &mut u32, opacity: Option<&mut u8>) -> bool {
    let mut color = Color::hex(*rgb);
    let mut changed = ui.row().w_fill().gap(4).children(|ui| {
        ui.text(tr(ui, title)).w_fill();
        ui.color_picker(&mut color).changed()
    });
    if changed {
        let byte = |n: f32| (n.clamp(0., 1.) * 255.).round() as u32;
        *rgb = (byte(color.r) << 16) | (byte(color.g) << 8) | byte(color.b);
    }
    if let Some(percent) = opacity {
        changed |= ui.row().w_fill().gap(4).children(|ui| {
            let moved = ui.slider(percent, 0..=100).changed();
            ui.text(format!("{percent}%"));
            moved
        });
    }
    changed
}

fn reload(ui: &mut Ui<'_>, disabled: bool, area: &mut Rect) -> Option<Action> {
    let button = ui
        .button(tr(ui, "Reload"))
        .w_fill()
        .disabled(disabled)
        .response();
    *area = button.rect();
    button.clicked().then_some(Action::Reload)
}

impl Editor {
    pub fn bind(&mut self, snapshot: Snapshot) {
        *self = Self {
            draft: snapshot.current().unwrap_or_default(),
            snapshot: Some(snapshot),
            ..Self::default()
        };
    }

    /// Changing a tab or saving an unrelated layout must not throw a preview away.
    pub fn refresh(&mut self, snapshot: Snapshot) {
        if !self.dirty() {
            self.draft = snapshot.current().unwrap_or_default();
            self.snapshot = Some(snapshot);
            self.confirm = false;
            self.verify = false;
        }
    }

    pub fn require_reload(&mut self) {
        self.verify = true;
        self.confirm = false;
    }

    pub fn gestures(&self) -> Option<Preferences> {
        if self.verify || self.snapshot.as_ref()?.current().is_none() {
            return None;
        }
        Some(self.draft)
    }

    pub fn dirty(&self) -> bool {
        self.snapshot
            .as_ref()
            .and_then(Snapshot::current)
            .is_some_and(|saved| saved != self.draft)
    }

    pub fn apply(&self, ui: &mut Ui<'_>) {
        let palette = self.draft.palette;
        ui.set_locale(if self.draft.japanese {
            Locale::ja()
        } else {
            Locale::en()
        });
        ui.set_themes(
            colors(Theme::light(), palette),
            colors(Theme::dark(), palette),
        );
        ui.set_appearance(match palette.mode {
            Mode::System => Appearance::System,
            Mode::Light => Appearance::Light,
            Mode::Dark | Mode::Custom => Appearance::Dark,
        });
    }

    pub fn ui(&mut self, ui: &mut Ui<'_>, busy: bool) -> Option<Action> {
        let result = self.draw(ui, busy, |_| true);
        #[cfg(test)]
        {
            self.areas = result.1;
        }
        result.0
    }

    pub fn message(&self) -> &'static str {
        self.message
    }

    /// A local preview only. A test may inject a rejection without contacting a service.
    pub fn draw(
        &mut self,
        ui: &mut Ui<'_>,
        busy: bool,
        preview: impl FnOnce(&str) -> bool,
    ) -> (Option<Action>, [Rect; 15]) {
        ui.column()
            .w_fill()
            .gap(4)
            .disabled(busy)
            .children(|ui| self.controls(ui, busy, preview))
    }

    fn controls(
        &mut self,
        ui: &mut Ui<'_>,
        busy: bool,
        preview: impl FnOnce(&str) -> bool,
    ) -> (Option<Action>, [Rect; 15]) {
        let mut areas = [Rect::default(); 15];
        let Some(snapshot) = &self.snapshot else {
            if self.verify {
                return (reload(ui, busy, &mut areas[12]), areas);
            }
            return (None, areas);
        };
        let mut action = None;
        ui.heading(tr(ui, "Language and appearance")).w_fill();
        if self.verify {
            if self.dirty() {
                ui.text(tr(ui, "Reload to check the file and discard this preview."))
                    .w_fill();
            }
        } else if let Some(saved) = snapshot.current() {
            let before = self.draft;
            ui.row().w_fill().gap(4).children(|ui| {
                for (ja, title) in [(false, "English"), (true, "Japanese")] {
                    let button = ui.button(tr(ui, title)).w_fill().disabled(busy);
                    let button = if self.draft.japanese == ja {
                        button.primary()
                    } else {
                        button
                    };
                    let response = button.response();
                    areas[usize::from(ja)] = response.rect();
                    if response.clicked() {
                        self.draft.japanese = ja;
                    }
                }
            });
            let options = [
                (Mode::System, tr(ui, "Follow system")),
                (Mode::Dark, tr(ui, "Dark")),
                (Mode::Light, tr(ui, "Light")),
                (Mode::Custom, tr(ui, "Custom")),
            ];
            ui.select(&mut self.draft.palette.mode, &options)
                .w_fill()
                .response();
            let p = &mut self.draft.palette;
            let mut custom = swatch(ui, "Accent", &mut p.accent, None);
            custom |= swatch(ui, "Text", &mut p.text, None);
            custom |= swatch(ui, "Widget", &mut p.widget, Some(&mut p.widget_opacity));
            custom |= swatch(ui, "Panel", &mut p.panel, Some(&mut p.panel_opacity));
            if custom {
                p.mode = Mode::Custom;
            }
            ui.text(tr(
                ui,
                "Drag in the Align or Anchor pad to preview changes. Confirm to apply.",
            ))
            .w_fill();
            ui.checkbox(
                &mut self.draft.anchor_point,
                tr(ui, "Anchor point gestures"),
            )
            .response();
            let align = ui
                .checkbox(&mut self.draft.alignment, tr(ui, "Alignment gestures"))
                .response();
            areas[2] = align.rect();
            let dirty = saved != self.draft;
            if dirty {
                ui.text(tr(ui, "Preview only. Save to keep changes."))
                    .w_fill();
            }
            ui.row().gap(4).w_fill().children(|ui| {
                let save = ui
                    .button(tr(ui, "Save"))
                    .primary()
                    .w_fill()
                    .disabled(busy || !dirty)
                    .response();
                areas[3] = save.rect();
                if save.clicked() {
                    action = Some(Action::Save(Box::new(snapshot.edit(self.draft))));
                }
                let discard = ui
                    .button(tr(ui, "Discard"))
                    .w_fill()
                    .disabled(busy || !dirty)
                    .response();
                areas[11] = discard.rect();
                if discard.clicked() {
                    self.draft = saved;
                }
            });
            let reset = ui
                .button(tr(ui, "Reset colors"))
                .w_fill()
                .disabled(busy)
                .response();
            areas[8] = reset.rect();
            if reset.clicked() {
                self.draft.palette = Palette::default();
            }
            match snapshot.legacy_colors() {
                Ok(Some(colors)) => {
                    if ui
                        .button(tr(ui, "Preview legacy theme colors"))
                        .w_fill()
                        .disabled(busy)
                        .clicked()
                    {
                        self.draft.palette = colors;
                    }
                }
                Err(message) => {
                    ui.text(tr(ui, message)).w_fill();
                }
                Ok(None) => (),
            }
            ui.text(tr(ui, "Colors or panel settings (JSON)")).w_fill();
            areas[6] = ui
                .text_input(&mut self.tokens)
                .multiline(3)
                .w_fill()
                .response()
                .rect();
            for settings in [false, true] {
                ui.row().gap(4).w_fill().children(|ui| {
                    let (save, load) = if settings {
                        ("Export settings", "Load settings")
                    } else {
                        ("Export colors", "Import colors")
                    };
                    let export = ui
                        .button(tr(ui, save))
                        .w_fill()
                        .small()
                        .disabled(busy)
                        .response();
                    if settings {
                        areas[13] = export.rect();
                    }
                    if export.clicked() {
                        self.tokens = if settings {
                            self.draft.export()
                        } else {
                            self.draft.palette.export()
                        };
                        self.message = "JSON ready in the field above.";
                    }
                    let import = ui
                        .button(tr(ui, load))
                        .w_fill()
                        .small()
                        .disabled(busy)
                        .response();
                    areas[if settings { 14 } else { 7 }] = import.rect();
                    if import.clicked() {
                        self.message = "";
                        if settings {
                            match Preferences::import(&self.tokens) {
                                Ok(draft) => self.draft = draft,
                                Err(_) => {
                                    self.message = "Check the panel settings. Preview unchanged."
                                }
                            }
                        } else {
                            match self.draft.palette.import(&self.tokens) {
                                Ok(colors) => self.draft.palette = colors,
                                Err(_) => {
                                    self.message = "Check the color tokens. Preview unchanged."
                                }
                            }
                        }
                    }
                });
            }
            if self.draft != before {
                self.message = "";
                self.confirm = false;
                ui.waker().wake();
            }
            ui.heading(tr(ui, "Feedback")).w_fill();
            let input = ui
                .text_input(&mut self.feedback)
                .multiline(3)
                .w_fill()
                .response();
            areas[4] = input.rect();
            if input.changed() {
                self.message = "";
            }
            let check = ui.button(tr(ui, "Check draft offline")).w_fill().response();
            areas[5] = check.rect();
            if check.clicked() {
                let draft = self.feedback.trim();
                self.message = if !(1..=2000).contains(&draft.chars().count()) {
                    "Enter 1 to 2000 characters."
                } else if preview(draft) {
                    "Draft checked. Nothing was sent."
                } else {
                    "Cannot preview the draft. Nothing was sent."
                };
            }
        } else if snapshot.damaged() {
            ui.text(tr(ui, "Check settings/app.json before restoring."))
                .w_fill();
        } else {
            ui.text(tr(
                ui,
                "Unsupported settings. Check the file format or app version, then reload.",
            ))
            .w_fill();
        }
        if !self.message().is_empty() {
            ui.text(tr(ui, self.message())).w_fill();
        }
        if let Some(edit) = snapshot.restore().filter(|_| !self.verify && !self.dirty()) {
            let title = match (self.confirm, snapshot.current()) {
                (true, _) => "Confirm restore",
                (false, None) if snapshot.previous().is_none() => {
                    "Use defaults and keep damaged file"
                }
                (false, None) => "Restore and keep damaged file",
                (false, Some(_)) => "Restore previous settings",
            };
            let restore = ui.button(tr(ui, title)).w_fill().disabled(busy).response();
            areas[9] = restore.rect();
            if restore.clicked() {
                if self.confirm {
                    action = Some(Action::Save(Box::new(edit)));
                }
                self.confirm = !self.confirm;
            }
            if self.confirm {
                let cancel = ui.button(tr(ui, "Cancel")).w_fill().response();
                areas[10] = cancel.rect();
                if cancel.clicked() {
                    self.confirm = false;
                }
            }
        }
        let disabled = busy || (self.dirty() && !self.verify);
        if let Some(request) = reload(ui, disabled, &mut areas[12]) {
            action = Some(request);
        }
        (action, areas)
    }
}
