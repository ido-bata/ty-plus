//! Per-panel workspace background documents.
//!
//! `workspaces/background/background-N.json` is shared with the CEP workspace:
//! the same layer contract is parsed here so a saved background survives a
//! round trip through either client. Reading is deliberately loose — invalid
//! layers are dropped and an invalid document means no background — because a
//! damaged file must never cost the panel its placements. `save` is the only
//! writer: it publishes the contract document atomically and refuses when the
//! file changed since the editor loaded it.
use crate::files;
use serde_json::Value;
use std::{fs, io, path::Path};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Color,
    Image,
    Pattern,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pattern {
    Dots,
    Grid,
    Lines,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fit {
    Cover,
    Contain,
    Stretch,
    Auto,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Repeat {
    NoRepeat,
    Repeat,
    RepeatX,
    RepeatY,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    File,
    Url,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Layer {
    pub id: String,
    pub kind: Kind,
    pub enabled: bool,
    pub opacity: f64,
    pub color: Option<String>,
    pub color_opacity: Option<f64>,
    pub image_path: Option<String>,
    pub image_source: Option<Source>,
    pub image_fit: Option<Fit>,
    pub image_repeat: Option<Repeat>,
    pub image_scale: Option<f64>,
    pub image_shift_x: Option<f64>,
    pub image_shift_y: Option<f64>,
    pub pattern: Option<Pattern>,
    pub pattern_color: Option<String>,
    pub pattern_color_opacity: Option<f64>,
    pub pattern_bg_color: Option<String>,
    pub pattern_bg_opacity: Option<f64>,
    pub pattern_size: Option<f64>,
}

/// The parsed document. Legacy single-background fields stay available for a
/// future editor migration; rendering uses `layers` only, matching the CEP
/// surface which shows the default backdrop until the layers are migrated.
#[derive(Clone, Debug, PartialEq)]
pub struct Background {
    pub ty: Option<Kind>,
    pub value: Option<String>,
    pub path: Option<String>,
    pub source: Option<Source>,
    pub pattern_color: Option<String>,
    pub background_color: Option<String>,
    pub layers: Vec<Layer>,
}

fn kind(value: &Value) -> Option<Kind> {
    match value.as_str()? {
        "color" => Some(Kind::Color),
        "image" => Some(Kind::Image),
        "pattern" => Some(Kind::Pattern),
        _ => None,
    }
}

fn pattern(value: &Value) -> Option<Pattern> {
    match value.as_str()? {
        "dots" => Some(Pattern::Dots),
        "grid" => Some(Pattern::Grid),
        "lines" => Some(Pattern::Lines),
        _ => None,
    }
}

fn fit(value: &Value) -> Option<Fit> {
    match value.as_str()? {
        "cover" => Some(Fit::Cover),
        "contain" => Some(Fit::Contain),
        "stretch" => Some(Fit::Stretch),
        "auto" => Some(Fit::Auto),
        _ => None,
    }
}

fn repeat(value: &Value) -> Option<Repeat> {
    match value.as_str()? {
        "no-repeat" => Some(Repeat::NoRepeat),
        "repeat" => Some(Repeat::Repeat),
        "repeat-x" => Some(Repeat::RepeatX),
        "repeat-y" => Some(Repeat::RepeatY),
        _ => None,
    }
}

fn text(object: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    object.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn number(object: &serde_json::Map<String, Value>, key: &str) -> Option<f64> {
    object.get(key).and_then(Value::as_f64)
}

fn flag(object: &serde_json::Map<String, Value>, key: &str) -> Option<bool> {
    object.get(key).and_then(Value::as_bool)
}

/// Same allow-list as the CEP parser: `javascript:` and `data:text/html` style
/// values must never become a fetchable or executable reference.
fn safe_url(value: &str) -> bool {
    let trimmed = value.trim();
    let lower = trimmed.to_lowercase();
    !trimmed.is_empty() && (lower.starts_with("https://") || lower.starts_with("data:image/"))
}

fn layer(raw: &Value) -> Option<Layer> {
    let object = raw.as_object()?;
    let id = object.get("id")?.as_str()?.trim();
    if id.is_empty() {
        return None;
    }
    let kind = kind(object.get("type")?)?;
    let enabled = flag(object, "enabled")?;
    let opacity = number(object, "opacity")?;
    let image_path = text(object, "imagePath");
    let image_source = match object.get("imageSource").and_then(Value::as_str) {
        Some("file") => Some(Source::File),
        Some("url") if image_path.as_deref().is_some_and(safe_url) => Some(Source::Url),
        _ => None,
    };
    Some(Layer {
        id: id.to_owned(),
        kind,
        enabled,
        opacity,
        color: text(object, "color"),
        color_opacity: number(object, "colorOpacity"),
        image_path,
        image_source,
        image_fit: object.get("imageFit").and_then(fit),
        image_repeat: object.get("imageRepeat").and_then(repeat),
        image_scale: number(object, "imageScale"),
        image_shift_x: number(object, "imageShiftX"),
        image_shift_y: number(object, "imageShiftY"),
        pattern: object.get("patternType").and_then(pattern),
        pattern_color: text(object, "patternColor"),
        pattern_color_opacity: number(object, "patternColorOpacity"),
        pattern_bg_color: text(object, "patternBgColor"),
        pattern_bg_opacity: number(object, "patternBgOpacity"),
        pattern_size: number(object, "patternSize"),
    })
}

impl Background {
    /// An empty document: no legacy fields and no layers.
    pub fn empty() -> Self {
        Self {
            ty: None,
            value: None,
            path: None,
            source: None,
            pattern_color: None,
            background_color: None,
            layers: Vec::new(),
        }
    }

    /// Loose restore: invalid documents and layers degrade to "no background"
    /// rather than failing the panel load.
    pub fn parse(raw: Value) -> Option<Self> {
        let object = raw.as_object()?;
        let source = match object.get("source").and_then(Value::as_str) {
            Some("file") => Some(Source::File),
            Some("url")
                if object
                    .get("value")
                    .and_then(Value::as_str)
                    .is_some_and(safe_url) =>
            {
                Some(Source::Url)
            }
            _ => None,
        };
        Some(Self {
            ty: object.get("type").and_then(kind),
            value: text(object, "value"),
            path: text(object, "path"),
            source,
            pattern_color: text(object, "patternColor"),
            background_color: text(object, "backgroundColor"),
            layers: object
                .get("layers")
                .and_then(Value::as_array)
                .map(|layers| layers.iter().filter_map(layer).collect())
                .unwrap_or_default(),
        })
    }

    /// Enabled layers front-most first, the order the CEP surface composites.
    pub fn enabled(&self) -> impl DoubleEndedIterator<Item = &Layer> {
        self.layers.iter().filter(|layer| layer.enabled)
    }
}

fn kind_name(kind: Kind) -> &'static str {
    match kind {
        Kind::Color => "color",
        Kind::Image => "image",
        Kind::Pattern => "pattern",
    }
}

fn pattern_name(pattern: Pattern) -> &'static str {
    match pattern {
        Pattern::Dots => "dots",
        Pattern::Grid => "grid",
        Pattern::Lines => "lines",
    }
}

fn fit_name(fit: Fit) -> &'static str {
    match fit {
        Fit::Cover => "cover",
        Fit::Contain => "contain",
        Fit::Stretch => "stretch",
        Fit::Auto => "auto",
    }
}

fn repeat_name(repeat: Repeat) -> &'static str {
    match repeat {
        Repeat::NoRepeat => "no-repeat",
        Repeat::Repeat => "repeat",
        Repeat::RepeatX => "repeat-x",
        Repeat::RepeatY => "repeat-y",
    }
}

