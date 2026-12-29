//! Per-panel workspace background: the saved document, its decoded images and
//! the last composited surface. Loading runs on the storage worker inside
//! `Shelf::read`; compositing and display happen on the UI thread.
use cpui::Bitmap;
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, Mutex},
};
use ty_plus_tiles::workspace::background::{self, Background};

/// Decoded pixels keyed by the document's `imagePath` string.
pub(crate) type Images = BTreeMap<String, (u32, u32, Vec<u8>)>;

pub(crate) struct Data {
    doc: Background,
    images: Images,
    surface: Mutex<Option<Surface>>,
}

struct Surface {
    width: u32,
    height: u32,
    scale: f32,
    base: [u8; 3],
    bitmap: Bitmap,
}

impl Data {
    /// The committed document, for the editor's optimistic-concurrency check.
    pub(crate) fn document(&self) -> &Background {
        &self.doc
    }

    /// Decoded pixels of the committed document's image layers.
    pub(crate) fn images(&self) -> &Images {
        &self.images
    }
}

impl super::grid::Backdrop for Data {
    /// Composite `doc` at `width`×`height` device pixels over `base`, reusing
    /// the last bitmap while size, scale and base are unchanged.
    fn bitmap(&self, width: u32, height: u32, scale: f32, base: [u8; 3]) -> Option<Bitmap> {
        if let Some(cached) = &*self.surface.lock().ok()? {
            if cached.width == width
                && cached.height == height
                && cached.scale.to_bits() == scale.to_bits()
                && cached.base == base
            {
                return Some(cached.bitmap.clone());
            }
        }
        let images = &self.images;
        let lookup = |path: &str| images.get(path).cloned();
        let (w, h, rgba) = background::surface(&self.doc, width, height, scale, base, &lookup)?;
        let bitmap = Bitmap::from_rgba(w, h, rgba)?;
        if let Ok(mut slot) = self.surface.lock() {
            *slot = Some(Surface {
                width,
                height,
                scale,
                base,
                bitmap: bitmap.clone(),
            });
        }
        Some(bitmap)
    }
}

/// Read the panel's saved background and decode its managed image layers.
/// A missing or damaged document, and any image that fails the managed-file
/// checks, simply leaves that part unpainted — the file is never modified.
pub(crate) fn load(root: &Path, panel: u8) -> Option<Arc<Data>> {
    let doc = background::read(root, panel).ok().flatten()?;
    let mut images = Images::new();
    for layer in doc.enabled() {
        if images.len() >= 16 {
            break;
        }
        let Some(path) = layer.image_path.as_deref().map(str::trim) else {
            continue;
        };
        if path.is_empty() || layer.image_source == Some(background::Source::Url) {
            continue;
        }
        if images.contains_key(path) {
            continue;
        }
        if let Ok(image) = ty_plus_tiles::preview::surface(root, Path::new(path)) {
            images.insert(path.to_owned(), (image.width, image.height, image.rgba));
        }
    }
    Some(Arc::new(Data {
        doc,
        images,
        surface: Mutex::new(None),
    }))
}

pub(crate) mod edit {
    //! Draft editing for one panel's shared background document. The editor never
    //! touches disk: `Save` carries the draft to the storage worker, which publishes
    //! it through `workspace::background::save` with the loaded document as the
    //! optimistic-concurrency check.
    use super::super::navigation::labels::tr;
    use cpui::{Color, Ui};
    use std::sync::atomic::{AtomicU64, Ordering};
    use ty_plus_tiles::workspace::background::{
        Background, Fit, Kind, Layer, Pattern, Repeat, Source,
    };

    static NEXT_ID: AtomicU64 = AtomicU64::new(0);

    const DEFAULT_COLOR: &str = "#1e1e1e";
    const DEFAULT_PATTERN: &str = "#444444";

    /// What the storage worker needs to publish a draft.
    pub struct Save {
        pub panel: u8,
        pub next: Background,
        pub previous: Option<Background>,
    }

    pub enum Outcome {
        Save(Box<Save>),
        Close,
    }

    pub(crate) struct Editor {
        panel: u8,
        loaded: Option<Background>,
        saved: Background,
        pub doc: Background,
        selected: usize,
    }

