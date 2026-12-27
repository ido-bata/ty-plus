//! The same colors and channel tokens as the existing CEP settings editor.
use super::invalid;
use serde_json::{json, Value};
use std::io;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    System,
    Dark,
    Light,
    Custom,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Palette {
    pub mode: Mode,
    pub accent: u32,
    pub text: u32,
    pub widget: u32,
    pub panel: u32,
    pub widget_opacity: u8,
    pub panel_opacity: u8,
}

impl Default for Palette {
    fn default() -> Self {
        Self {
            mode: Mode::System,
            accent: 0x5886ff,
            text: 0xf0f0f0,
            widget: 0x1a1a1a,
            panel: 0x0f0f0f,
            widget_opacity: 80,
            panel_opacity: 95,
        }
    }
}

fn hex(value: &Value) -> io::Result<u32> {
    let s = value.as_str().ok_or_else(invalid)?.trim();
    let digits = s.strip_prefix('#').unwrap_or(s);
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(invalid());
    }
    u32::from_str_radix(digits, 16).map_err(|_| invalid())
}

fn color(rgb: u32) -> String {
    format!("#{rgb:06x}")
}

fn rgba(rgb: u32, opacity: u8) -> String {
    format!(
        "rgba({}, {}, {}, {})",
        rgb >> 16,
        (rgb >> 8) & 255,
        rgb & 255,
        f64::from(opacity) / 100.0
    )
}

fn rgb(channels: [&str; 3]) -> io::Result<u32> {
    let mut value = 0;
    for channel in channels {
        value = (value << 8) | u32::from(channel.trim().parse::<u8>().map_err(|_| invalid())?);
    }
    Ok(value)
}

fn surface(value: &Value) -> io::Result<(u32, u8)> {
    let s = value.as_str().ok_or_else(invalid)?.trim();
    if s.starts_with('#') {
        return Ok((hex(value)?, 100));
    }
    let fields = s
        .strip_prefix("rgba(")
        .and_then(|s| s.strip_suffix(')'))
        .ok_or_else(invalid)?;
    let parts: Vec<_> = fields.split(',').collect();
    let [r, g, b, a] = parts.as_slice() else {
        return Err(invalid());
    };
    let alpha = a.trim().parse::<f64>().map_err(|_| invalid())?;
    if !(0.0..=1.0).contains(&alpha) {
        return Err(invalid());
    }
    Ok((rgb([r, g, b])?, (alpha * 100.0).round() as u8))
}

impl Palette {
    pub(super) fn fields(self) -> Value {
        let mode = match self.mode {
            Mode::System => "system",
            Mode::Light => "light",
            Mode::Dark => "dark",
            Mode::Custom => "custom",
        };
        json!({
            "theme":mode, "accentColor":color(self.accent), "textColor":color(self.text),
            "widget":{"backgroundColor":color(self.widget), "opacity":self.widget_opacity},
            "panel":{"backgroundColor":color(self.panel), "opacity":self.panel_opacity}
        })
    }

    pub(super) fn from_ui(ui: &Value) -> io::Result<Self> {
        let defaults = Self::default().fields();
        let field = |key: &str| {
            ui.pointer(key)
                .unwrap_or_else(|| defaults.pointer(key).unwrap())
        };
        let percent = |key| {
            field(key)
                .as_u64()
                .filter(|v| *v <= 100)
                .map(|v| v as u8)
                .ok_or_else(invalid)
        };
        Ok(Self {
            mode: match field("/theme").as_str() {
                Some("system") => Mode::System,
                Some("light") => Mode::Light,
                Some("dark") => Mode::Dark,
                Some("custom") => Mode::Custom,
                _ => return Err(invalid()),
            },
            accent: hex(field("/accentColor"))?,
            text: hex(field("/textColor"))?,
            widget: hex(field("/widget/backgroundColor"))?,
            panel: hex(field("/panel/backgroundColor"))?,
            widget_opacity: percent("/widget/opacity")?,
            panel_opacity: percent("/panel/opacity")?,
        })
    }

    fn tokens(self) -> Value {
        json!({
            "accent-r":(self.accent >> 16).to_string(),
            "accent-g":((self.accent >> 8) & 255).to_string(),
            "accent-b":(self.accent & 255).to_string(),
            "color-ty-accent":color(self.accent),
            "text-r":(self.text >> 16).to_string(),
            "text-g":((self.text >> 8) & 255).to_string(),
            "text-b":(self.text & 255).to_string(),
            "color-ty-widget-bg":rgba(self.widget, self.widget_opacity),
            "color-ty-bg-app":rgba(self.panel, self.panel_opacity)
        })
    }

    pub fn export(self) -> String {
        self.tokens().to_string()
    }

    /// Only import color values. Strings are never interpreted as CSS or scripts.
    pub fn import(self, input: &str) -> io::Result<Self> {
        if input.len() > 65_536 {
            return Err(invalid());
        }
        let value: Value = serde_json::from_str(input).map_err(|_| invalid())?;
        let known = self.tokens();
        let fields = value.as_object().ok_or_else(invalid)?;
        if fields.is_empty() || fields.keys().any(|key| known.get(key).is_none()) {
            return Err(invalid());
        }
        let triplet = |keys: [&str; 3]| -> io::Result<Option<u32>> {
            if keys.iter().all(|key| value.get(*key).is_none()) {
                return Ok(None);
            }
            rgb(keys.map(|key| value[key].as_str().unwrap_or_default())).map(Some)
        };
        let mut next = Self {
            mode: Mode::Custom,
            ..self
        };
        let accent = triplet(["accent-r", "accent-g", "accent-b"])?;
        if let Some(v) = value.get("color-ty-accent") {
            next.accent = hex(v)?;
            if accent.is_some_and(|rgb| rgb != next.accent) {
                return Err(invalid());
            }
        } else if let Some(v) = accent {
            next.accent = v;
        }
        if let Some(v) = triplet(["text-r", "text-g", "text-b"])? {
            next.text = v;
        }
        if let Some(v) = value.get("color-ty-widget-bg") {
            (next.widget, next.widget_opacity) = surface(v)?;
        }
        if let Some(v) = value.get("color-ty-bg-app") {
            (next.panel, next.panel_opacity) = surface(v)?;
        }
        Ok(next)
    }
}

impl Palette {
    /// Only consume the :root declaration format emitted by the CEP token
    /// writer. Do not apply stylesheets, load URLs, or parse arbitrary CSS.
    pub(super) fn import_css(self, bytes: &[u8]) -> io::Result<Option<Self>> {
        let css = std::str::from_utf8(bytes).map_err(|_| invalid())?.trim();
        if css.is_empty() {
            return Ok(None);
        }
        let declarations = css
            .strip_prefix(":root")
            .and_then(|s| s.trim().strip_prefix('{'))
            .and_then(|s| s.strip_suffix('}'))
            .ok_or_else(invalid)?;
        if declarations.contains(['{', '}']) {
            return Err(invalid());
        }
        let known = self.tokens();
        let mut colors = json!({});
        for declaration in declarations
            .split(';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let (key, value) = declaration
                .strip_prefix("--")
                .and_then(|s| s.split_once(':'))
                .ok_or_else(invalid)?;
            let key = key.trim();
            if key.is_empty() || value.trim().is_empty() || colors.get(key).is_some() {
                return Err(invalid());
            }
            if known.get(key).is_some() {
                colors[key] = json!(value.trim());
            }
        }
        if colors == json!({}) {
            return Ok(None);
        }
        self.import(&colors.to_string()).map(Some)
    }
}
