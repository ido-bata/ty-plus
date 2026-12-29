//! Use the same library, board, editors and Quick surface as the dock.
use super::Dock;
use std::{path::Path, time::Instant};
use ty_plus_operations::{easing::Curve, motion::Motion, Definition};
use ty_plus_tiles::{
    library::{self, Entry},
    workspace::{Board, Rect},
};

fn registered(root: &Path, name: &str) -> Entry {
    let mut items = library::entries(root)
        .unwrap()
        .into_iter()
        .filter(|entry| entry.title == name);
    let item = items.next().unwrap();
    assert!(items.next().is_none());
    item
}

fn cells(root: &Path, panel: u8, registration: &str) -> Vec<(String, Rect)> {
    let board = Board::read(root, panel).unwrap().unwrap();
    let mut result = board
        .cells()
        .filter(|(id, _)| board.registration(id) == Some(registration))
        .map(|(id, rect)| (id.to_owned(), rect))
        .collect::<Vec<_>>();
    result.sort_by_key(|(_, rect)| (rect.y, rect.x));
    result
}

impl Dock {
    fn register_operation(&mut self, root: &Path, title: &str, action: &str) -> Entry {
        self.press("New");
        self.press("Operation");
        self.enter("Title", title);
        self.press(action);
        let item = registered(root, title);
        self.expect(&item.id);
        assert!(item.panels.is_empty());
        item
    }

    fn apply_fade(&mut self, fade: &Entry, layer: u32) {
        let count = self.host.applied().len();
        self.host.select(vec![layer]);
        self.settle();
        self.expect(&fade.id);
        let start = Instant::now();
        self.press("Apply fade");
        self.applied("fade");
        assert_eq!(self.host.applied().len(), count + 1);
        let plan = self.host.fade();
        assert_eq!(
            plan.definition,
            Motion::load(fade.definition.as_ref().unwrap().as_bytes()).unwrap()
        );
        assert_eq!(plan.target.layers, [layer].into());
        assert_eq!(plan.changes.fades.len(), 1);
        assert_eq!(plan.changes.fades[0].id, layer);
        self.log(
            "verified",
            &format!(
                "Fade · {} · layer {layer} · {} frames",
                fade.title, plan.definition.duration
            ),
            start.elapsed(),
        );
    }

    fn key(&mut self, key: cpui::Key) {
        let start = Instant::now();
        self.ctx.input.push_key(key);
        self.settle();
        self.log("key", &format!("{key:?}"), start.elapsed());
    }

    fn change_target_during_press(&mut self) {
        let start = Instant::now();
        self.ctx.input.pointer = Some(self.point("Apply fade"));
        self.ctx.input.down = true;
        self.ctx.input.pressed = true;
        self.frame();
        self.host.select(vec![18]);
        self.frame();
        self.ctx.input.down = false;
        self.ctx.input.released = true;
        self.settle();
        self.log(
            "click",
            "Apply fade · target changed before release",
            start.elapsed(),
        );
    }

    fn edit_operation(&mut self, root: &Path, fade: &Entry, original: &(String, Rect)) {
        self.task = "edit-operation";
        let writes = self.host.applied();
        let (id, cell) = original;
        self.press("Board");
        self.press("Edit layout");
        self.press("Fade · Cue");
        self.key(cpui::Key::Space);
        self.expect(&format!("Position and size · {id}"));
        self.press("Save position snapshot");
        self.increment("spin:1");
        self.increment("spin:2");
        self.press("Save position and size");
        let reread = || cells(root, 2, &fade.id);
        let changed = Rect {
            y: cell.y + 1,
            width: cell.width + 1,
            ..*cell
        };
        assert_eq!(reread(), [(id.clone(), changed)]);
        self.shot("operation-edited");
        self.press("Undo layout");
        assert_eq!(reread(), std::slice::from_ref(original));
        self.press("Redo layout");
        assert_eq!(reread(), [(id.clone(), changed)]);
        self.press("Restore positions");
        assert_eq!(reread(), std::slice::from_ref(original));
        self.press("Detach this tile");
        self.press("Confirm detach");
        assert!(reread().is_empty());
        self.press("Done");
        self.press("Adjust");
        self.press("Fade");
        self.expect("This preset changed or was removed");
        self.shot("operation-detached");
        assert_eq!(self.host.applied(), writes);
        assert_eq!(registered(root, "Cue").panels, [1, 1]);
    }

    fn require_tile_in_view(&self, label: &str) {
        let tree = self.ctx.accessibility();
        let rect = tree
            .nodes
            .iter()
            .map(|(_, n)| n)
            .find(|n| n.label() == Some(label))
            .unwrap()
            .bounds()
            .unwrap();
        assert!(
            rect.y0 >= 24.
                && rect.y1 <= self.height as f64
                && rect.x0 >= 0.
                && rect.x1 <= self.width as f64,
            "{label}: {rect:?}"
        );
    }

