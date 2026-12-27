//! Use one CPUI control for the complete footprint of a saved placement.
//! The declaration order also determines keyboard focus traversal.
use cpui::{accesskit::Role, Font, Key, Response, Ui};
use std::{collections::BTreeMap, sync::Arc};
use ty_plus_tiles::{
    workspace::{Board, Grid, Rect},
    FfxTile,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Item {
    Ffx(usize),
    Library(usize),
    Recipe(usize),
    Align,
    Anchor,
    Info,
    Easing,
    Quick,
    Search,
    Lock,
    Unavailable,
}

pub struct Registration<'a> {
    pub id: &'a str,
    pub placement: Option<&'a str>,
    pub revision: &'a str,
    pub title: &'a str,
    pub kind: &'a str,
    pub item: Item,
    pub reason: Option<&'a str>,
}

impl<'a> Registration<'a> {
    pub fn operation((index, recipe): (usize, &'a ty_plus_tiles::library::Recipe)) -> Option<Self> {
        if !recipe.visible() {
            return None;
        }
        let (id, revision) = recipe.identity();
        Some(Self {
            id,
            placement: Some(recipe.placement_id()?),
            revision,
            title: recipe.title(),
            kind: match recipe.kind() {
                "motion" => "Fade",
                "easing" => "Easing",
                kind => kind,
            },
            item: Item::Recipe(index),
            reason: recipe
                .parameters()
                .is_err()
                .then_some("Unsupported settings. Review this operation in Library."),
        })
    }
}

pub struct View<'a> {
    pub board: &'a Board,
    pub panel: u8,
    pub query: &'a str,
    pub selected: Option<&'a str>,
    pub editing: bool,
    pub busy: bool,
}

/// Search, a draft rectangle and a selected animation belong to one panel.
#[derive(Default)]
pub struct Tab {
    pub query: String,
    pub selected: Option<(String, Rect)>,
    pub unlocked: bool,
    pub board: Option<Arc<Board>>,
    pub focus_search: bool,
    pub(crate) detaching: Option<String>,
    pub(crate) chosen: Option<FfxTile>,
}

impl Tab {
    pub fn resume(previous: Option<Arc<Board>>, next: Option<Board>) -> Option<Arc<Board>> {
        let next = next?;
        Some(
            previous
                .filter(|board| board.same_source(&next) && board.same_snapshot(&next))
                .unwrap_or_else(|| Arc::new(next)),
        )
    }

    pub fn install(&mut self, next: Option<Arc<Board>>, files: &[FfxTile]) {
        self.detaching = None;
        if !matches!((&self.board, &next), (Some(a), Some(b)) if Arc::ptr_eq(a, b)) {
            self.selected = self.selected.as_ref().and_then(|(id, _)| {
                next.as_ref()?
                    .cells()
                    .find(|(k, _)| *k == id.as_str())
                    .map(|(_, rect)| (id.clone(), rect))
            });
        }
        if self
            .chosen
            .as_ref()
            .is_some_and(|tile| !files.contains(tile))
        {
            self.chosen = None;
        }
        self.board = next;
    }

    pub fn chosen(&self) -> Option<&FfxTile> {
        self.chosen
            .as_ref()
            .filter(|tile| !self.unlocked && tile.current())
    }

    pub fn show<'a>(
        &mut self,
        ui: &mut Ui<'_>,
        panel: u8,
        busy: bool,
        animations: &[FfxTile],
        registrations: impl IntoIterator<Item = Registration<'a>>,
    ) -> Frame {
        let Some(board) = self.board.as_deref() else {
            ui.text("Open Library to place a preset on this panel.")
                .w_fill();
            return Frame::default();
        };
        let selected = if self.unlocked {
            self.selected.as_ref().map(|(id, _)| id.as_str())
        } else {
            self.chosen().map(|tile| tile.placement_id.as_str())
        };
        let mut frame = View {
            board,
            panel,
            query: &self.query,
            selected,
            editing: self.unlocked,
            busy,
        }
        .show(ui, animations, registrations);
        if let Some(tile) = &self.chosen {
            if !frame
                .hits
                .iter()
                .any(|hit| matches!(hit.item, Item::Ffx(_)) && hit.placement == tile.placement_id)
            {
                self.chosen = None;
            }
        }
        if frame.intent.is_some() || frame.hits.iter().any(|hit| hit.response.clicked()) {
            ui.waker().wake();
        }
        match frame.intent.take() {
            Some(Intent::Edit(id, area)) => {
                self.detaching = None;
                self.selected = Some((id, area));
            }
            Some(Intent::Choose(index)) => self.chosen = animations.get(index).cloned(),
            Some(Intent::Open(Item::Search)) => self.focus_search = true,
            Some(Intent::Open(Item::Lock)) => self.unlocked = true,
            event => frame.intent = event,
        }
        frame
    }
}