    const KINDS: [(Kind, &str); 3] = [
        (Kind::Color, "Color"),
        (Kind::Pattern, "Pattern"),
        (Kind::Image, "Image"),
    ];
    const PATTERNS: [(Pattern, &str); 3] = [
        (Pattern::Dots, "Dots"),
        (Pattern::Grid, "Grid"),
        (Pattern::Lines, "Lines"),
    ];
    const FITS: [(Fit, &str); 4] = [
        (Fit::Cover, "Cover"),
        (Fit::Contain, "Contain"),
        (Fit::Stretch, "Stretch"),
        (Fit::Auto, "Auto"),
    ];
    const REPEATS: [(Repeat, &str); 4] = [
        (Repeat::NoRepeat, "No-repeat"),
        (Repeat::Repeat, "Repeat"),
        (Repeat::RepeatX, "Repeat X"),
        (Repeat::RepeatY, "Repeat Y"),
    ];

    fn fresh(kind: Kind) -> Layer {
        let mut layer = Layer {
            id: format!("layer-{}", NEXT_ID.fetch_add(1, Ordering::Relaxed)),
            kind,
            enabled: true,
            opacity: 100.,
            color: None,
            color_opacity: Some(100.),
            image_path: None,
            image_source: None,
            image_fit: None,
            image_repeat: None,
            image_scale: None,
            image_shift_x: Some(0.),
            image_shift_y: Some(0.),
            pattern: None,
            pattern_color: None,
            pattern_color_opacity: Some(100.),
            pattern_bg_color: None,
            pattern_bg_opacity: Some(100.),
            pattern_size: None,
        };
        match kind {
            Kind::Color => {
                layer.color = Some(DEFAULT_COLOR.into());
            }
            Kind::Image => {
                layer.image_source = Some(Source::File);
                layer.image_fit = Some(Fit::Cover);
                layer.image_repeat = Some(Repeat::NoRepeat);
                layer.image_scale = Some(100.);
            }
            Kind::Pattern => {
                layer.pattern = Some(Pattern::Dots);
                layer.pattern_color = Some(DEFAULT_PATTERN.into());
                layer.pattern_bg_color = Some("transparent".into());
                layer.pattern_size = Some(6.);
            }
        }
        layer
    }

    fn pattern_of(value: &str) -> Pattern {
        match value {
            "grid" => Pattern::Grid,
            "lines" => Pattern::Lines,
            _ => Pattern::Dots,
        }
    }

    /// Same migration the CEP dialog applies on open: documents without `layers`
    /// become a single layer built from the legacy fields.
    fn migrated(doc: &Background) -> Vec<Layer> {
        if !doc.layers.is_empty() {
            return doc.layers.clone();
        }
        let layer = match doc.ty {
            Some(Kind::Color) if doc.value.is_some() => {
                let mut layer = fresh(Kind::Color);
                layer.id = "legacy-color".into();
                layer.color = doc.value.clone();
                layer
            }
            Some(Kind::Image) if doc.path.is_some() => {
                let mut layer = fresh(Kind::Image);
                layer.id = "legacy-image".into();
                layer.image_path = doc.path.clone();
                layer.image_source = doc.source.or(Some(Source::File));
                layer
            }
            Some(Kind::Pattern) if doc.value.is_some() => {
                let mut layer = fresh(Kind::Pattern);
                layer.id = "legacy-pattern".into();
                layer.pattern = Some(pattern_of(doc.value.as_deref().unwrap_or("dots")));
                layer.pattern_color = doc
                    .pattern_color
                    .clone()
                    .or_else(|| Some(DEFAULT_PATTERN.into()));
                layer.pattern_bg_color = doc
                    .background_color
                    .clone()
                    .or_else(|| Some("transparent".into()));
                layer
            }
            _ => return vec![fresh(Kind::Color)],
        };
        vec![layer]
    }