    fn mixed_grid(&mut self, first: &[(String, Rect)]) {
        let writes = self.host.applied();
        self.press("Edit layout");
        self.press("Fade · Cue");
        self.expect(&format!("Position and size · {}", first[0].0));
        let tree = self.ctx.accessibility();
        let areas = tree
            .nodes
            .iter()
            .filter(|(_, n)| n.label() == Some("Fade · Cue"))
            .map(|(_, n)| n.bounds().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(areas.len(), 2);
        assert!(areas[0].y1 <= areas[1].y0);
        self.visible("Drag to move.");
        self.shot("operation-mixed");
        self.key(cpui::Key::Tab);
        self.key(cpui::Key::Enter);
        self.expect(&format!("Position and size · {}", first[1].0));
        self.press("Done");
        assert_eq!(self.host.applied(), writes);
    }

    fn remove_operation(&mut self, root: &Path, fade: &Entry, curve: &Entry) {
        self.task = "unregister-operation";
        let writes = self.host.applied();
        self.press("Library");
        self.press("Back to library");
        self.press("Clear");
        self.enter("Find a preset or group", &fade.title);
        self.press("*Cue");
        self.expect(&fade.id);
        self.press("Edit registration");
        self.press("Remove…");
        self.press("Cancel");
        assert_eq!(cells(root, 1, &fade.id).len(), 2);
        self.press("Remove…");
        self.press("Remove registration");
        assert!(cells(root, 1, &fade.id).is_empty());
        assert_eq!(cells(root, 1, &curve.id).len(), 1);
        assert!(!library::entries(root)
            .unwrap()
            .iter()
            .any(|entry| entry.id == fade.id));
        self.press("Adjust");
        self.press("Fade");
        self.expect("This preset changed or was removed");
        self.press("Quick");
        self.expect("No matching named operations.");
        assert_eq!(self.host.applied(), writes);
    }

    pub(super) fn operations(&mut self, root: &Path) {
        let initial = self.host.applied().len();
        self.task = "place-operation";
        self.press("Library");
        self.press("Back to library");
        let fade = self.register_operation(root, "Cue", "Copy saved Fade settings");
        self.press("1");
        self.press("Place on panel 1");
        self.press("Place on panel 1");
        self.expect("2 on panel 1");
        self.press("2");
        self.press("Place on panel 2");
        self.expect("1 on panel 2");
        self.shot("operation-library");
        let first = cells(root, 1, &fade.id);
        let second = cells(root, 2, &fade.id);
        assert_eq!(first.len(), 2);
        assert_eq!(second.len(), 1);
        assert_ne!(first[0].0, first[1].0);
        assert!(first
            .iter()
            .all(|(id, _)| id != &fade.id && id != &second[0].0));
        assert_eq!(registered(root, "Cue").panels, [1, 1, 2]);
        assert_eq!(self.host.applied().len(), initial);
        self.press("Show on panel 2");
        self.expect("Fade · Cue");
        self.require_tile_in_view("Fade · Cue");
        self.shot("operation-on-board");
        self.press("Fade · Cue");
        self.expect(&fade.id);
        assert_eq!(self.host.applied().len(), initial);
        self.task = "repeat-operation";
        self.apply_fade(&fade, 17);
        self.change_target_during_press();
        assert_eq!(self.host.applied().len(), initial + 1);
        self.host.select(vec![]);
        self.settle();
        self.shot("operation-no-target");
        assert!(self
            .ctx
            .accessibility()
            .nodes
            .iter()
            .any(|(_, n)| n.label() == Some("Apply fade") && n.is_disabled()));
        assert_eq!(self.host.applied().len(), initial + 1);
        self.apply_fade(&fade, 19);
        self.shot("operation-repeated");
        self.edit_operation(root, &fade, &second[0]);
        assert_eq!(cells(root, 1, &fade.id), first);
        self.task = "mixed-operations";
        self.press("Library");
        self.press("Back to library");
        let curve = self.register_operation(root, "Arc", "Copy saved Easing curve");
        self.press("1");
        self.press("Place on panel 1");
        self.press("Show on panel 1");
        self.expect("Easing · Arc");
        self.require_tile_in_view("Easing · Arc");
        self.shot("operation-curve-tile");
        self.expect("Animation · Fade in");
        self.expect("Widget · Quick actions");
        assert_eq!(cells(root, 1, &curve.id).len(), 1);
        assert_eq!(cells(root, 1, &fade.id), first);
        self.mixed_grid(&first);
        self.press("Fade · Cue");
        self.apply_fade(&fade, 23);
        self.press("Board");
        self.press("Easing · Arc");
        self.expect(&curve.id);
        self.host.select(vec![27]);
        self.settle();
        self.press("Preview target");
        let start = Instant::now();
        self.press("Apply to two keys");
        self.applied("easing");
        let plan = self.host.easing();
        assert_eq!(
            plan.definition,
            Curve::load(curve.definition.as_ref().unwrap().as_bytes()).unwrap()
        );
        assert_eq!(plan.target.layers, [27].into());
        assert_eq!(plan.changes.segments[0].before.stream, "Layer 27 / Opacity");
        self.log(
            "verified",
            "Easing · Arc · Layer 27 / Opacity",
            start.elapsed(),
        );
        assert_eq!(self.host.applied().len(), initial + 4);
        self.task = "quick-operation";
        self.press("Adjust");
        self.press("Quick");
        assert_eq!(self.labels().iter().filter(|s| *s == "Cue").count(), 1);
        self.enter("Find an operation", "Cue");
        self.shot("operation-quick");
        self.press("Review fade");
        self.apply_fade(&fade, 29);
        assert_eq!(self.host.applied().len(), initial + 5);
        self.remove_operation(root, &fade, &curve);
    }
}
