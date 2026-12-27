//! Shared CPUI controls for the three distinct alignment tools.
#[path = "gestures.rs"]
mod gestures;
use super::navigation::labels::tr;
use cpui::{Response, Ui};
pub use gestures::Pad;
use ty_plus_operations::spatial::{Arrangement, Axis, Edge, Operation, Point, Reference};

#[derive(Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Mode {
    #[default]
    Time,
    Position,
    Anchor,
}

pub fn tabs(ui: &mut Ui<'_>, mode: &mut Mode) -> [Response; 3] {
    ui.row().w_fill().gap(4).children(|ui| {
        [
            (Mode::Time, "Time"),
            (Mode::Position, "Position"),
            (Mode::Anchor, "Anchor"),
        ]
        .map(|(tab, title)| {
            let button = ui.button(tr(ui, title)).small().w_fill();
            let button = if tab == *mode {
                button.primary()
            } else {
                button
            };
            let response = button.response();
            if response.clicked() {
                *mode = tab;
            }
            response
        })
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Parameters {
    align_to_comp: bool,
    anchor_to_comp: bool,
    direction: usize,
    anchor: usize,
}

impl Default for Parameters {
    fn default() -> Self {
        Self {
            align_to_comp: false,
            anchor_to_comp: false,
            direction: 0,
            anchor: 4,
        }
    }
}

fn option(ui: &mut Ui<'_>, index: usize, selected: &mut usize, title: &str) -> Response {
    let button = ui.button(tr(ui, title)).small().w_fill();
    let button = if index == *selected {
        button.primary()
    } else {
        button
    };
    let response = button.response();
    if response.clicked() {
        *selected = index;
    }
    response
}

impl Parameters {
    pub fn operation(self, mode: Mode) -> Option<Operation> {
        let reference = |comp| {
            if comp {
                Reference::Composition
            } else {
                Reference::Selection
            }
        };
        let edges = [Edge::Start, Edge::Middle, Edge::End];
        match mode {
            Mode::Time => None,
            Mode::Anchor => Some(Operation::Anchor(
                [edges[self.anchor % 3], edges[self.anchor / 3]],
                reference(self.anchor_to_comp),
            )),
            Mode::Position if self.direction < 6 => Some(Operation::Align(
                if self.direction < 3 {
                    Axis::Horizontal
                } else {
                    Axis::Vertical
                },
                edges[self.direction % 3],
                reference(self.align_to_comp),
            )),
            Mode::Position => Some(Operation::Distribute(if self.direction == 6 {
                Axis::Horizontal
            } else {
                Axis::Vertical
            })),
        }
    }

    pub fn controls(&mut self, ui: &mut Ui<'_>, mode: Mode) -> Vec<Response> {
        let mut responses = Vec::new();
        let (labels, selected): (&[&str], &mut usize) = match mode {
            Mode::Time => return responses,
            Mode::Position => (
                &[
                    "Left", "Mid X", "Right", "Top", "Mid Y", "Bottom", "Space X", "Space Y",
                ],
                &mut self.direction,
            ),
            Mode::Anchor => (
                &["NW", "N", "NE", "W", "Center", "E", "SW", "S", "SE"],
                &mut self.anchor,
            ),
        };
        for (row, titles) in labels.chunks(3).enumerate() {
            ui.row().w_fill().gap(4).children(|ui| {
                for (column, &title) in titles.iter().enumerate() {
                    responses.push(option(ui, row * 3 + column, selected, title));
                }
            });
        }
        if mode == Mode::Position && self.direction >= 6 {
            ui.text(tr(
                ui,
                "Space centers evenly between the two outer centers.",
            ))
            .w_fill();
        } else {
            let use_comp = if mode == Mode::Anchor {
                &mut self.anchor_to_comp
            } else {
                &mut self.align_to_comp
            };
            responses.push(
                ui.checkbox(use_comp, tr(ui, "Use composition bounds"))
                    .response(),
            );
            ui.text(tr(
                ui,
                match (mode, *use_comp) {
                    (Mode::Anchor, true) => {
                        "Place each anchor on the same composition point. Keep the image fixed."
                    }
                    (Mode::Anchor, false) => {
                        "Use each source rectangle. Adjust position to keep the image fixed."
                    }
                    (_, true) => "Align to the composition.",
                    _ => "Align to the bounds of the selection.",
                },
            ))
            .w_fill();
        }
        responses
    }
}

fn point([x, y]: Point) -> String {
    let number = |n: f64| {
        if (n * 1000.).fract() == 0. {
            format!("{n:.3}")
        } else {
            format!("{n:.6}")
        }
    };
    format!("({}, {})", number(x), number(y))
}

fn direction(axis: Axis, edge: Edge) -> &'static str {
    match (axis, edge) {
        (Axis::Horizontal, Edge::Start) => "left",
        (Axis::Horizontal, Edge::Middle) => "horizontal center",
        (Axis::Horizontal, Edge::End) => "right",
        (Axis::Vertical, Edge::Start) => "top",
        (Axis::Vertical, Edge::Middle) => "vertical center",
        (Axis::Vertical, Edge::End) => "bottom",
    }
}

fn caption(ui: &Ui<'_>, operation: Operation) -> String {
    match operation {
        Operation::Align(axis, edge, reference) => {
            let area = if reference == Reference::Composition {
                "composition"
            } else {
                "selection"
            };
            if ui.locale() == cpui::Locale::ja() {
                format!("{} · {}", tr(ui, area), tr(ui, direction(axis, edge)))
            } else {
                format!("Align to the {} of the {area}", direction(axis, edge))
            }
        }
        Operation::Anchor([x, y], reference) => {
            let area = if reference == Reference::Composition {
                "Composition"
            } else {
                "Each source"
            };
            format!(
                "{} · {} · {}",
                tr(ui, area),
                tr(ui, direction(Axis::Horizontal, x)),
                tr(ui, direction(Axis::Vertical, y))
            )
        }
        Operation::Distribute(Axis::Horizontal) => "Space horizontal centers".into(),
        Operation::Distribute(Axis::Vertical) => "Space vertical centers".into(),
    }
}

pub fn summary(ui: &Ui<'_>, plan: &Arrangement) -> Vec<String> {
    let mut rows = vec![format!(
        "{} {} · {:.3} s · {} {}",
        tr(ui, "Comp ID"),
        plan.target.comp.id,
        plan.changes.time,
        plan.changes.edits.len(),
        tr(ui, "selected"),
    )];
    for edit in &plan.changes.edits {
        let (before, after) = (edit.before, edit.after);
        let index = u64::from(before.index) + 1;
        if before == after {
            rows.push(format!(
                "{} {index} · {}",
                tr(ui, "Layer"),
                tr(ui, "No change")
            ));
            continue;
        }
        rows.push(format!("{} {index} · ID {}", tr(ui, "Layer"), before.id));
        if before.anchor != after.anchor {
            rows.push(format!(
                "{} {} → {}",
                tr(ui, "Anchor"),
                point(before.anchor.xy),
                point(after.anchor.xy)
            ));
        }
        if before.position != after.position {
            rows.push(format!(
                "{} {} → {}",
                tr(ui, "Position"),
                point(before.position.xy),
                point(after.position.xy)
            ));
        }
    }
    rows.push(caption(ui, plan.definition));
    rows.push("One Undo · Applies for the whole layer. Bounds exclude effects.".into());
    rows
}

pub fn review(ui: &mut Ui<'_>, plan: &Arrangement, generation: u64, busy: bool) -> Response {
    for line in summary(ui, plan) {
        ui.text(tr(ui, &line)).w_fill();
    }
    let action = match plan.definition {
        Operation::Anchor(..) => "Apply anchors",
        Operation::Align(..) => "Align positions",
        Operation::Distribute(_) => "Distribute centers",
    };
    ui.key(generation, |ui| {
        ui.button(tr(ui, action))
            .primary()
            .w_fill()
            .disabled(busy)
            .response()
    })
}
