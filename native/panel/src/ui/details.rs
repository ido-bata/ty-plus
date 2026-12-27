//! Read-only project and layer information. Preserve fractional frame boundaries.
pub struct Layer {
    pub index: i32,
    pub id: u32,
    pub name: String,
    pub start: f64,
    pub duration: f64,
    pub locked: bool,
}

pub struct Composition {
    pub project: String,
    pub name: String,
    pub id: u32,
    pub dimensions: (i32, i32),
    pub fps: f64,
    pub seconds: f64,
    pub count: i32,
    pub selected: Vec<Layer>,
}

impl Composition {
    pub fn summary(mut self) -> Result<String, &'static str> {
        let (width, height) = self.dimensions;
        let fps = self.fps;
        let total = self.seconds * fps;
        if !fps.is_finite()
            || fps <= 0.
            || !total.is_finite()
            || total <= 0.
            || width <= 0
            || height <= 0
            || self.count < 0
        {
            return Err("Cannot verify composition dimensions or timing.");
        }
        let mut lines = vec![
            self.project,
            format!("{} · Comp ID {}", self.name, self.id),
            format!("{width} × {height} · {fps:.3} fps"),
            format!(
                "{:.3} s · {total:.2} f · {} layers",
                self.seconds, self.count
            ),
        ];
        self.selected.sort_by_key(|layer| layer.index);
        let mut previous = None;
        for layer in self.selected {
            let start = layer.start * fps;
            let end = (layer.start + layer.duration) * fps;
            if !(0..self.count).contains(&layer.index)
                || previous == Some(layer.index)
                || !start.is_finite()
                || !end.is_finite()
                || end < start
            {
                return Err("Cannot verify all selected layer times. Refresh the selection.");
            }
            previous = Some(layer.index);
            let locked = if layer.locked { " · Locked" } else { "" };
            lines.push(format!(
                "#{} · {} · ID {}{locked}\nIN {start:.2} f · OUT {end:.2} f",
                layer.index + 1,
                layer.name,
                layer.id
            ));
        }
        Ok(lines.join("\n"))
    }
}
