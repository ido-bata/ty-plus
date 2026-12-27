//! A committed generation in temporary storage. Worker signature and protocol
//! checks have separate tests. No product API accepts a substitute worker.
use super::{migration, Running};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub(crate) fn fixture(root: &Path, original: Option<&Path>) -> (PathBuf, Running) {
    let slot = root.join("slot-current");
    let distribution = slot.join("distribution");
    fs::create_dir_all(&distribution).unwrap();
    if let Some(original) = original {
        migration::migrate(original, &slot).unwrap();
    } else {
        migration::create(&slot).unwrap();
    }
    let image = distribution.join("TyPlus.aex");
    fs::write(&image, b"fixture plugin").unwrap();
    let manifest = json!({
        "format":"ty-plus.native/1","releaseVersion":"0.15.0","platform":"windows",
        "profile":"release","e2e":false,
        "plugin":format!("{:x}",Sha256::digest(b"fixture plugin")),"worker":"ab".repeat(32)
    });
    fs::write(distribution.join("native.json"), manifest.to_string()).unwrap();
    let source =
        original.map(|path| format!("{:x}", Sha256::digest(path.as_os_str().as_encoded_bytes())));
    let activation = json!({
        "source":{"platform":"windows","root":source,"version":if original.is_some() {"0.14.0"} else {"0.0.0"}},
        "active":"slot-current","previous":original.map(|_| "cep"),"trial":null
    });
    fs::write(root.join("activation.json"), activation.to_string()).unwrap();
    fs::write(root.join("update.lock"), []).unwrap();
    let running = Running::attach(&image, "0.15.0").unwrap();
    (image, running)
}

#[cfg(feature = "installed")]
#[path = "controls.rs"]
mod controls;

#[cfg(feature = "installed")]
mod product {
    use super::{controls, fixture};
    use crate::appearance::ui::quick;
    use crate::{
        library::{self, Parameters, Recipe},
        reuse::{self, Slot},
        selected_root,
        settings::Settings,
        workspace::{Choice, Location, RUNNING},
        Failed, Panel,
    };
    use cpui::{App, Context, Offscreen, Rect, Theme, Ui};
    use std::{fs, path::Path};
    use ty_plus_operations::{
        motion::{Motion, Order, Snapshot, Source},
        selection::Selection,
        Definition,
    };
    use ty_plus_workspace::{library as records, migration};

    #[derive(Clone, Copy)]
    enum Entry {
        Saved,
        Quick,
        Tile,
    }

    struct Controls {
        entry: Entry,
        settings: Settings,
        recipes: Vec<Recipe>,
        rect: Option<Rect>,
        choice: Option<quick::Choice>,
    }

    impl App for Controls {
        fn ui(&mut self, ui: &mut Ui<'_>) {
            if self.choice.is_some() {
                return;
            }
            ui.scroll().fill().children(|ui| {
                self.choice = match self.entry {
                    Entry::Saved => {
                        quick::saved(ui, Ok(&self.settings), true, false, |slot, rect| {
                            if slot == Slot::Fade {
                                self.rect = Some(rect);
                            }
                        })
                    }
                    Entry::Quick | Entry::Tile => {
                        quick::named(ui, Ok(&self.recipes), "", false, |_, rect| {
                            self.rect = Some(rect);
                        })
                    }
                };
            });
        }
    }

    fn click(workspace: &Path, entry: Entry) -> quick::Choice {
        let recipes = match entry {
            Entry::Tile => library::recipes(workspace, 5),
            _ => library::named_recipes(workspace),
        }
        .unwrap();
        assert_eq!(recipes.len(), 1);
        let mut controls = Controls {
            entry,
            settings: Settings::read(workspace),
            recipes,
            rect: None,
            choice: None,
        };
        let mut context = Context::new(Theme::dark());
        let mut surface = Offscreen::new(240., 420., 1.).unwrap();
        for _ in 0..3 {
            context.frame(&mut surface, &mut controls);
        }
        let area = controls.rect.unwrap();
        assert!(area.w > 0. && area.h > 0. && area.bottom() <= 420.);
        context.input.pointer = Some((area.x + area.w / 2., area.y + area.h / 2.));
        context.input.down = true;
        context.input.pressed = true;
        context.frame(&mut surface, &mut controls);
        context.input.down = false;
        context.input.released = true;
        context.frame(&mut surface, &mut controls);
        controls.choice.unwrap()
    }