pub struct Hit {
    pub placement: String,
    pub item: Item,
    pub response: Response,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Intent {
    Edit(String, Rect),
    Choose(usize),
    Apply(usize),
    Open(Item),
}

#[derive(Default)]
pub struct Frame {
    pub hits: Vec<Hit>,
    pub intent: Option<Intent>,
}

struct Face<'a> {
    title: &'a str,
    caption: &'a str,
    revision: &'a str,
    item: Item,
    reason: Option<&'a str>,
}

fn widget(kind: &str) -> Face<'_> {
    let (title, item) = match kind {
        "align" => ("Align positions", Item::Align),
        "anchor-point" => ("Move anchors", Item::Anchor),
        "info" => ("Project and layer info", Item::Info),
        "easing" => ("Capture or paste easing", Item::Easing),
        "quick-actions" => ("Quick actions", Item::Quick),
        "search" => ("Search", Item::Search),
        "layout-lock" => ("Edit layout", Item::Lock),
        _ => (kind, Item::Unavailable),
    };
    Face {
        title,
        item,
        caption: "Widget",
        revision: kind,
        reason: (item == Item::Unavailable).then_some("Not available in this version."),
    }
}

// Keep positions independent of search, the content's right edge and the
// current selection. Wider workspaces pan inside the dock without reflowing.
fn bounds(area: Rect, grid: Grid) -> Option<cpui::Rect> {
    let step = grid.cell.checked_add(grid.gap)?;
    let right = area.x.checked_add(area.width)?.checked_mul(step)?;
    let bottom = area.y.checked_add(area.height)?.checked_mul(step)?;
    // f32 can represent each integer pixel up to 2^24, including at 2x.
    if area.width == 0 || area.height == 0 || right.max(bottom) >= 1 << 23 {
        return None;
    }
    Some(cpui::Rect::new(
        (area.x * step) as f32,
        (area.y * step) as f32,
        (area.width * step) as f32 - grid.gap as f32,
        (area.height * step) as f32 - grid.gap as f32,
    ))
}

fn caption(
    ui: &mut Ui<'_>,
    face: &Face<'_>,
    size: cpui::Rect,
    selected: bool,
    radius: u32,
) -> Response {
    let radius = (radius as f32).min(size.w.min(size.h) * 0.5);
    let theme = ui.theme();
    let label = format!("{} · {}", face.caption, face.title);
    let response = ui
        .canvas(size.w, size.h)
        .keys(&[Key::Enter, Key::Space])
        .aria_role(Role::Button)
        .aria_label(&label)
        .rounded(radius)
        .paint(|paint| {
            let input = paint.response();
            let accent = selected || input.pressed();
            let background = if accent {
                theme.accent
            } else if input.hovered() {
                theme.border_strong
            } else {
                theme.secondary
            };
            let text = if accent {
                theme.accent_foreground
            } else {
                theme.secondary_foreground
            };
            let box_area = cpui::Rect::new(0., 0., size.w, size.h);
            paint.rounded(box_area, radius, background);
            let lines = [
                (Font::ui(11.), face.caption),
                (Font::ui(13.).bold(), face.title),
            ];
            for (line, (font, title)) in lines.into_iter().enumerate() {
                let available = size.w - 12.;
                let mut end = title.len();
                if paint.measure(font, title) > available {
                    let space = available - paint.measure(font, "…");
                    end = title
                        .char_indices()
                        .find(|(i, ch)| paint.measure(font, &title[..i + ch.len_utf8()]) > space)
                        .map_or(title.len(), |(i, _)| i);
                }
                let suffix = if end < title.len() { "…" } else { "" };
                let top = (size.h - 32.) * 0.5 + line as f32 * 14.;
                paint.text(
                    font,
                    (6., top),
                    format_args!("{}{suffix}", &title[..end]),
                    text,
                );
            }
        });
    ui.tooltip(&response, face.reason.unwrap_or(&label));
    response
}