fn source_name(source: Source) -> &'static str {
    match source {
        Source::File => "file",
        Source::Url => "url",
    }
}

fn set_str(object: &mut serde_json::Map<String, Value>, key: &str, value: &Option<String>) {
    if let Some(value) = value {
        object.insert(key.to_owned(), Value::String(value.clone()));
    }
}

fn set_num(object: &mut serde_json::Map<String, Value>, key: &str, value: &Option<f64>) {
    if let Some(value) = value {
        object.insert(
            key.to_owned(),
            serde_json::Number::from_f64(*value)
                .map(Value::Number)
                .unwrap_or(Value::Null),
        );
    }
}

impl Layer {
    /// The contract fields this model owns; unknown keys are not part of the
    /// schema and are never written.
    fn to_value(&self) -> Value {
        let mut object = serde_json::Map::new();
        object.insert("id".into(), Value::String(self.id.clone()));
        object.insert("type".into(), Value::String(kind_name(self.kind).into()));
        object.insert("enabled".into(), Value::Bool(self.enabled));
        object.insert("opacity".into(), serde_json::json!(self.opacity));
        set_str(&mut object, "color", &self.color);
        set_num(&mut object, "colorOpacity", &self.color_opacity);
        set_str(&mut object, "imagePath", &self.image_path);
        set_str(
            &mut object,
            "imageSource",
            &self.image_source.map(|s| source_name(s).to_owned()),
        );
        set_str(
            &mut object,
            "imageFit",
            &self.image_fit.map(|f| fit_name(f).to_owned()),
        );
        set_str(
            &mut object,
            "imageRepeat",
            &self.image_repeat.map(|r| repeat_name(r).to_owned()),
        );
        set_num(&mut object, "imageScale", &self.image_scale);
        set_num(&mut object, "imageShiftX", &self.image_shift_x);
        set_num(&mut object, "imageShiftY", &self.image_shift_y);
        set_str(
            &mut object,
            "patternType",
            &self.pattern.map(|p| pattern_name(p).to_owned()),
        );
        set_str(&mut object, "patternColor", &self.pattern_color);
        set_num(
            &mut object,
            "patternColorOpacity",
            &self.pattern_color_opacity,
        );
        set_str(&mut object, "patternBgColor", &self.pattern_bg_color);
        set_num(&mut object, "patternBgOpacity", &self.pattern_bg_opacity);
        set_num(&mut object, "patternSize", &self.pattern_size);
        Value::Object(object)
    }
}

