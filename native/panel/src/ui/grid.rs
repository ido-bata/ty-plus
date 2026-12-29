//! Use one CPUI control for the complete footprint of a saved placement.
//! The declaration order also determines keyboard focus traversal.
use super::navigation::labels::tr;
use cpui::{accesskit::Role, Bitmap, Font, Key, Response, Ui};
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
    Folders,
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

/// Painted behind the board cells. Implemented by the panel's saved workspace
/// background; defined here so this module stays self-contained for the test
/// crates that include it directly.
pub trait Backdrop {
    fn bitmap(&self, width: u32, height: u32, scale: f32, base: [u8; 3]) -> Option<Bitmap>;
}

pub struct View<'a> {
    pub board: &'a Board,
    pub panel: u8,
    pub query: &'a str,
    pub selected: Option<(&'a str, Rect)>,
    dragging: bool,
    dirty: bool,
    pub editing: bool,
    pub busy: bool,
    pub background: Option<&'a dyn Backdrop>,
}

struct Drag {
    id: String,
    start: (f32, f32),
    original: Rect,
    before: Option<(String, Rect)>,
    resize: bool,
}

impl Drag {
    fn snap(&self, pointer: (f32, f32), step: u32) -> Rect {
        let delta = |i: f32| (i / step as f32).round() as i64;
        let adjust = |v: u32, d: i64, min| {
            i64::from(v)
                .saturating_add(d)
                .clamp(min, i64::from(u32::MAX)) as u32
        };
        let dx = delta(pointer.0 - self.start.0);
        let dy = delta(pointer.1 - self.start.1);
        let mut rect = self.original;
        if self.resize {
            rect.width = adjust(rect.width, dx, 1);
            rect.height = adjust(rect.height, dy, 1);
        } else {
            rect.x = adjust(rect.x, dx, 0);
            rect.y = adjust(rect.y, dy, 0);
        }
        rect
    }
}