    fn hex_color(value: &str) -> Option<Color> {
        let trimmed = value.trim();
        let h = trimmed.strip_prefix('#').unwrap_or(trimmed);
        let owned;
        let h = if h.len() == 3 {
            owned = h.chars().flat_map(|c| [c, c]).collect::<String>();
            &owned
        } else {
            h
        };
        let bytes = h.as_bytes();
        if bytes.len() < 6 || !bytes[..6].iter().all(u8::is_ascii_hexdigit) {
            return None;
        }
        let value = u32::from_str_radix(&h[..6], 16).ok()?;
        Some(Color::hex(value))
    }

    fn hex_string(color: Color) -> String {
        let byte = |n: f32| (n.clamp(0., 1.) * 255.).round() as u32;
        format!(
            "#{:02x}{:02x}{:02x}",
            byte(color.r),
            byte(color.g),
            byte(color.b)
        )
    }

    /// `#rgb`/`#rrggbb` color slot with an opacity slider. `slot` stays `None`
    /// until the user actually picks a color.
    fn color_slot(ui: &mut Ui<'_>, label: &str, slot: &mut Option<String>, fallback: &str) {
        ui.text(tr(ui, label)).w_fill();
        let mut color = slot
            .as_deref()
            .and_then(hex_color)
            .or_else(|| hex_color(fallback))
            .unwrap_or(Color::hex(0));
        if ui.color_picker(&mut color).changed() {
            *slot = Some(hex_string(color));
        }
    }

    fn opacity_slot(ui: &mut Ui<'_>, label: &str, slot: &mut Option<f64>) {
        ui.text(tr(ui, label)).w_fill();
        let mut value = slot.unwrap_or(100.);
        if ui.slider(&mut value, 0.0..=100.0).changed() {
            *slot = Some(value);
        }
        ui.text(format!("{value:.0}%")).text_sm().muted().w_fill();
    }

    fn number_slot(
        ui: &mut Ui<'_>,
        label: &str,
        slot: &mut Option<f64>,
        range: std::ops::RangeInclusive<f64>,
        fallback: f64,
    ) {
        ui.text(tr(ui, label)).w_fill();
        let mut value = slot.unwrap_or(fallback);
        if ui.slider(&mut value, range).changed() {
            *slot = Some(value);
        }
        ui.text(format!("{value:.0}")).text_sm().muted().w_fill();
    }

    fn url_path(path: &str) -> bool {
        let lower = path.trim().to_lowercase();
        lower.starts_with("https://") || lower.starts_with("data:image/")
    }

