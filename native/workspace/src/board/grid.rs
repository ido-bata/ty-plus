//! Read the grid as a unit, as in management/workspace/grid-settings.ts.
use crate::files;
use serde_json::Value;
use std::{io, path::Path};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Grid {
    pub cell: u32,
    pub gap: u32,
    pub radius: u32,
}

impl Default for Grid {
    fn default() -> Self {
        Self {
            cell: 48,
            gap: 4,
            radius: 2,
        }
    }
}

fn pixels(value: &Value) -> Option<u32> {
    let n = match value.as_str() {
        Some(raw) => raw.trim().parse::<f64>().ok()?,
        None => value.as_f64()?,
    };
    let rounded = (n + 0.5).floor();
    (0.0..=f64::from(u32::MAX))
        .contains(&rounded)
        .then_some(rounded as u32)
}

impl Grid {
    fn parse(grid: &Value) -> Option<Self> {
        let cell = pixels(&grid["cellSize"])?;
        (cell > 0).then_some(Self {
            cell,
            gap: pixels(&grid["gap"])?,
            radius: pixels(&grid["radius"])?,
        })
    }

    pub(super) fn read(root: &Path) -> io::Result<Self> {
        match files::document(root, "settings/app.json") {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            result => Ok(Self::parse(&result?["workspace"]["grid"]).unwrap_or_default()),
        }
    }
}

#[test]
fn grid_requires_all_three_metrics_and_rounds_numeric_strings() {
    use serde_json::json;
    assert_eq!(
        Grid::parse(&json!({"cellSize":" 79.5 ","gap":"6","radius":0})),
        Some(Grid {
            cell: 80,
            gap: 6,
            radius: 0
        })
    );
    for invalid in [
        json!({"cellSize":40,"gap":1}),
        json!({"cellSize":0,"gap":2,"radius":1}),
        json!({"cellSize":"NaN","gap":0,"radius":1}),
        json!({"cellSize":64,"gap":-1,"radius":1}),
    ] {
        assert_eq!(Grid::parse(&invalid), None);
    }
}