#[derive(Default)]
pub struct WidgetPicker {
    pub query: String,
    pub category: WidgetCategory,
    pub details: bool,
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum WidgetCategory {
    #[default]
    All,
    Layers,
    Board,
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
    pub(crate) widget_picker: Option<WidgetPicker>,
    drag: Option<Drag>,
    pub(crate) chosen: Option<FfxTile>,
    pub background: Option<Arc<dyn Backdrop>>,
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

    pub fn install(
        &mut self,
        next: Option<Arc<Board>>,
        files: &[FfxTile],
        background: Option<Arc<dyn Backdrop>>,
    ) {
        self.detaching = None;
        self.cancel_drag();
        if next.is_none() {
            self.widget_picker = None;
        }
        if !self.dirty() && !matches!((&self.board, &next), (Some(a), Some(b)) if Arc::ptr_eq(a, b))
        {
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
        self.background = background;
    }

    pub fn chosen(&self) -> Option<&FfxTile> {
        self.chosen
            .as_ref()
            .filter(|tile| !self.unlocked && tile.current())
    }

    pub fn cancel_draft(&mut self) {
        self.selected = None;
        self.detaching = None;
        self.drag = None;
    }

    pub fn dirty(&self) -> bool {
        self.selected.as_ref().is_some_and(|(id, draft)| {
            self.board.as_ref().is_none_or(|board| {
                !board
                    .cells()
                    .any(|(key, saved)| key == id && saved == *draft)
            })
        })
    }

    pub(super) fn cancel_drag(&mut self) {
        if let Some(drag) = self.drag.take() {
            self.selected = drag.before;
        }
    }

    pub(super) fn dragging(&self) -> bool {
        self.drag.is_some()
    }

    pub fn show<'a>(
        &mut self,
        ui: &mut Ui<'_>,
        panel: u8,
        busy: bool,
        animations: &[FfxTile],
        registrations: impl IntoIterator<Item = Registration<'a>>,
    ) -> Frame {
        if self.board.is_none() {
            return Frame::default();
        }
        if !self.unlocked || busy || ui.input().cancel {
            self.cancel_drag();
        }
        if self.unlocked && ui.input().keys.contains(&Key::Escape) {
            self.cancel_draft();
            self.widget_picker = None;
        }
        if let Some(drag) = self.drag.take() {
            let input = ui.input();
            if let Some((pointer, step)) = ui
                .pointer()
                .zip(
                    self.board
                        .as_ref()
                        .and_then(|board| board.grid().cell.checked_add(board.grid().gap)),
                )
                .filter(|_| input.down || input.released)
            {
                self.selected = Some((drag.id.clone(), drag.snap(pointer, step)));
                if !input.released {
                    self.drag = Some(drag);
                }
            } else {
                self.selected = drag.before;
            }
        }
        let board = self.board.as_deref().expect("board checked above");
        let selected = if self.unlocked {
            self.selected
                .as_ref()
                .map(|(id, rect)| (id.as_str(), *rect))
        } else {
            self.chosen()
                .map(|tile| (tile.placement_id.as_str(), tile.rect))
        };
        let mut frame = View {
            board,
            panel,
            query: &self.query,
            selected,
            dragging: self.dragging(),
            dirty: self.unlocked && self.dirty(),
            editing: self.unlocked,
            busy,
            background: self.background.as_deref(),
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
        if let Some(mut drag) = frame.drag.take() {
            drag.before = self.selected.take();
            self.selected = Some((drag.id.clone(), drag.original));
            self.detaching = None;
            self.drag = Some(drag);
            ui.waker().wake();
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
    drag: Option<Drag>,
}

struct Face<'a> {
    title: &'a str,
    caption: &'a str,
    revision: &'a str,
    item: Item,
    reason: Option<&'a str>,
}

fn widget<'a>(ui: &Ui<'_>, kind: &'a str) -> Face<'a> {
    let (title, item) = match kind {
        "align" => ("Align positions", Item::Align),
        "anchor-point" => ("Move anchors", Item::Anchor),
        "info" => ("Project and layer info", Item::Info),
        "easing" => ("Capture or paste easing", Item::Easing),
        "quick-actions" => ("Quick actions", Item::Quick),
        "search" => ("Search", Item::Search),
        "layout-lock" => ("Edit layout", Item::Lock),
        "directory-browser" => ("Browse registered folders", Item::Folders),
        _ => (kind, Item::Unavailable),
    };
    Face {
        title: if item == Item::Unavailable {
            title
        } else {
            tr(ui, title)
        },
        item,
        caption: tr(ui, "Widget"),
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

pub(super) fn draft_error(board: &Board, id: &str, area: Rect) -> Option<&'static str> {
    if !board.cells().any(|(key, _)| key == id) {
        return Some("This tile is no longer on the board.");
    }
    if bounds(area, board.grid()).is_none() {
        return Some("Position or size is out of range.");
    }
    let right = area.x + area.width;
    let bottom = area.y + area.height;
    board
        .cells()
        .any(|(other, r)| {
            other != id
                && r.x < right
                && r.y < bottom
                && area.x < r.x + r.width
                && area.y < r.y + r.height
        })
        .then_some("This position is occupied.")
}

fn outline(paint: &mut cpui::Painter<'_>, w: f32, h: f32, color: cpui::Color) {
    paint.rect(cpui::Rect::new(0., 0., w, 2.), color);
    paint.rect(cpui::Rect::new(0., h - 2., w, 2.), color);
    paint.rect(cpui::Rect::new(0., 0., 2., h), color);
    paint.rect(cpui::Rect::new(w - 2., 0., 2., h), color);
}

fn caption(
    ui: &mut Ui<'_>,
    face: &Face<'_>,
    size: cpui::Rect,
    selected: bool,
    radius: u32,
    editing: bool,
    disabled: bool,
) -> Response {
    let radius = (radius as f32).min(size.w.min(size.h) * 0.5);
    let theme = ui.theme();
    let label = format!("{} · {}", face.caption, face.title);
    let compact = match face.item {
        Item::Info => Some(("Layer", "Info")),
        Item::Align => Some(("Align", "Layers")),
        Item::Anchor => Some(("Move", "Anchor")),
        Item::Quick => Some(("Quick", "Tools")),
        Item::Search => Some(("Find", "Tiles")),
        Item::Lock => Some(("Edit", "Layout")),
        Item::Easing => Some(("Ease", "Keys")),
        Item::Folders => Some(("Browse", "Files")),
        _ => None,
    }
    .map(|(a, b)| (tr(ui, a), tr(ui, b)));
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
            let text = if disabled {
                theme.muted_foreground
            } else if accent {
                theme.accent_foreground
            } else {
                theme.secondary_foreground
            };
            let box_area = cpui::Rect::new(0., 0., size.w, size.h);
            paint.rounded(box_area, radius, background);
            if input.focused() {
                outline(
                    paint,
                    size.w,
                    size.h,
                    if accent {
                        theme.accent_foreground
                    } else {
                        theme.accent
                    },
                );
            }
            let code = match (face.item, face.caption) {
                (Item::Ffx(_), _) => "FX",
                (Item::Library(_), "Review") => "JS",
                (Item::Library(_), "Group") => "GR",
                (Item::Library(_), _) => "◆",
                (Item::Info, _) => "Info",
                (Item::Align | Item::Anchor, _) => "↔",
                (Item::Search, _) => "Find",
                (Item::Quick, _) => "Q",
                (Item::Lock, _) => "Edit",
                _ => "◇",
            };
            let (first, second) = if size.w < 80. {
                compact.unwrap_or((code, face.title))
            } else {
                (code, face.title)
            };
            let available = (size.w - 10.).max(0.);
            let compact_font = Font::ui(10.);
            let wrap = compact.is_none()
                && size.h >= 46.
                && size.w >= 44.
                && paint.measure(compact_font, second) > available;
            let split = if wrap {
                let end = second
                    .char_indices()
                    .find(|(i, ch)| {
                        paint.measure(compact_font, &second[..i + ch.len_utf8()]) > available
                    })
                    .map_or(second.len(), |(i, _)| i);
                second[..end]
                    .rfind(char::is_whitespace)
                    .filter(|i| {
                        *i > 0 && paint.measure(compact_font, &second[..*i]) >= available * 0.5
                    })
                    .unwrap_or(end)
            } else {
                second.len()
            };
            let lines = [
                (Font::ui(10.).bold(), first),
                (
                    if wrap {
                        compact_font
                    } else {
                        Font::ui(11.).bold()
                    },
                    &second[..split],
                ),
                (compact_font, second[split..].trim_start()),
            ];
            for (line, (font, title)) in lines.into_iter().enumerate() {
                if title.is_empty() {
                    continue;
                }
                let font = if size.w >= 44. && paint.measure(font, title) > available {
                    compact_font
                } else {
                    font
                };
                let mut end = title.len();
                if paint.measure(font, title) > available {
                    let space = available - paint.measure(font, "…");
                    end = title
                        .char_indices()
                        .find(|(i, ch)| paint.measure(font, &title[..i + ch.len_utf8()]) > space)
                        .map_or(title.len(), |(i, _)| i);
                }
                let suffix = if end < title.len() { "…" } else { "" };
                let top = if wrap {
                    (size.h - 40.) * 0.5 + line as f32 * 12.
                } else {
                    (size.h - 32.) * 0.5 + line as f32 * 14.
                };
                paint.text(
                    font,
                    (5., top),
                    format_args!("{}{suffix}", &title[..end]),
                    text,
                );
            }
            if editing && !disabled && size.w >= 12. && size.h >= 12. {
                for offset in [4., 8.] {
                    paint.line(
                        (size.w - offset - 2., size.h - 2.),
                        (size.w - 2., size.h - offset - 2.),
                        1.,
                        text,
                    );
                }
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
        let draft = self
            .selected
            .filter(|(id, _)| self.editing && self.board.cells().any(|(other, _)| other == *id));
        let invalid = draft.and_then(|(id, area)| draft_error(self.board, id, area));
        let moving = self.dragging;
        let mut right: f32 = 0.;
        let mut bottom: f32 = 0.;
        for (id, area) in self.board.cells() {
            let face = if let Some(kind) = widgets.get(id) {
                widget(ui, kind)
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
            let keep_draft = self.dirty && draft.is_some_and(|(key, _)| key == id);
            if !keep_draft && !face.title.to_lowercase().contains(&query) {
                continue;
            }
            let shown = draft
                .filter(|(key, _)| *key == id && invalid.is_none() && !moving)
                .map_or(area, |(_, candidate)| candidate);
            let Some(size) = bounds(shown, grid) else {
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
        if cells.is_empty() && !self.editing {
            if !query.is_empty() {
                ui.text("No matching tiles.").text_sm().muted().w_fill();
            }
            return frame;
        }
        let ghost = draft.and_then(|(_, rect)| bounds(rect, grid));
        if self.editing {
            if let Some(ghost) = ghost {
                right = right.max(ghost.right());
                bottom = bottom.max(ghost.bottom());
            }
            let step = grid.cell.saturating_add(grid.gap) as f32;
            right += step;
            bottom += step;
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
                        if let Some(data) = self.background {
                            let scale = ui.scale_factor();
                            let theme = ui.theme();
                            let base = [
                                (theme.background.r * 255.).round() as u8,
                                (theme.background.g * 255.).round() as u8,
                                (theme.background.b * 255.).round() as u8,
                            ];
                            let w = (right * scale).round().max(1.) as u32;
                            let h = (bottom * scale).round().max(1.) as u32;
                            if let Some(bitmap) = data.bitmap(w, h, scale, base) {
                                ui.image(&bitmap).size(right, bottom).self_start();
                            }
                        }
                        for (id, area, size, face) in cells {
                            let selected = self.selected.is_some_and(|(key, _)| key == id);
                            let disabled = self.busy
                                || (self.dirty && !selected)
                                || (!self.editing && face.reason.is_some());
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
                                            selected,
                                            grid.radius,
                                            self.editing,
                                            disabled,
                                        );
                                        let key = ui.key_pressed_on(&response, Key::Enter)
                                            || ui.key_pressed_on(&response, Key::Space);
                                        if !disabled
                                            && self.editing
                                            && !moving
                                            && ui.input().pressed
                                            && response.hovered()
                                        {
                                            if let Some(pointer) = ui.pointer() {
                                                let rect = response.rect();
                                                frame.drag = Some(Drag {
                                                    id: id.to_owned(),
                                                    start: pointer,
                                                    original: draft
                                                        .filter(|(key, _)| *key == id)
                                                        .map_or(area, |(_, candidate)| candidate),
                                                    before: None,
                                                    resize: pointer.0 >= rect.right() - 12.
                                                        && pointer.1 >= rect.bottom() - 12.,
                                                });
                                            }
                                        }
                                        if !disabled
                                            && ((key && !self.dirty)
                                                || (!self.editing && response.clicked()))
                                        {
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
                        if let Some(ghost) = ghost.filter(|_| moving || invalid.is_some()) {
                            let theme = ui.theme();
                            let color = if invalid.is_some() {
                                theme.danger
                            } else {
                                theme.accent
                            };
                            ui.stack()
                                .size(ghost.w, ghost.h)
                                .offset(ghost.x, ghost.y)
                                .self_start()
                                .justify_self_start()
                                .children(|ui| {
                                    ui.canvas(ghost.w, ghost.h)
                                        .paint(|p| outline(p, ghost.w, ghost.h, color));
                                });
                        }
                    });
                });
        });
        if let Some(error) = invalid {
            ui.text(error).text_sm().w_fill();
        } else if moving {
            ui.text("Draft position · release to review.")
                .text_sm()
                .muted()
                .w_fill();
        }
        for (title, reason) in notes {
            ui.text(format!("{title} · {reason}")).w_fill();
        }
        frame
    }
}
