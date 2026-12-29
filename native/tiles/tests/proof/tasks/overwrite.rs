//! Exercise the real panel with a delayed lease reply and isolated slot files.
use super::*;
use serde_json::Value;
use std::sync::atomic::Ordering;
use ty_plus_tiles::reuse::Slot;

impl Dock {
    fn settled_shot(&mut self, name: &str) {
        if self.output.is_some() {
            // CPUI animates checkboxes in real time, independently of host I/O.
            std::thread::sleep(Duration::from_millis(240));
            self.settle();
        }
        self.shot(name);
    }

    fn open_slot(&mut self, slot: Slot) {
        self.press("Adjust");
        self.press("Quick");
        self.press(slot.title());
        self.press(match slot {
            Slot::Fade => "Bottom layer first",
            Slot::Easing => "Ease both ends",
        });
    }

    fn disallow(&self, label: &str) {
        assert!(
            !self
                .ctx
                .accessibility()
                .nodes
                .iter()
                .any(|(_, n)| n.label() == Some(label) && !n.is_disabled()),
            "{label}: {:?}",
            self.labels()
        );
    }
}

fn with_dock(task: &'static str, f: impl Fn(&Path, &mut Dock)) {
    let _home = HOME.lock().unwrap_or_else(|e| e.into_inner());
    let capture = std::env::var_os("TY_PLUS_OVERWRITE_TAG").map(|value| {
        let tag = value.to_str().unwrap();
        assert!(!tag.is_empty() && tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../.tmp/runs/panel-proof")
            .join(tag)
            .join(task)
    });
    let mut sizes = vec![(360, 480, 1)];
    if capture.is_some() {
        sizes.extend([
            (240, 480, 1),
            (600, 480, 1),
            (240, 480, 2),
            (360, 480, 2),
            (600, 480, 2),
            (360, 320, 1),
        ]);
    }
    for (w, h, scale) in sizes {
        let (dir, root) = workspace(h == 320);
        std::env::set_var("TY_PLUS_PROOF_HOME", dir.path().join("preferences"));
        if task == "invalid" {
            fs::write(root.join(".ty-plus-motion.json"), b"{broken").unwrap();
        }
        let host = fixture::AeContext::default();
        let mut dock = Dock {
            ctx: Context::new(if h == 320 {
                Theme::light()
            } else {
                Theme::dark()
            }),
            app: PanelApp::offscreen(host.clone()),
            host,
            surface: Offscreen::new(w as f32, h as f32, scale as f32).unwrap(),
            output: capture.as_ref().map(|folder| {
                fs::create_dir_all(folder).unwrap();
                let path = folder.join(format!("{w}-{h}-{scale}x"));
                fs::create_dir(&path).unwrap();
                path
            }),
            width: w as f32,
            height: h as f32,
            step: 0,
            task,
        };
        dock.ctx.set_system_dark(h != 320);
        dock.settle();
        dock.enter("Original or native folder", root.to_str().unwrap());
        dock.press("Open native copy");
        dock.expect("Fade in");
        f(&root, &mut dock);
    }
}

fn verify(root: &Path, dock: &mut Dock, slot: Slot) {
    let initial = Settings::read(root);
    let (save, apply, summary) = match slot {
        Slot::Fade => ("Save fade", "Apply fade", "0.00–6.00 f"),
        Slot::Easing => (
            "Save curve",
            "Apply to two keys",
            "Speed out 100.0000 → 0.0000",
        ),
    };
    dock.open_slot(slot);
    dock.settled_shot("edited");
    dock.press(save);
    let stored = Settings::read(root);
    let bytes = stored.get(slot.kind()).unwrap().unwrap();
    assert_ne!(Some(bytes), initial.get(slot.kind()).unwrap());
    let saved: Value = serde_json::from_slice(bytes).unwrap();
    dock.expect("Saved to this workspace");
    dock.expect(summary);
    assert!(dock.host.applied().is_empty());
    dock.visible("Saved to this workspace");
    dock.settled_shot("saved");
    dock.point(apply);
    dock.settled_shot("confirm");
    dock.press(apply);
    dock.visible(match slot {
        Slot::Fade => "Added two opacity keys",
        Slot::Easing => "Applied easing",
    });
    dock.visible("Studio composition");
    dock.settled_shot("applied");
    assert_eq!(dock.host.applied().len(), 1, "{:?}", dock.labels());
    let changes = dock.host.changes();
    assert_eq!(changes.len(), 1);
    let change = &changes[0];
    assert_eq!(change[slot.kind()], saved["arguments"]);
    assert_eq!(change["layers"], json!([1]));
    match slot {
        Slot::Fade => {
            assert_eq!(change["frames"], json!([[0., 6., 100.]]));
            assert_eq!(change["motion"]["order"], "topFirst");
        }
        Slot::Easing => {
            let segment = &change["segments"][0];
            assert_eq!(segment["incoming"]["speed"], 0.);
            assert_eq!(segment["outgoing"]["speed"], 0.);
        }
    }
    dock.host.select(vec![8]);
    dock.settle();
    assert!(!dock
        .labels()
        .iter()
        .any(|s| { s.contains("Added two opacity keys") || s.contains("Applied easing") }));
    dock.press("Adjust");
    dock.press("Quick");
    dock.press(slot.title());
    dock.press(apply);
    assert_eq!(dock.host.applied().len(), 2);
    let changes = dock.host.changes();
    assert_eq!(changes[1]["layers"], json!([8]));
    assert_eq!(changes[1][slot.kind()], saved["arguments"]);
    assert!(stored
        .matches_slot(&Settings::read(root), slot.kind())
        .unwrap());
}

#[test]
fn overwrite_and_reuse_fade() {
    with_dock("fade", |root, dock| verify(root, dock, Slot::Fade));
}

#[test]
fn overwrite_and_reuse_curve() {
    with_dock("curve", |root, dock| verify(root, dock, Slot::Easing));
}

#[test]
fn paste_reviews_the_current_property_before_one_write() {
    with_dock("paste", |_, dock| {
        dock.press("Adjust");
        dock.press("Easing");
        dock.press("Copy values");
        dock.host.select(vec![8]);
        dock.settle();
        dock.press("Paste values");
        dock.expect("Layer 8 / Opacity");
        dock.expect("8 → 1");
        dock.press("Cancel");

        dock.press("Paste values");
        dock.host.select(vec![9]);
        dock.settle();
        dock.disallow("Confirm paste");
        assert!(dock.host.applied().is_empty());

        dock.press("Paste values");
        dock.expect("Layer 9 / Opacity");
        dock.expect("9 → 1");
        dock.point("Confirm paste");
        dock.shot("review");
        assert!(dock.host.applied().is_empty());
        dock.press("Confirm paste");
        assert_eq!(dock.host.applied(), ["key-values"]);
        assert_eq!(
            dock.host.changes(),
            [json!({"layers":[9],"keyValues":[[1.0],[100.0]]})]
        );
    });
}

#[test]
fn editing_during_the_write_keeps_new_input_but_not_the_old_version() {
    with_dock("typing", |root, dock| {
        dock.open_slot(Slot::Fade);
        let gate = dock.host.storage.clone();
        let pending = gate.lock().unwrap();
        dock.click("Save fade");
        assert!(dock.app.pending());
        // Progress text can move the field while the save is pending.
        dock.frame();
        dock.frame();
        dock.expect("Working");
        dock.click("Bottom layer first");
        assert!(dock.app.pending());
        drop(pending);
        dock.settle();
        dock.expect("top first");
        assert!(dock.host.applied().is_empty());
        dock.press("Apply fade");
        let saved: Value =
            serde_json::from_slice(Settings::read(root).get("motion").unwrap().unwrap()).unwrap();
        assert_eq!(saved["arguments"]["order"], "topFirst");
        assert_eq!(dock.host.changes()[0]["motion"]["order"], "bottomFirst");
    });
}

#[test]
fn external_replacement_before_or_after_save_never_reaches_the_host() {
    with_dock("conflict", |root, dock| {
        let before = Settings::read(root);
        dock.open_slot(Slot::Fade);
        dock.press("Save fade");
        let saved = Settings::read(root);
        saved
            .replace("motion", before.get("motion").unwrap().unwrap(), || {
                root.is_dir()
            })
            .unwrap();
        dock.press("Apply fade");
        dock.expect("Saved settings changed");
        dock.press("Save fade");
        dock.expect("Save not confirmed");
        dock.disallow("Apply fade");
        assert!(before
            .matches_slot(&Settings::read(root), "motion")
            .unwrap());
        assert!(dock.host.applied().is_empty());
    });
}

#[test]
fn a_named_preset_keeps_its_registration_when_saving_the_slot() {
    with_dock("named", |root, dock| {
        let recipes = root.join(".ty-plus-library.json");
        let original = fs::read(&recipes).unwrap();
        dock.press("Adjust");
        dock.press("Quick");
        dock.press("Review fade");
        dock.press("Bottom layer first");
        dock.press("Save fade");
        dock.expect("Caption fade");
        assert_eq!(fs::read(&recipes).unwrap(), original);
        assert!(dock.host.applied().is_empty());
        dock.press("Apply fade");
        assert_eq!(dock.host.changes().len(), 1);
        assert_eq!(dock.host.changes()[0]["motion"]["order"], "topFirst");
    });
}

#[test]
fn changing_target_or_closing_between_press_and_release_revokes_the_confirmation() {
    with_dock("cancel", |_, dock| {
        dock.open_slot(Slot::Fade);
        dock.press("Save fade");
        for closing in [false, true] {
            let point = dock.point("Apply fade");
            dock.ctx.input.pointer = Some(point);
            dock.ctx.input.down = true;
            dock.ctx.input.pressed = true;
            dock.frame();
            if closing {
                dock.host.visible.store(false, Ordering::Release);
            } else {
                dock.host.select(vec![3]);
            }
            dock.ctx.input.down = false;
            dock.ctx.input.released = true;
            dock.frame();
            if closing {
                assert!(dock.host.applied().is_empty());
                dock.host.visible.store(true, Ordering::Release);
            }
            dock.settle();
            assert!(dock.host.applied().is_empty());
        }
    });
}

#[test]
fn cancel_during_save_keeps_the_review_closed() {
    with_dock("cancel-save", |_, dock| {
        dock.open_slot(Slot::Easing);
        let gate = dock.host.storage.clone();
        let pending = gate.lock().unwrap();
        dock.click("Save curve");
        dock.frame();
        dock.frame();
        assert!(dock.app.pending());
        dock.click("Cancel");
        drop(pending);
        dock.settle();
        dock.expect("Cancelled. Keys unchanged.");
        dock.disallow("Apply to two keys");
        assert!(dock.host.applied().is_empty());
        dock.press("Preview target");
        dock.press("Apply to two keys");
        assert_eq!(dock.host.applied().len(), 1);
    });
}

#[test]
fn invalid_slot_blocks_an_old_named_confirmation() {
    with_dock("invalid", |root, dock| {
        dock.press("Adjust");
        dock.press("Quick");
        dock.press("Review fade");
        dock.press("Save fade");
        dock.expect("Save not confirmed");
        dock.disallow("Apply fade");
        assert_eq!(
            fs::read(root.join(".ty-plus-motion.json")).unwrap(),
            b"{broken"
        );
        assert!(dock.host.applied().is_empty());
    });
}

#[test]
fn background_draft_does_not_escape_or_apply_a_preset() {
    with_dock("background", |root, dock| {
        use ty_plus_tiles::workspace::background;
        assert!(background::read(root, 1).unwrap().is_none());
        dock.press("Background");
        dock.press("Pattern");
        dock.expect("Preview only. Save to keep changes.");
        dock.disallow("Library");
        dock.disallow("Close");
        dock.disallow("Apply selected preset");
        dock.shot("preview");
        dock.press("Discard");
        let _ = dock.point("Close");
        dock.visible("Close");
        dock.visible("Discard");
        dock.shot("after-discard");
        dock.press("Close");
        dock.expect("Edit layout");
        assert!(background::read(root, 1).unwrap().is_none());
        dock.press("Background");
        dock.press("Pattern");
        dock.press("Save background");
        dock.press("Close");
        dock.press("2");
        dock.press("1");
        let saved = background::read(root, 1).unwrap().unwrap();
        assert_eq!(saved.layers[0].kind, background::Kind::Pattern);
        assert!(background::read(root, 2).unwrap().is_none());
        assert!(dock.host.applied().is_empty());
    });
}

#[test]
fn folder_navigation_keeps_execution_explicit() {
    with_dock("folders", |_, dock| {
        dock.press("Library");
        dock.press("Folders");
        dock.press("assets/");
        dock.press("workspace/");
        dock.enter("Find a preset or group", "FaDe-In");
        dock.expect("Fade in");
        assert!(!dock.labels().iter().any(|s| s.contains("Ease out title")));
        dock.press("Up one folder");
        dock.press("workspace/");
        dock.settled_shot("filtered");
        dock.press("*Fade in");
        dock.expect("ID fade-in");
        dock.press("Show on panel 1");
        assert!(dock.host.applied().is_empty());
        dock.press("Apply selected preset");
        dock.applied("ffx");
        assert_eq!(dock.host.presets().len(), 1);
    });
}

#[test]
fn managed_folder_only_registers_on_confirmation() {
    with_dock("managed", |root, dock| {
        let sub = root.join("assets/workspace/制作 Files");
        fs::create_dir(&sub).unwrap();
        let path = sub.join("Arrival.ffx");
        fs::write(&path, b"local preset").unwrap();
        fs::write(sub.join("Other.ffx"), b"other").unwrap();
        let entries = || ty_plus_tiles::library::entries(root).unwrap();
        let before = entries().len();
        dock.press("Library");
        dock.visible("Import .ffx");
        dock.visible("Reload");
        dock.settled_shot("actions");
        dock.press("Reload");
        dock.expect("Fade in");
        dock.press("Folders");
        dock.press("Browse workspace files");
        dock.press("*fade-in.ffx");
        dock.expect("ID fade-in");
        dock.press("Back to library");
        assert_eq!(entries().len(), before);
        dock.press("制作 Files/");
        dock.enter("Filter FFX files", "aRri");
        dock.expect("Arrival.ffx");
        assert!(!dock.labels().iter().any(|s| s.contains("Other.ffx")));
        let _ = dock.point("Arrival.ffx");
        dock.visible("Arrival.ffx");
        dock.settled_shot("filtered");
        dock.press("Arrival.ffx");
        dock.press("Back to library");
        assert_eq!(entries().len(), before);
        dock.press("Arrival.ffx");
        dock.press("Verify and register");
        assert_eq!(entries().len(), before + 1);
        dock.press("2");
        dock.press("Place on panel 2");
        dock.press("Show on panel 2");
        assert!(dock.host.applied().is_empty());
        dock.press("Apply selected preset");
        dock.applied("ffx");
        let writes = dock.host.presets();
        assert_eq!(writes.len(), 1);
        assert_eq!(writes[0].0, path);
        assert_eq!(fs::read(path).unwrap(), b"local preset");
    });
}

#[test]
fn toolbar_preferences_follow_the_board() {
    with_dock("toolbar", |root, dock| {
        use ty_plus_tiles::workspace::toolbar::Toolbar;

        dock.press("2");
        dock.press("Toolbar");
        dock.press("top-left");
        dock.press("Toolbar");
        dock.press("Use vertical toolbar");
        let _ = dock.point("Collapse");
        {
            let tree = dock.ctx.accessibility();
            let bounds = |label: &str| {
                tree.nodes
                    .iter()
                    .map(|(_, n)| n)
                    .find(|n| n.label() == Some(label))
                    .unwrap()
                    .bounds()
                    .unwrap()
            };
            let a = bounds("Collapse");
            let b = bounds("Widgets");
            let c = bounds("Toolbar");
            assert!(
                a.y1 <= b.y0 && b.y1 <= c.y0 && a.x0 <= 12.0 && b.x0 <= 12.0 && c.x0 <= 12.0,
                "{a:?} {b:?} {c:?}"
            );
        }
        dock.settled_shot("vertical");
        dock.press("Collapse");
        dock.press("1");
        dock.expect("Widgets");
        dock.press("2");
        dock.expect("Show tools");
        let _ = dock.point("Show tools");
        dock.visible("Show tools");
        dock.settled_shot("collapsed");
        let saved = Toolbar::read(root, 2).unwrap();
        assert_eq!(saved.controls.position, "top-left");
        assert!(saved.controls.collapsed && saved.controls.vertical);
        assert!(!root.join("panels/panel-1.json").exists());
        dock.press("Show tools");
        dock.press("Widgets");
        dock.expect("Back to layout");
        dock.press("Back to layout");
        dock.press("Done");
        assert!(dock.host.applied().is_empty());
    });
}

#[test]
fn opening_a_sparse_background_is_not_an_edit() {
    with_dock("sparse", |root, dock| {
        let folder = root.join("workspaces/background");
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("background-2.json");
        let bytes = br#"{"layers":[{"id":"dots","type":"pattern","enabled":true,"opacity":100}]}"#;
        fs::write(&path, bytes).unwrap();
        dock.press("2");
        dock.press("Background");
        dock.disallow("Save background");
        dock.press("Close");
        assert_eq!(fs::read(path).unwrap(), bytes);
        assert!(dock.host.applied().is_empty());
    });
}

#[test]
fn two_layer_order_changes_the_actual_start_frames() {
    with_dock("order", |_, dock| {
        dock.host.select(vec![1, 5]);
        dock.open_slot(Slot::Fade);
        dock.press("Save fade");
        dock.visible("Saved to this workspace");
        dock.expect("27.00–33.00 f");
        dock.press("Apply fade");
        dock.visible("each of 2 layers");
        let changes = dock.host.changes();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0]["layers"], json!([1, 5]));
        assert_eq!(
            changes[0]["frames"],
            json!([[0., 6., 100.], [27., 33., 100.]])
        );
        dock.press("Bottom layer first");
        dock.press("Save fade");
        dock.press("Apply fade");
        let changes = dock.host.changes();
        assert_eq!(changes.len(), 2);
        assert_eq!(changes[1]["motion"]["order"], "bottomFirst");
        assert_eq!(
            changes[1]["frames"],
            json!([[24., 30., 100.], [3., 9., 100.]])
        );
    });
}