impl Background {
    /// Serialize back to the shared contract. Optional fields are omitted when
    /// unset, matching what the CEP writer produces.
    pub fn to_value(&self) -> Value {
        let mut object = serde_json::Map::new();
        set_str(
            &mut object,
            "type",
            &self.ty.map(|k| kind_name(k).to_owned()),
        );
        set_str(&mut object, "value", &self.value);
        set_str(&mut object, "path", &self.path);
        set_str(
            &mut object,
            "source",
            &self.source.map(|s| source_name(s).to_owned()),
        );
        set_str(&mut object, "patternColor", &self.pattern_color);
        set_str(&mut object, "backgroundColor", &self.background_color);
        object.insert(
            "layers".into(),
            Value::Array(self.layers.iter().map(Layer::to_value).collect()),
        );
        Value::Object(object)
    }
}

fn represented(raw: &Value, known: &Value) -> bool {
    match (raw, known) {
        (Value::Object(a), Value::Object(b)) => a
            .iter()
            .all(|(k, v)| b.get(k).is_some_and(|w| represented(v, w))),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(v, w)| represented(v, w))
        }
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        _ => raw == known,
    }
}

/// Save `next` for one panel. `previous` is the document the editor loaded;
/// the write is refused when the file changed underneath (another client or a
/// reload), when it is read-only, or when the panel number is invalid. A
/// missing file may only be created when `previous` is `None`.
pub fn save(
    root: &Path,
    panel: u8,
    next: &Background,
    previous: Option<&Background>,
) -> io::Result<()> {
    if !(1..=5).contains(&panel) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid panel number",
        ));
    }
    let path = format!("workspaces/background/background-{panel}.json");
    crate::lock::snapshot(root, || {
        let existed = match files::file(root, Path::new(&path)) {
            Ok(target) => {
                if files::metadata(&target)?.permissions().readonly() {
                    return Err(files::invalid("read-only background"));
                }
                true
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => false,
            Err(error) => return Err(error),
        };
        let current = if existed {
            let raw = files::document(root, &path)?;
            let doc = Background::parse(raw.clone())
                .ok_or_else(|| files::invalid("invalid background"))?;
            if !represented(&raw, &doc.to_value()) {
                return Err(files::invalid(
                    "unsupported background fields or layers; original preserved",
                ));
            }
            Some(doc)
        } else {
            None
        };
        let unchanged = match (existed, previous, &current) {
            (false, None, None) => true,
            (true, Some(expected), Some(current)) => expected == current,
            _ => false,
        };
        if !unchanged {
            return Err(files::invalid("background changed; reload before saving"));
        }
        let mut ids = std::collections::BTreeSet::new();
        let encoded = next.to_value();
        if next.layers.iter().any(|layer| !ids.insert(&layer.id))
            || Background::parse(encoded.clone()).as_ref() != Some(next)
        {
            return Err(files::invalid("invalid background layers"));
        }
        let directory = root.join("workspaces/background");
        fs::create_dir_all(&directory)?;
        let destination = directory.join(format!("background-{panel}.json"));
        let mut stage = tempfile::NamedTempFile::new_in(&directory)?;
        serde_json::to_writer(&mut stage, &encoded)?;
        stage.as_file().sync_all()?;
        stage.persist(&destination).map_err(|e| e.error)?;
        Ok(())
    })
}

/// Read one panel's saved background. A missing file is `None`; an unreadable
/// document is also `None` because the file itself is never modified here.
pub fn read(root: &Path, panel: u8) -> io::Result<Option<Background>> {
    if !(1..=5).contains(&panel) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid panel number",
        ));
    }
    let path = format!("workspaces/background/background-{panel}.json");
    let raw = match files::file(root, Path::new(&path)) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    let bytes = std::fs::read(raw)?;
    Ok(serde_json::from_slice::<Value>(&bytes)
        .ok()
        .and_then(Background::parse))
}

/// One decoded image layer source, keyed by the document's `imagePath`.
pub type Images<'a> = dyn Fn(&str) -> Option<(u32, u32, Vec<u8>)> + 'a;