    fn submit(choice: quick::Choice, comp: u32, calls: &mut usize) -> Result<(), Failed> {
        let Parameters::Fade(fade) = choice.parameters else {
            panic!("expected a fade")
        };
        let snapshot = Snapshot {
            target: Selection::new(format!("project-{comp}"), comp, &[comp + 1]).unwrap(),
            fps: 24.,
            duration: 5.,
            layers: vec![Source {
                id: comp + 1,
                index: 0,
                in_point: 1.,
                out_point: 4.,
                opacity: Ok(75.),
            }],
        };
        let mut panel = Panel::default();
        panel.set_visible(true);
        let request = panel.begin(fade.plan(&snapshot).unwrap()).unwrap();
        reuse::submit(Some(choice.origin), request, |request| {
            *calls += 1;
            request.try_dispatch(
                |plan| plan.definition.plan(&snapshot).map_err(Failed::Unchanged),
                |plan| {
                    let change = &plan.changes.fades[0];
                    assert_eq!(
                        (change.id, change.start, change.end, change.opacity),
                        (comp + 1, 1., 1.25, 75.)
                    );
                    Ok(())
                },
            )
        })
    }

    #[test]
    fn migrated_settings_and_placements_require_the_committed_generation() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let original = migration::create(&root).unwrap();
        let saved = Motion {
            interval: 3,
            duration: 6,
            order: Order::BottomFirst,
        }
        .save()
        .unwrap();
        let filename = ".ty-plus-motion.json";
        fs::write(original.join(filename), &saved).unwrap();
        records::create(
            &original,
            "Caption",
            records::New::Recipe {
                operation: "motion".to_owned(),
                definition: String::from_utf8(saved.clone()).unwrap(),
            },
        )
        .unwrap();
        let entry = records::entries(&original).unwrap().pop().unwrap();
        records::edit(&original, &entry, records::Edit::Place(5)).unwrap();

        controls::seed(&original);
        let catalog = fs::read(original.join(controls::PRESETS)).unwrap();
        let store = root.join("store");
        let (image, running) = fixture(&store, Some(&original));
        let workspace = running.workspace().unwrap().to_owned();
        let location = Location::Installed(image.clone());
        // A committed manifest alone cannot get past the real worker verifier.
        assert!(location.settings_root().is_err());
        assert!(RUNNING.get().is_none());
        // Install the fixture lease only inside this unit test. The product
        // path always obtains its lease from worker::attach.
        RUNNING.set((image.clone(), running)).unwrap();
        assert_eq!(selected_root(&workspace).unwrap(), workspace);
        assert!(location.settings_root_while(|| false).is_err());
        let recovered = controls::save_reload_recover(&workspace, location);
        controls::replace_thumbnail(&workspace);
        let test_parent = root.join("test");
        fs::create_dir(&test_parent).unwrap();
        let test = migration::migrate(&original, &test_parent).unwrap();
        fs::write(test.join(".ty-plus-test-copy"), []).unwrap();
        for forbidden in [&original, &test] {
            controls::denied(forbidden);
            assert!(selected_root(forbidden).is_err());
            assert!(Settings::read(forbidden).get("motion").is_err());
            assert!(library::named_recipes(forbidden).is_err());
            assert!(Settings::read(forbidden)
                .replace("motion", &saved, || true)
                .is_err());
            assert!(Location::Isolated(forbidden.clone())
                .open(Choice::Resume, || true)
                .is_err());
        }
        let mut calls = 0;
        let entries = [Entry::Saved, Entry::Quick, Entry::Tile];
        for (i, entry) in entries.into_iter().enumerate() {
            submit(click(&workspace, entry), (i + 1) as u32, &mut calls).unwrap();
        }
        assert_eq!(calls, 3);
        let pending = entries.map(|entry| click(&workspace, entry));
        let settings = Settings::read(&workspace);
        assert_eq!(settings.get("motion").unwrap(), Some(saved.as_slice()));
        let activation = store.join("activation.json");
        let state = fs::read(&activation).unwrap();
        let mut revoked: serde_json::Value = serde_json::from_slice(&state).unwrap();
        revoked["active"] = "slot-next".into();
        assert!(settings
            .clone()
            .replace("motion", b"{}", || {
                fs::write(&activation, revoked.to_string()).unwrap();
                true
            })
            .is_err());
        assert_eq!(fs::read(workspace.join(filename)).unwrap(), saved);
        assert!(selected_root(&workspace).is_err());
        controls::expired(recovered);
        controls::denied(&workspace);
        assert!(Settings::read(&workspace).get("motion").is_err());
        assert!(library::recipes(&workspace, 5).is_err());
        assert!(settings.replace("motion", b"{}", || true).is_err());
        for choice in pending {
            assert!(submit(choice, 12, &mut calls).is_err());
        }
        assert_eq!(calls, 3);
        assert!(Location::Installed(image)
            .open(Choice::Resume, || true)
            .is_err());
        assert_eq!(fs::read(original.join(controls::PRESETS)).unwrap(), catalog);
        assert_eq!(
            fs::read(original.join(controls::SETTINGS)).unwrap(),
            controls::ORIGINAL
        );
        for root in [&workspace, &original] {
            assert_eq!(fs::read(root.join(filename)).unwrap(), saved);
            assert!(!root.join(".ty-plus-test-copy").exists());
        }
    }
}
