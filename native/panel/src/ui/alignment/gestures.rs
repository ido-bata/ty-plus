//! A stroke selects an option. Only the existing review button can submit a plan.
use super::{tr, Mode, Parameters};
use cpui::{Key, Rect, Sizing, Ui};
use ty_plus_tiles::preferences::Preferences;

#[derive(Clone, Copy, PartialEq)]
enum Direction {
    Left,
    Right,
    Up,
    Down,
}

impl Direction {
    fn horizontal(self) -> bool {
        matches!(self, Self::Left | Self::Right)
    }

    fn offset(self) -> i8 {
        match self {
            Self::Left => -1,
            Self::Right => 1,
            Self::Up => -3,
            Self::Down => 3,
        }
    }
}

type Point = (f32, f32);

struct Stroke {
    area: Rect,
    mode: Mode,
    start: Point,
    last: Point,
    corner: Option<Point>,
    first: Option<Direction>,
    second: Option<Direction>,
}

impl Stroke {
    fn extend(&mut self, (x, y): Point) -> bool {
        let (dx, dy) = (x - self.last.0, y - self.last.1);
        if dx.hypot(dy) < 25. {
            return true;
        }
        let step = if dx.abs() >= dy.abs() {
            if dx < 0. {
                Direction::Left
            } else {
                Direction::Right
            }
        } else if dy < 0. {
            Direction::Up
        } else {
            Direction::Down
        };
        if self.first.is_none() {
            self.first = Some(step);
        } else if self.second.or(self.first) != Some(step) {
            if self.second.is_some() {
                return false;
            }
            self.second = Some(step);
            self.corner = Some(self.last);
        }
        self.last = (x, y);
        true
    }

    fn finish(&self, end: Point, next: &mut Parameters) {
        if (end.0 - self.start.0).hypot(end.1 - self.start.1) < 5. {
            return;
        }
        let Some(first) = self.first else {
            return;
        };
        match self.mode {
            Mode::Anchor => {
                next.anchor =
                    (4 + first.offset() + self.second.map_or(0, Direction::offset)) as usize;
            }
            Mode::Position => {
                next.direction = match (first, self.second) {
                    (direction, Some(turn)) if direction.horizontal() != turn.horizontal() => {
                        if direction.horizontal() {
                            6
                        } else {
                            7
                        }
                    }
                    (direction, Some(_)) => {
                        if direction.horizontal() {
                            1
                        } else {
                            4
                        }
                    }
                    (Direction::Left, None) => 0,
                    (Direction::Right, None) => 2,
                    (Direction::Up, None) => 3,
                    (Direction::Down, None) => 5,
                };
            }
            Mode::Time => (),
        }
    }
}

#[derive(Default)]
pub struct Pad {
    stroke: Option<Stroke>,
}

impl Pad {
    pub fn reset(&mut self) {
        self.stroke = None;
    }

    pub fn ui(
        &mut self,
        ui: &mut Ui<'_>,
        mode: Mode,
        settings: Option<Preferences>,
        next: &mut Parameters,
    ) -> Option<Rect> {
        if !settings.is_some_and(|settings| match mode {
            Mode::Anchor => settings.anchor_point,
            Mode::Position => settings.alignment,
            Mode::Time => false,
        }) {
            self.reset();
            return None;
        }
        let label = tr(
            ui,
            if mode == Mode::Anchor {
                "Drag to a side. Turn for a corner or reverse for center."
            } else {
                "Drag to align. Reverse for center or turn to distribute."
            },
        );
        ui.text(tr(
            ui,
            if mode == Mode::Anchor {
                "Drag · Turn for corners"
            } else {
                "Drag · Turn to distribute"
            },
        ))
        .w_fill();
        let pointer = ui.pointer();
        let theme = ui.theme();
        let response = ui
            .canvas(Sizing::FILL, 84.)
            .aria_label(label)
            .rounded(6.)
            .paint(|paint| {
                let (w, h) = paint.size();
                paint.rounded(Rect::new(0., 0., w, h), 6., theme.secondary);
                for x in [w * 0.5 - 32., w * 0.5, w * 0.5 + 32.] {
                    for y in [12., h * 0.5, h - 12.] {
                        paint.circle((x, y), 2.5, 2., theme.secondary_foreground);
                    }
                }
                if let (Some(stroke), Some(pointer)) = (&self.stroke, pointer) {
                    let local = |(x, y): Point| (x - stroke.area.x, y - stroke.area.y);
                    let mut point = local(stroke.start);
                    if let Some(corner) = stroke.corner {
                        paint.line(point, local(corner), 2., theme.accent);
                        point = local(corner);
                    }
                    paint.line(point, local(pointer), 2., theme.accent);
                    paint.circle(local(pointer), 4., 3., theme.accent);
                }
            });
        ui.tooltip(&response, label);
        let area = response.rect();
        let input = ui.input();
        let inside = pointer.filter(|(x, y)| {
            *x >= area.x && *y >= area.y && *x < area.right() && *y < area.bottom()
        });
        let Some(point) = inside.filter(|_| {
            !input.cancel
                && !input.command
                && !input.shift
                && !input.secondary
                && !input.touch_scroll
                && input.scroll == 0.
                && !ui.key_pressed(Key::Escape)
        }) else {
            self.reset();
            return Some(area);
        };
        if input.pressed {
            self.stroke = response.pressed().then_some(Stroke {
                area,
                mode,
                start: point,
                last: point,
                corner: None,
                first: None,
                second: None,
            });
        }
        if let Some(mut stroke) = self.stroke.take() {
            if area == stroke.area && mode == stroke.mode && stroke.extend(point) {
                if input.released {
                    stroke.finish(point, next);
                    ui.waker().wake();
                } else if input.down {
                    self.stroke = Some(stroke);
                }
            }
        }
        Some(area)
    }
}