/// `#rgb`/`#rrggbb`/longer-hex literals with the paired opacity, matching the
/// CEP `hexToRgba`: `transparent` and unparseable values paint nothing.
fn rgba(hex: &str, opacity_pct: f64) -> Option<[f32; 4]> {
    let s = hex.trim();
    if s.eq_ignore_ascii_case("transparent") {
        return Some([0., 0., 0., 0.]);
    }
    let h = s.strip_prefix('#').unwrap_or(s);
    let h = if h.len() == 3 {
        h.chars().flat_map(|c| [c, c]).collect::<String>()
    } else {
        h.to_owned()
    };
    if h.len() < 6 {
        return Some([0., 0., 0., 0.]);
    }
    let channel = |range: std::ops::Range<usize>| u8::from_str_radix(&h[range], 16).ok();
    let (r, g, b) = (channel(0..2)?, channel(2..4)?, channel(4..6)?);
    Some([
        f32::from(r) / 255.,
        f32::from(g) / 255.,
        f32::from(b) / 255.,
        ((opacity_pct / 100.).clamp(0., 1.)) as f32,
    ])
}

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    value.clamp(min, max)
}

fn over(dst: &mut [u8], px: usize, src: [f32; 4]) {
    let a = src[3];
    if a <= 0. {
        return;
    }
    let inv = 1. - a;
    for channel in 0..3 {
        let value = src[channel] * a + f32::from(dst[px * 4 + channel]) / 255. * inv;
        dst[px * 4 + channel] = (value.clamp(0., 1.) * 255.).round() as u8;
    }
    let alpha = a + f32::from(dst[px * 4 + 3]) / 255. * inv;
    dst[px * 4 + 3] = (alpha.clamp(0., 1.) * 255.).round() as u8;
}

/// Composite the enabled layers over `base` (RGBA bytes) at `width`×`height`
/// device pixels. `scale` is device pixels per logical pixel; image geometry,
/// pattern cells and the 1px strokes all follow the CEP CSS metrics.
/// `lookup` resolves a layer's `imagePath` to decoded RGBA pixels.
/// Returns `None` when no enabled layer paints anything.
pub fn surface(
    bg: &Background,
    width: u32,
    height: u32,
    scale: f32,
    base: [u8; 3],
    lookup: &Images<'_>,
) -> Option<(u32, u32, Vec<u8>)> {
    let (w, h) = (width as usize, height as usize);
    if w == 0 || h == 0 || w.saturating_mul(h) > 1 << 24 {
        return None;
    }
    let mut out = vec![0u8; w * h * 4];
    let (px, _) = out.as_chunks_mut::<4>();
    for px in px {
        px[..3].copy_from_slice(&base);
        px[3] = 255;
    }
    let mut painted = false;
    // CSS lists the front-most layer first; composite back to front.
    for layer in bg.enabled().rev() {
        painted |= draw_layer(layer, &mut out, w, h, scale, lookup);
    }
    painted.then_some((width, height, out))
}

fn draw_layer(
    layer: &Layer,
    out: &mut [u8],
    w: usize,
    h: usize,
    scale: f32,
    lookup: &Images<'_>,
) -> bool {
    match layer.kind {
        Kind::Color => {
            let Some(color) = rgba(
                layer.color.as_deref().unwrap_or("#1d1d1d"),
                layer.opacity * clamp(layer.color_opacity.unwrap_or(100.), 0., 100.) / 100.,
            ) else {
                return false;
            };
            if color[3] <= 0. {
                return false;
            }
            for px in 0..w * h {
                over(out, px, color);
            }
            true
        }
        Kind::Pattern => draw_pattern(layer, out, w, h, scale),
        Kind::Image => draw_image(layer, out, w, h, scale, lookup),
    }
}

fn draw_pattern(layer: &Layer, out: &mut [u8], w: usize, h: usize, scale: f32) -> bool {
    let opacity = clamp(layer.opacity, 0., 100.);
    let fg = rgba(
        layer.pattern_color.as_deref().unwrap_or("#383838"),
        opacity * clamp(layer.pattern_color_opacity.unwrap_or(100.), 0., 100.) / 100.,
    );
    let bg = match layer.pattern_bg_color.as_deref() {
        Some("transparent") | None => None,
        Some(color) => rgba(
            color,
            opacity * clamp(layer.pattern_bg_opacity.unwrap_or(100.), 0., 100.) / 100.,
        ),
    };
    if fg.is_none() && bg.is_none() {
        return false;
    }
    let cell = (clamp(layer.pattern_size.unwrap_or(6.), 2., 64.) as f32 * scale).max(1.);
    let kind = layer.pattern.unwrap_or(Pattern::Dots);
    let stroke = scale.max(1.);
    // The CEP layer is two stacked images: the pattern marks over a full-cell
    // background color. Fill first, then stamp the marks, so a translucent
    // mark still shows the pattern's own background beneath it.
    let mut painted = false;
    if let Some(bg) = bg {
        if bg[3] > 0. {
            for px in 0..w * h {
                over(out, px, bg);
            }
            painted = true;
        }
    }
    if let Some(fg) = fg {
        if fg[3] > 0. {
            for y in 0..h {
                for x in 0..w {
                    if pattern_on(kind, x, y, cell, stroke) {
                        over(out, y * w + x, fg);
                    }
                }
            }
            painted = true;
        }
    }
    painted
}