    fn kind_label(ui: &Ui<'_>, kind: Kind) -> &'static str {
        tr(
            ui,
            match kind {
                Kind::Color => "Color",
                Kind::Pattern => "Pattern",
                Kind::Image => "Image",
            },
        )
    }

    fn layer_summary(layer: &Layer) -> String {
        match layer.kind {
            Kind::Color => layer.color.clone().unwrap_or_default(),
            Kind::Pattern => layer
                .pattern
                .map(|p| match p {
                    Pattern::Dots => "dots",
                    Pattern::Grid => "grid",
                    Pattern::Lines => "lines",
                })
                .unwrap_or_default()
                .to_owned(),
            Kind::Image => layer
                .image_path
                .as_deref()
                .and_then(|p| p.rsplit('/').next())
                .unwrap_or_default()
                .to_owned(),
        }
    }

    impl Editor {
        pub fn open(panel: u8, loaded: Option<Background>) -> Self {
            let mut doc = loaded.clone().unwrap_or_else(Background::empty);
            if doc.layers.is_empty() && (loaded.is_none() || doc.ty.is_some()) {
                doc.layers = migrated(&doc);
            }
            let saved = doc.clone();
            Self {
                panel,
                loaded,
                saved,
                doc,
                selected: 0,
            }
        }

        pub fn panel(&self) -> u8 {
            self.panel
        }

        /// Refresh the committed baseline after a workspace reload. An untouched
        /// draft follows the file; a dirty draft is kept so the next save still
        /// carries the document the editor last loaded as its check.
        pub fn observe(&mut self, committed: Option<Background>) {
            if self.dirty() && committed.as_ref() != Some(&self.doc) {
                return;
            }
            let selected = self.selected;
            *self = Self::open(self.panel, committed);
            self.selected = selected.min(self.doc.layers.len().saturating_sub(1));
        }

        pub fn dirty(&self) -> bool {
            self.doc != self.saved
        }

        fn add(&mut self, layer: Kind) {
            let mut next = fresh(layer);
            while self.doc.layers.iter().any(|layer| layer.id == next.id) {
                next = fresh(layer);
            }
            self.doc.layers.insert(0, next);
            self.selected = 0;
        }

        fn move_layer(&mut self, forward: bool) {
            let i = self.selected;
            let j = if forward { i.wrapping_sub(1) } else { i + 1 };
            if i < self.doc.layers.len() && j < self.doc.layers.len() {
                self.doc.layers.swap(i, j);
                self.selected = j;
            }
        }

        fn remove_layer(&mut self) {
            if self.selected < self.doc.layers.len() {
                self.doc.layers.remove(self.selected);
                if self.doc.layers.is_empty() {
                    self.doc = Background::empty();
                }
                self.selected = self.selected.min(self.doc.layers.len().saturating_sub(1));
            }
        }

        fn fields(&mut self, ui: &mut Ui<'_>) {
            if self.selected >= self.doc.layers.len() {
                return;
            }
            let layer = &mut self.doc.layers[self.selected];
            ui.checkbox(&mut layer.enabled, tr(ui, "Enabled"))
                .response();
            ui.text(tr(ui, "Opacity")).w_fill();
            ui.slider(&mut layer.opacity, 0.0..=100.0)
                .w_fill()
                .response();
            ui.text(format!("{:.0}%", layer.opacity))
                .text_sm()
                .muted()
                .w_fill();
            match layer.kind {
                Kind::Color => {
                    color_slot(ui, "Color", &mut layer.color, DEFAULT_COLOR);
                    opacity_slot(ui, "Color opacity", &mut layer.color_opacity);
                }
                Kind::Pattern => {
                    let mut pattern = layer.pattern.unwrap_or(Pattern::Dots);
                    if ui
                        .select(&mut pattern, &PATTERNS)
                        .w_fill()
                        .response()
                        .changed()
                    {
                        layer.pattern = Some(pattern);
                    }
                    color_slot(
                        ui,
                        "Pattern color",
                        &mut layer.pattern_color,
                        DEFAULT_PATTERN,
                    );
                    opacity_slot(ui, "Pattern opacity", &mut layer.pattern_color_opacity);
                    let mut filled = layer
                        .pattern_bg_color
                        .as_deref()
                        .is_some_and(|c| !c.eq_ignore_ascii_case("transparent"));
                    if ui
                        .checkbox(&mut filled, tr(ui, "Pattern background"))
                        .response()
                        .changed()
                    {
                        layer.pattern_bg_color = Some(if filled {
                            DEFAULT_PATTERN.into()
                        } else {
                            "transparent".into()
                        });
                    }
                    if filled {
                        color_slot(
                            ui,
                            "Background color",
                            &mut layer.pattern_bg_color,
                            DEFAULT_PATTERN,
                        );
                        opacity_slot(ui, "Background opacity", &mut layer.pattern_bg_opacity);
                    }
                    number_slot(ui, "Pattern size", &mut layer.pattern_size, 2.0..=64.0, 6.);
                }
                Kind::Image => {
                    let mut path = layer.image_path.clone().unwrap_or_default();
                    let response = ui.key(("background-image", layer.id.clone()), |ui| {
                        ui.text_input(&mut path)
                            .placeholder("assets/workspace/image.png")
                            .w_fill()
                            .response()
                    });
                    if response.changed() {
                        layer.image_path = if path.trim().is_empty() {
                            None
                        } else {
                            Some(path.clone())
                        };
                        layer.image_source = layer.image_path.as_deref().map(|p| {
                            if url_path(p) {
                                Source::Url
                            } else {
                                Source::File
                            }
                        });
                    }
                    let mut fit = layer.image_fit.unwrap_or(Fit::Cover);
                    if ui.select(&mut fit, &FITS).w_fill().response().changed() {
                        layer.image_fit = Some(fit);
                    }
                    let mut repeat = layer.image_repeat.unwrap_or(Repeat::NoRepeat);
                    if ui
                        .select(&mut repeat, &REPEATS)
                        .w_fill()
                        .response()
                        .changed()
                    {
                        layer.image_repeat = Some(repeat);
                    }
                    number_slot(
                        ui,
                        "Image scale",
                        &mut layer.image_scale,
                        10.0..=500.0,
                        100.,
                    );
                    number_slot(
                        ui,
                        "Shift X",
                        &mut layer.image_shift_x,
                        -2000.0..=2000.0,
                        0.,
                    );
                    number_slot(
                        ui,
                        "Shift Y",
                        &mut layer.image_shift_y,
                        -2000.0..=2000.0,
                        0.,
                    );
                }
            }
        }

        /// `preview` is the draft composited by the shelf; `None` hides it.
        pub fn ui(
            &mut self,
            ui: &mut Ui<'_>,
            busy: bool,
            preview: Option<cpui::Bitmap>,
        ) -> Option<Outcome> {
            let mut outcome = None;
            ui.heading(tr(ui, "Panel background")).w_fill();
            ui.text(format!("Panel {}", self.panel))
                .text_sm()
                .muted()
                .w_fill();
            if let Some(bitmap) = preview {
                let width = ui.available_width().clamp(1., 320.);
                ui.image(&bitmap).size(width, width * 9. / 16.);
            }
            for i in 0..self.doc.layers.len() {
                let active = i == self.selected;
                ui.row().gap(4).w_fill().children(|ui| {
                    let layer = &mut self.doc.layers[i];
                    let label =
                        format!("{} · {}", kind_label(ui, layer.kind), layer_summary(layer));
                    let button = ui.button(label).small().w_fill().disabled(busy);
                    let button = if active {
                        button.primary()
                    } else {
                        button.ghost()
                    };
                    if button.response().clicked() {
                        self.selected = i;
                    }
                });
            }
            ui.row().gap(4).w_fill().children(|ui| {
                for (kind, label) in KINDS {
                    if ui
                        .button(tr(ui, label))
                        .small()
                        .w_fill()
                        .disabled(busy)
                        .response()
                        .clicked()
                    {
                        self.add(kind);
                    }
                }
            });
            if self.selected < self.doc.layers.len() {
                ui.row().gap(4).w_fill().children(|ui| {
                    let forward = ui
                        .button(tr(ui, "Forward"))
                        .small()
                        .w_fill()
                        .disabled(busy || self.selected == 0)
                        .response();
                    if forward.clicked() {
                        self.move_layer(true);
                    }
                    let back = ui
                        .button(tr(ui, "Backward"))
                        .small()
                        .w_fill()
                        .disabled(busy || self.selected + 1 >= self.doc.layers.len())
                        .response();
                    if back.clicked() {
                        self.move_layer(false);
                    }
                });
                let remove = ui
                    .button(tr(ui, "Remove layer"))
                    .small()
                    .w_fill()
                    .disabled(busy)
                    .response();
                if remove.clicked() {
                    self.remove_layer();
                }
                self.fields(ui);
            }
            if self.dirty() {
                ui.text(tr(ui, "Preview only. Save to keep changes."))
                    .text_sm()
                    .muted()
                    .w_fill();
            }
            let save = ui
                .button(tr(ui, "Save background"))
                .small()
                .primary()
                .w_fill()
                .disabled(busy || !self.dirty())
                .response();
            if save.clicked() {
                outcome = Some(Outcome::Save(Box::new(Save {
                    panel: self.panel,
                    next: self.doc.clone(),
                    previous: self.loaded.clone(),
                })));
            }
            ui.row().gap(4).w_fill().children(|ui| {
                let discard = ui
                    .button(tr(ui, "Discard"))
                    .small()
                    .w_fill()
                    .disabled(busy || !self.dirty())
                    .response();
                if discard.clicked() {
                    self.doc = self.saved.clone();
                    self.selected = 0;
                }
                let close = ui
                    .button(tr(ui, "Close"))
                    .small()
                    .ghost()
                    .w_fill()
                    .disabled(busy || self.dirty())
                    .response();
                if close.clicked() {
                    outcome = Some(Outcome::Close);
                }
            });
            outcome
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use serde_json::json;

        fn doc(value: serde_json::Value) -> Option<Background> {
            Background::parse(value)
        }

        #[test]
        fn opening_without_a_file_starts_with_one_color_layer_and_no_changes() {
            let editor = Editor::open(2, None);
            assert_eq!(editor.doc.layers.len(), 1);
            assert_eq!(editor.doc.layers[0].kind, Kind::Color);
            assert!(!editor.dirty());
        }

        #[test]
        fn opening_an_empty_saved_document_keeps_it_empty() {
            let editor = Editor::open(1, doc(json!({"layers": []})));
            assert!(editor.doc.layers.is_empty());
            assert!(!editor.dirty());
        }

        #[test]
        fn a_legacy_document_migrates_to_one_layer_like_the_cep_dialog() {
            let loaded = doc(
                json!({"type": "pattern", "value": "grid", "patternColor": "#123456", "backgroundColor": "#654321"}),
            );
            let editor = Editor::open(1, loaded);
            assert_eq!(editor.doc.layers.len(), 1);
            let layer = &editor.doc.layers[0];
            assert_eq!(layer.kind, Kind::Pattern);
            assert_eq!(layer.pattern, Some(Pattern::Grid));
            assert_eq!(layer.pattern_color.as_deref(), Some("#123456"));
            assert_eq!(layer.pattern_bg_color.as_deref(), Some("#654321"));
            assert!(!editor.dirty());
        }

        #[test]
        fn saved_layers_are_kept_and_reordering_marks_the_draft_dirty() {
            let loaded = doc(json!({"layers": [
                {"id": "a", "type": "color", "enabled": true, "opacity": 100, "color": "#111111"},
                {"id": "b", "type": "image", "enabled": true, "opacity": 50, "imagePath": "assets/a.png", "imageSource": "file"}
            ]}));
            let mut editor = Editor::open(3, loaded);
            assert_eq!(editor.doc.layers.len(), 2);
            editor.move_layer(false);
            assert_eq!(editor.doc.layers[1].id, "a");
            assert!(editor.dirty());
            editor.doc = editor.saved.clone();
            assert!(!editor.dirty());
        }

        #[test]
        fn removing_the_last_layer_and_adding_starts_a_new_draft() {
            let mut editor = Editor::open(1, None);
            editor.remove_layer();
            assert!(editor.doc.layers.is_empty());
            assert!(editor.dirty());
            editor.add(Kind::Image);
            assert_eq!(editor.doc.layers[0].kind, Kind::Image);
            assert_eq!(editor.doc.layers[0].image_source, Some(Source::File));
        }

        #[test]
        fn removing_the_last_migrated_layer_does_not_restore_legacy_fields() {
            let mut editor = Editor::open(1, doc(json!({"type": "color", "value": "#ffffff"})));
            editor.remove_layer();
            assert!(editor.dirty());
            let reopened = Editor::open(1, Some(editor.doc));
            assert!(reopened.doc.layers.is_empty());
        }

        #[test]
        fn observe_adopts_a_clean_reload_but_keeps_a_dirty_draft() {
            let loaded = doc(json!({"layers": [
                {"id": "a", "type": "color", "enabled": true, "opacity": 100, "color": "#111111"}
            ]}));
            let mut editor = Editor::open(1, loaded.clone());
            editor.doc.layers[0].color = Some("#222222".into());
            let committed = doc(json!({"layers": [
                {"id": "a", "type": "color", "enabled": true, "opacity": 100, "color": "#333333"}
            ]}));
            editor.observe(committed);
            assert_eq!(editor.doc.layers[0].color.as_deref(), Some("#222222"));
            assert!(editor.dirty());
            assert_eq!(editor.loaded, loaded);
            editor.doc = editor.saved.clone();
            editor.observe(loaded);
            assert_eq!(editor.doc.layers[0].color.as_deref(), Some("#111111"));
            assert!(!editor.dirty());
        }

        #[test]
        fn observing_a_saved_draft_marks_it_clean() {
            let mut editor = Editor::open(1, None);
            editor.add(Kind::Pattern);
            assert!(editor.dirty());
            let committed = editor.doc.clone();
            editor.observe(Some(committed.clone()));
            assert_eq!(editor.doc, committed);
            assert_eq!(editor.loaded, Some(committed));
            assert!(!editor.dirty());
        }
    }
}