#[test]
fn anchor_gesture_requires_confirmation_and_respects_saved_switch() {
    with_dock("anchor-gesture", |root, dock| {
        const PAD: &str = "Drag to a side. Turn for a corner or reverse for center.";
        dock.press("Adjust");
        dock.press("Align");
        dock.press("Anchor");
        let (x, y) = dock.point(PAD);
        let start = Instant::now();
        dock.ctx.input.pointer = Some((x, y));
        dock.ctx.input.down = true;
        dock.ctx.input.pressed = true;
        dock.frame();
        dock.ctx.input.pointer = Some((x - 30., y));
        dock.frame();
        dock.ctx.input.pointer = Some((x - 30., y - 30.));
        dock.frame();
        dock.ctx.input.down = false;
        dock.ctx.input.released = true;
        dock.frame();
        dock.settle();
        dock.log("drag", "top-left anchor", start.elapsed());
        dock.expect("Each source · left · top");
        dock.expect("(240.000, 195.000)");
        let _ = dock.point("Apply anchors");
        dock.settled_shot("preview");
        assert!(dock.host.applied().is_empty());
        dock.press("Apply anchors");
        dock.applied("align geometry");
        assert_eq!(
            dock.host.changes(),
            vec![json!({"geometry":[{"layer":1,"position":[240.0,195.0],"anchor":[0.0,0.0]}]})]
        );

        dock.press("Setup");
        dock.press("Anchor point gestures");
        dock.press("Save");
        let saved = ty_plus_tiles::preferences::Snapshot::read(root)
            .unwrap()
            .current()
            .unwrap();
        assert!(!saved.anchor_point && saved.alignment);
        dock.press("Reload workspace");
        dock.press("Adjust");
        dock.press("Align");
        dock.press("Anchor");
        assert!(!dock
            .labels()
            .iter()
            .any(|s| s.contains("Drag to a side") || s.contains("Turn for corners")));
        dock.press("SE");
        dock.expect("Each source · right · bottom");
        dock.press("Position");
        dock.expect("Drag · Turn to distribute");
        assert_eq!(dock.host.applied().len(), 1);
    });
}