fn pattern_on(kind: Pattern, x: usize, y: usize, cell: f32, stroke: f32) -> bool {
    let (fx, fy) = (x as f32 + 0.5, y as f32 + 0.5);
    match kind {
        Pattern::Dots => {
            let cx = (fx / cell).floor() * cell + cell / 2.;
            let cy = (fy / cell).floor() * cell + cell / 2.;
            let dx = fx - cx;
            let dy = fy - cy;
            dx * dx + dy * dy <= stroke * stroke
        }
        Pattern::Grid => fx.rem_euclid(cell) < stroke || fy.rem_euclid(cell) < stroke,
        Pattern::Lines => {
            // 45° stripes: the perpendicular period is half the tile diagonal.
            let d = (fx + fy) / std::f32::consts::SQRT_2;
            let period = cell / std::f32::consts::SQRT_2;
            d.rem_euclid(period) < stroke
        }
    }
}

/// Bilinear sample of `image` at fractional source coordinates.
fn sample(image: &(u32, u32, Vec<u8>), u: f32, v: f32) -> [f32; 4] {
    let (width, height, rgba) = image;
    let (iw, ih) = (*width as f32, *height as f32);
    let x = u.clamp(0., (iw - 1.001).max(0.));
    let y = v.clamp(0., (ih - 1.001).max(0.));
    let (x0, y0) = (x.floor() as usize, y.floor() as usize);
    let (fx, fy) = (x - x0 as f32, y - y0 as f32);
    let at = |px: usize, py: usize| {
        let i = (py.min(*height as usize - 1) * *width as usize + px.min(*width as usize - 1)) * 4;
        [
            f32::from(rgba[i]) / 255.,
            f32::from(rgba[i + 1]) / 255.,
            f32::from(rgba[i + 2]) / 255.,
            f32::from(rgba[i + 3]) / 255.,
        ]
    };
    let (a, b, c, d) = (
        at(x0, y0),
        at(x0 + 1, y0),
        at(x0, y0 + 1),
        at(x0 + 1, y0 + 1),
    );
    let mut out = [0.; 4];
    for channel in 0..4 {
        out[channel] = a[channel] * (1. - fx) * (1. - fy)
            + b[channel] * fx * (1. - fy)
            + c[channel] * (1. - fx) * fy
            + d[channel] * fx * fy;
    }
    out
}

/// Destination rectangle in device pixels for one image placement, or `None`
/// when the layer has no usable image.
fn image_placement(
    layer: &Layer,
    image: &(u32, u32, Vec<u8>),
    w: usize,
    h: usize,
    scale: f32,
) -> Option<(f32, f32, f32, f32)> {
    let path = layer.image_path.as_deref()?.trim();
    if path.is_empty() || layer.image_source == Some(Source::Url) {
        return None;
    }
    let (iw, ih) = (f64::from(image.0), f64::from(image.1));
    if iw <= 0. || ih <= 0. {
        return None;
    }
    // Work in logical pixels; `scale` converts back to device pixels.
    let scale = f64::from(scale);
    let (lw, lh) = (w as f64 / scale, h as f64 / scale);
    let (dw, dh) = match layer.image_fit.unwrap_or(Fit::Cover) {
        Fit::Cover => {
            let s = (lw / iw).max(lh / ih);
            (iw * s, ih * s)
        }
        Fit::Contain => {
            let s = (lw / iw).min(lh / ih);
            (iw * s, ih * s)
        }
        Fit::Stretch => (lw, lh),
        Fit::Auto => {
            let s = clamp(layer.image_scale.unwrap_or(100.), 1., 500.) / 100.;
            (iw * s, ih * s)
        }
    };
    let sx = layer.image_shift_x.unwrap_or(0.);
    let sy = layer.image_shift_y.unwrap_or(0.);
    let (x, y) = match layer.image_fit.unwrap_or(Fit::Cover) {
        Fit::Stretch => (sx, sy),
        _ => ((lw - dw) / 2. + sx, (lh - dh) / 2. + sy),
    };
    Some((
        (x * scale) as f32,
        (y * scale) as f32,
        (dw * scale) as f32,
        (dh * scale) as f32,
    ))
}

