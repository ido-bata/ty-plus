//! Native workspace operations. No AE handles or host undo groups.
#[cfg(windows)]
pub use generation::authenticode;
pub use pack::assets;
pub mod background;
pub mod board;
mod catalog;
pub mod recovery;
pub use catalog::downloads;
mod files;
pub mod generation;
pub mod layout;
pub mod library;
mod lock;
pub mod migration;
pub mod pack;
pub mod preferences;
pub mod presets;
pub mod subscription;
pub use files::{file as checked_file, publish as publish_directory};
use serde_json::Value;

/// Reflow filtered results without changing saved placement or catalog order.
/// Return the record index, never the index within the filtered view.
pub fn tiles(
    records: &[Value],
    query: &str,
    kind: Option<&str>,
    width: u32,
    minimum: u32,
) -> Vec<Tile> {
    if width == 0 {
        return Vec::new();
    }
    let columns = (width / minimum.max(1)).max(1);
    let tile_width = width / columns;
    let needle = query.trim().to_lowercase();
    records
        .iter()
        .enumerate()
        .filter(|(_, row)| {
            kind.is_none_or(|k| row["type"] == k)
                && row["title"]
                    .as_str()
                    .unwrap_or_default()
                    .to_lowercase()
                    .contains(&needle)
        })
        .enumerate()
        .map(|(position, (index, _))| Tile {
            index,
            x: (position as u32 % columns) * tile_width,
            row: position / columns as usize,
            width: tile_width,
        })
        .collect()
}

#[derive(Debug)]
pub struct Tile {
    pub index: usize,
    pub x: u32,
    pub width: u32,
    pub row: usize,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn filtered_tiles_preserve_targets_and_fit_panel() {
        let mut data = vec![json!({"title":"長い日本語名".repeat(20),"type":"preset"}); 25];
        data[0] = json!({"title":"Other","type":"script"});
        for width in [240, 360, 600] {
            for minimum in [92, 184, 720] {
                let result = tiles(&data, "日本語", Some("preset"), width, minimum);
                assert_eq!(result.len(), 24);
                for (i, t) in result.iter().enumerate() {
                    assert_eq!(t.index, i + 1);
                    assert!(t.x + t.width <= width);
                    if i > 0 {
                        let prev = &result[i - 1];
                        assert!(prev.row < t.row || prev.x + prev.width <= t.x);
                    }
                }
                assert_eq!(tiles(&data, "", None, width, minimum).len(), 25);
                assert!(tiles(&data, "missing", None, width, minimum).is_empty());
            }
        }
    }
}