impl View<'_> {
    pub fn show<'a>(
        &self,
        ui: &mut Ui<'_>,
        animations: &[FfxTile],
        registrations: impl IntoIterator<Item = Registration<'a>>,
    ) -> Frame {
        let grid = self.board.grid();
        let widgets: BTreeMap<_, _> = self.board.widgets().into_iter().collect();
        let files: BTreeMap<_, _> = animations
            .iter()
            .enumerate()
            .filter(|(_, tile)| tile.panel == self.panel && tile.current())
            .map(|(i, tile)| (tile.placement_id.as_str(), (i, tile)))
            .collect();
        let entries: BTreeMap<_, _> = registrations
            .into_iter()
            .map(|p| ((p.id, p.placement), p))
            .collect();
        let query = self.query.trim().to_lowercase();
        let mut cells = Vec::new();
        let mut right = 0.;
        let mut bottom = 0.;
        for (id, area) in self.board.cells() {
            let face = if let Some(kind) = widgets.get(id) {
                widget(kind)
            } else if let Some(&(index, tile)) = files.get(id) {
                if self.board.registration(id) != Some(tile.preset_id.as_str()) || tile.rect != area
                {
                    continue;
                }
                Face {
                    title: &tile.title,
                    revision: &tile.revision,
                    caption: "Animation",
                    item: Item::Ffx(index),
                    reason: tile.unavailable.as_deref(),
                }
            } else if let Some(entry) = self.board.registration(id).and_then(|k| {
                entries
                    .get(&(k, Some(id)))
                    .or_else(|| entries.get(&(k, None)))
            }) {
                Face {
                    title: entry.title,
                    caption: entry.kind,
                    revision: entry.revision,
                    item: entry.item,
                    reason: entry.reason,
                }
            } else {
                continue;
            };
            if !face.title.to_lowercase().contains(&query) {
                continue;
            }
            let Some(size) = bounds(area, grid) else {
                ui.text("Coordinates out of range. Edit this layout to repair it.")
                    .w_fill();
                return Frame::default();
            };
            if cells
                .iter()
                .any(|(_, _, other, _): &(_, _, cpui::Rect, _)| {
                    size.x < other.right()
                        && other.x < size.right()
                        && size.y < other.bottom()
                        && other.y < size.bottom()
                })
            {
                ui.text("Tiles overlap. Edit their positions before activation.")
                    .w_fill();
                return Frame::default();
            }
            right = size.right().max(right);
            bottom = size.bottom().max(bottom);
            cells.push((id, area, size, face));
        }
        cells.sort_unstable_by_key(|&(id, area, _, _)| (area.y, area.x, id));
        let mut frame = Frame::default();
        if cells.is_empty() {
            ui.text(if query.is_empty() {
                "Open Library to place a preset on this panel."
            } else {
                "No matching tiles."
            })
            .w_fill();
            return frame;
        }
        let notes: Vec<_> = cells
            .iter()
            .filter_map(|(_, _, _, face)| Some((face.title, face.reason?)))
            .collect();
        ui.key(("grid", self.panel, grid), |ui| {
            ui.scroll()
                .flex_row()
                .w_fill()
                .h(bottom + 12.)
                .children(|ui| {
                    ui.stack().size(right, bottom).self_start().children(|ui| {
                        for (id, area, size, face) in cells {
                            let disabled = self.busy || (!self.editing && face.reason.is_some());
                            let identity = (
                                id,
                                face.revision,
                                area.x,
                                area.y,
                                area.width,
                                area.height,
                                self.editing,
                            );
                            ui.key(identity, |ui| {
                                ui.stack()
                                    .size(size.w, size.h)
                                    .offset(size.x, size.y)
                                    .self_start()
                                    .justify_self_start()
                                    .disabled(disabled)
                                    .children(|ui| {
                                        let response = caption(
                                            ui,
                                            &face,
                                            size,
                                            self.selected == Some(id),
                                            grid.radius,
                                        );
                                        let key = ui.key_pressed_on(&response, Key::Enter)
                                            || ui.key_pressed_on(&response, Key::Space);
                                        if !disabled && (response.clicked() || key) {
                                            frame.intent = Some(if self.editing {
                                                Intent::Edit(id.to_owned(), area)
                                            } else if let Item::Ffx(index) = face.item {
                                                if response.double_clicked() {
                                                    Intent::Apply(index)
                                                } else {
                                                    Intent::Choose(index)
                                                }
                                            } else {
                                                Intent::Open(face.item)
                                            });
                                        }
                                        frame.hits.push(Hit {
                                            placement: id.to_owned(),
                                            item: face.item,
                                            response,
                                        });
                                    });
                            });
                        }
                    });
                });
        });
        for (title, reason) in notes {
            ui.text(format!("{title} · {reason}")).w_fill();
        }
        frame
    }
}