fn draw_image(
    layer: &Layer,
    out: &mut [u8],
    w: usize,
    h: usize,
    scale: f32,
    lookup: &Images<'_>,
) -> bool {
    let Some(path) = layer.image_path.as_deref() else {
        return false;
    };
    if layer.image_source == Some(Source::Url) {
        // Remote images are never fetched; the layer is skipped like a
        // missing managed file.
        return false;
    }
    let Some(image) = lookup(path.trim()) else {
        return false;
    };
    let Some((x, y, dw, dh)) = image_placement(layer, &image, w, h, scale) else {
        return false;
    };
    let repeat = layer.image_repeat.unwrap_or(Repeat::NoRepeat);
    let opacity = clamp(layer.opacity, 0., 100.) / 100.;
    if opacity <= 0. {
        return false;
    }
    let (iw, ih) = (image.0 as f32, image.1 as f32);
    let mut painted = false;
    for py in 0..h {
        for px in 0..w {
            // Fractional position inside the destination rect, 0..1 per tile.
            let fx = (px as f32 + 0.5 - x) / dw;
            let fy = (py as f32 + 0.5 - y) / dh;
            let (fx, fy) = match repeat {
                Repeat::NoRepeat => {
                    if !(0. ..1.).contains(&fx) || !(0. ..1.).contains(&fy) {
                        continue;
                    }
                    (fx, fy)
                }
                Repeat::Repeat => (fx.rem_euclid(1.), fy.rem_euclid(1.)),
                Repeat::RepeatX => {
                    if !(0. ..1.).contains(&fy) {
                        continue;
                    }
                    (fx.rem_euclid(1.), fy)
                }
                Repeat::RepeatY => {
                    if !(0. ..1.).contains(&fx) {
                        continue;
                    }
                    (fx, fy.rem_euclid(1.))
                }
            };
            let mut src = sample(&image, fx * iw - 0.5, fy * ih - 0.5);
            src[3] *= opacity as f32;
            if src[3] > 0. {
                over(out, py * w + px, src);
                painted = true;
            }
        }
    }
    painted
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn layer_json() -> Value {
        json!({
            "id": "a",
            "type": "color",
            "enabled": true,
            "opacity": 80,
            "color": "#336699",
            "colorOpacity": 50
        })
    }

    #[test]
    fn missing_fields_and_bad_layers_are_dropped_not_fatal() {
        let bg = Background::parse(json!({
            "layers": [
                layer_json(),
                {"id": "", "type": "color", "enabled": true, "opacity": 1},
                {"id": "b", "type": "neon", "enabled": true, "opacity": 1},
                {"id": "c", "type": "image", "enabled": true, "opacity": 1,
                 "imagePath": "https://example.com/x.png", "imageSource": "url"},
                {"id": "d", "type": "image", "enabled": true, "opacity": 1,
                 "imagePath": "javascript:alert(1)", "imageSource": "url"},
                "not-an-object"
            ]
        }))
        .unwrap();
        let ids: Vec<_> = bg.layers.iter().map(|l| l.id.as_str()).collect();
        assert_eq!(ids, ["a", "c", "d"]);
        assert_eq!(bg.layers[1].image_source, Some(Source::Url));
        // The unsafe URL is dropped from `imageSource`; the layer itself stays,
        // matching the CEP parser which keeps the record without a URL source.
        assert_eq!(bg.layers[2].image_source, None);
    }

    #[test]
    fn unsafe_url_sources_are_rejected_at_both_levels() {
        let bg = Background::parse(json!({
            "type": "image",
            "value": "data:text/html,<script>",
            "source": "url",
            "layers": [{
                "id": "x", "type": "image", "enabled": true, "opacity": 1,
                "imagePath": "data:image/png;base64,AA==", "imageSource": "url"
            }]
        }))
        .unwrap();
        assert_eq!(bg.source, None);
        assert_eq!(bg.layers[0].image_source, Some(Source::Url));
    }

    #[test]
    fn non_object_documents_have_no_background() {
        for raw in [json!(null), json!([]), json!("bg"), json!(3)] {
            assert!(Background::parse(raw).is_none());
        }
    }

    #[test]
    fn read_reports_missing_and_invalid_panels() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read(dir.path(), 0).is_err());
        assert!(read(dir.path(), 6).is_err());
        assert_eq!(read(dir.path(), 1).unwrap(), None);
        std::fs::create_dir_all(dir.path().join("workspaces/background")).unwrap();
        std::fs::write(
            dir.path().join("workspaces/background/background-2.json"),
            b"{not json",
        )
        .unwrap();
        assert!(read(dir.path(), 2).is_ok());
        assert_eq!(read(dir.path(), 2).unwrap(), None);
    }

    fn surface_of(doc: Value, w: u32, h: u32) -> Option<(u32, u32, Vec<u8>)> {
        let bg = Background::parse(doc)?;
        surface(&bg, w, h, 1., [0x11, 0x22, 0x33], &|_| None)
    }

    fn px(buf: &(u32, u32, Vec<u8>), x: u32, y: u32, w: u32) -> [u8; 4] {
        let (_, _, rgba) = buf;
        let i = ((y * w + x) * 4) as usize;
        rgba[i..i + 4].try_into().unwrap()
    }

    #[test]
    fn a_color_layer_fills_with_its_composited_alpha() {
        let out = surface_of(
            json!({"layers": [{
                "id": "c", "type": "color", "enabled": true, "opacity": 50,
                "color": "#ff0000", "colorOpacity": 100
            }]}),
            4,
            4,
        )
        .unwrap();
        // 50% red over the #112233 base.
        assert_eq!(px(&out, 2, 2, 4), [0x88, 0x11, 0x1a, 255]);
    }

    #[test]
    fn disabled_layers_and_empty_documents_paint_nothing() {
        assert!(surface_of(json!({"layers": []}), 4, 4).is_none());
        assert!(surface_of(
            json!({"layers": [{
                "id": "c", "type": "color", "enabled": false, "opacity": 100,
                "color": "#ff0000"
            }]}),
            4,
            4
        )
        .is_none());
    }

    #[test]
    fn front_layers_composite_over_rear_layers() {
        let out = surface_of(
            json!({"layers": [
                {"id": "top", "type": "color", "enabled": true, "opacity": 100,
                 "color": "#0000ff"},
                {"id": "bottom", "type": "color", "enabled": true, "opacity": 100,
                 "color": "#ff0000"}
            ]}),
            2,
            2,
        )
        .unwrap();
        assert_eq!(px(&out, 0, 0, 2), [0, 0, 255, 255]);
    }

    #[test]
    fn a_grid_pattern_stamps_marks_on_its_background() {
        let out = surface_of(
            json!({"layers": [{
                "id": "p", "type": "pattern", "enabled": true, "opacity": 100,
                "patternType": "grid", "patternColor": "#ffffff",
                "patternBgColor": "#000000", "patternSize": 4
            }]}),
            8,
            8,
        )
        .unwrap();
        // Top-left mark pixel and a plain cell pixel.
        assert_eq!(px(&out, 0, 0, 8), [255, 255, 255, 255]);
        assert_eq!(px(&out, 3, 3, 8), [0, 0, 0, 255]);
        assert_eq!(px(&out, 4, 0, 8), [255, 255, 255, 255]);
    }

    #[test]
    fn an_image_layer_contain_centers_and_letterboxes() {
        // 4x2 red image in an 8x8 viewport with contain → 8x4 centered.
        let image = (4u32, 2u32, [255u8, 0, 0, 255].repeat(8));
        let bg = Background::parse(json!({"layers": [{
            "id": "i", "type": "image", "enabled": true, "opacity": 100,
            "imagePath": "assets/workspace/a.png", "imageFit": "contain"
        }]}))
        .unwrap();
        let out = surface(&bg, 8, 8, 1., [0, 0, 0], &|path| {
            (path == "assets/workspace/a.png").then(|| image.clone())
        })
        .unwrap();
        assert_eq!(px(&out, 4, 4, 8), [255, 0, 0, 255]);
        // Letterbox rows above and below stay at the base color.
        assert_eq!(px(&out, 4, 0, 8), [0, 0, 0, 255]);
        assert_eq!(px(&out, 4, 7, 8), [0, 0, 0, 255]);
    }

    #[test]
    fn an_image_layer_cover_crops_without_letterbox() {
        let image = (4u32, 2u32, [255u8, 0, 0, 255].repeat(8));
        let bg = Background::parse(json!({"layers": [{
            "id": "i", "type": "image", "enabled": true, "opacity": 100,
            "imagePath": "assets/workspace/a.png", "imageFit": "cover"
        }]}))
        .unwrap();
        let out = surface(&bg, 8, 8, 1., [0, 0, 0], &|path| {
            (path == "assets/workspace/a.png").then(|| image.clone())
        })
        .unwrap();
        for (x, y) in [(0, 0), (4, 4), (7, 7)] {
            assert_eq!(px(&out, x, y, 8), [255, 0, 0, 255], "at {x},{y}");
        }
    }

    #[test]
    fn an_image_layer_opacity_blends_with_the_base() {
        let image = (1u32, 1u32, vec![255u8, 0, 0, 255]);
        let bg = Background::parse(json!({"layers": [{
            "id": "i", "type": "image", "enabled": true, "opacity": 50,
            "imagePath": "assets/workspace/a.png", "imageFit": "stretch"
        }]}))
        .unwrap();
        let out = surface(&bg, 2, 2, 1., [0, 0, 0], &|_| Some(image.clone())).unwrap();
        assert_eq!(px(&out, 0, 0, 2), [128, 0, 0, 255]);
    }

    #[test]
    fn url_sources_and_missing_files_skip_the_layer() {
        let doc = json!({"layers": [
            {"id": "u", "type": "image", "enabled": true, "opacity": 100,
             "imagePath": "https://example.com/x.png", "imageSource": "url"},
            {"id": "m", "type": "image", "enabled": true, "opacity": 100,
             "imagePath": "assets/workspace/missing.png"}
        ]});
        let bg = Background::parse(doc).unwrap();
        assert!(surface(&bg, 4, 4, 1., [9, 9, 9], &|_| None).is_none());
    }

    #[test]
    fn a_saved_document_round_trips_through_the_contract() {
        let raw = json!({
            "type": "color",
            "value": "#102030",
            "source": "file",
            "patternColor": "#aabbcc",
            "backgroundColor": "#000000",
            "layers": [{
                "id": "l1", "type": "pattern", "enabled": true, "opacity": 40,
                "patternType": "grid", "patternColor": "#ffffff",
                "patternColorOpacity": 80, "patternBgColor": "transparent",
                "patternBgOpacity": 10, "patternSize": 8
            }, {
                "id": "l2", "type": "image", "enabled": false, "opacity": 100,
                "imagePath": "assets/workspace/a.png", "imageSource": "file",
                "imageFit": "contain", "imageRepeat": "repeat-x",
                "imageScale": 150, "imageShiftX": -4.5, "imageShiftY": 2
            }]
        });
        let bg = Background::parse(raw.clone()).unwrap();
        let again = Background::parse(bg.to_value()).unwrap();
        assert_eq!(bg, again);
        // Contract keys only; every modeled field survives.
        let written = bg.to_value();
        assert_eq!(written["layers"][0]["patternType"], "grid");
        assert_eq!(written["layers"][1]["imageRepeat"], "repeat-x");
        assert!(written["layers"][1].get("color").is_none());
    }

    #[test]
    fn save_creates_and_updates_only_the_expected_document() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let doc = Background {
            layers: vec![Layer {
                id: "c".into(),
                kind: Kind::Color,
                enabled: true,
                opacity: 100.,
                color: Some("#ff0000".into()),
                color_opacity: Some(100.),
                image_path: None,
                image_source: None,
                image_fit: None,
                image_repeat: None,
                image_scale: None,
                image_shift_x: None,
                image_shift_y: None,
                pattern: None,
                pattern_color: None,
                pattern_color_opacity: None,
                pattern_bg_color: None,
                pattern_bg_opacity: None,
                pattern_size: None,
            }],
            ..Background::parse(json!({})).unwrap()
        };
        // Creating with a stale expectation is refused.
        assert!(save(root, 1, &doc, Some(&doc)).is_err());
        save(root, 1, &doc, None).unwrap();
        assert_eq!(read(root, 1).unwrap(), Some(doc.clone()));
        // A second save with the same previous is now stale.
        assert!(save(root, 1, &doc, None).is_err());
        // An external change is detected through the parsed document.
        let changed = Background::parse(json!({"layers": []})).unwrap();
        save(root, 1, &changed, Some(&doc)).unwrap();
        assert_eq!(read(root, 1).unwrap(), Some(changed));
        // Invalid panels never touch the disk.
        assert!(save(root, 9, &doc, None).is_err());
    }

    #[test]
    fn save_refuses_to_replace_content_the_reader_drops() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let folder = root.join("workspaces/background");
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("background-1.json");
        for (raw, visible_layers) in [
            (json!({"layers": [{"id": "unknown", "type": "future"}]}), 0),
            (json!({"layers": [], "future": true}), 0),
            (json!({"layers": [layer_json(), 7]}), 1),
        ] {
            let bytes = serde_json::to_vec(&raw).unwrap();
            fs::write(&path, &bytes).unwrap();
            let previous = read(root, 1).unwrap().unwrap();
            assert_eq!(previous.layers.len(), visible_layers);
            let error = save(root, 1, &Background::empty(), Some(&previous)).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::InvalidData);
            assert!(error.to_string().contains("original preserved"));
            assert_eq!(fs::read(&path).unwrap(), bytes);
        }
    }

    #[test]
    fn save_can_edit_a_document_with_integer_opacity() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let folder = root.join("workspaces/background");
        fs::create_dir_all(&folder).unwrap();
        let mut layer = layer_json();
        layer["opacity"] = json!(100);
        fs::write(
            folder.join("background-1.json"),
            json!({"layers": [layer]}).to_string(),
        )
        .unwrap();
        let previous = read(root, 1).unwrap().unwrap();
        assert_eq!(previous.layers[0].opacity, 100.);
        let mut next = previous.clone();
        next.layers[0].color = Some("#101010".into());
        save(root, 1, &next, Some(&previous)).unwrap();
        assert_eq!(read(root, 1).unwrap(), Some(next));
    }

    #[test]
    fn read_parses_a_saved_document() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("workspaces/background")).unwrap();
        std::fs::write(
            dir.path().join("workspaces/background/background-3.json"),
            json!({"layers": [layer_json()]}).to_string(),
        )
        .unwrap();
        let bg = read(dir.path(), 3).unwrap().unwrap();
        assert_eq!(bg.layers.len(), 1);
        assert_eq!(bg.layers[0].color.as_deref(), Some("#336699"));
        assert_eq!(bg.enabled().count(), 1);
    }
}
