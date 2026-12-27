//! Start with no saved location. A personal preset stays independent of its managed copy.
use super::*;
use ty_plus_tiles::library;

impl Dock {
    pub(super) fn personal_preset(&mut self, folder: &Path, light: bool) {
        let home = folder.join("fresh-preferences");
        let destination = folder.join("empty");
        fs::create_dir(&destination).unwrap();
        let source = folder.join("Arrival.ffx");
        fs::write(&source, b"isolated preset").unwrap();
        std::env::set_var("TY_PLUS_PROOF_HOME", &home);
        self.host = fixture::AeContext::default();
        self.app = PanelApp::offscreen(self.host.clone());
        self.ctx = Context::new(if light { Theme::light() } else { Theme::dark() });
        self.task = "first-import";
        self.settle();
        self.shot("new-workspace");
        self.enter("Empty destination folder", destination.to_str().unwrap());
        self.press("Create empty workspace");
        let root = Location::Preferences(home)
            .open(Choice::Resume, || folder.is_dir())
            .unwrap();
        assert!(root.starts_with(&destination));
        assert!(library::entries(&root).unwrap().is_empty());
        self.shot("unused");
        self.press("Library");
        self.press("Import .ffx");
        self.enter("Full path to .ffx", source.to_str().unwrap());
        self.press("Review file");
        self.expect("Arrival");
        self.shot("review-file");
        self.press("Cancel");
        assert!(library::entries(&root).unwrap().is_empty());
        self.press("Review file");
        self.press("Copy and register");
        let items = library::entries(&root).unwrap();
        assert_eq!(items.len(), 1);
        let entry = &items[0];
        assert!(entry.panels.is_empty());
        self.expect(&entry.id);
        self.shot("registered-file");
        self.press("Place on panel 1");
        let copy = root
            .join(entry.path.as_deref().unwrap())
            .canonicalize()
            .unwrap();
        assert_ne!(copy, source);
        assert_eq!(fs::read(&copy).unwrap(), b"isolated preset");
        fs::write(&source, b"changed outside the panel").unwrap();
        self.press("Show on panel 1");
        self.expect("Arrival");
        self.shot("on-board");
        assert!(self.host.presets().is_empty());
        self.host.select(vec![0]);
        self.settle();
        self.press("Apply selected preset");
        self.expect("Open a composition");
        self.shot("select-layers");
        assert!(self.host.applied().is_empty());
        self.task = "apply-local";
        for layer in [7, 9] {
            self.host.select(vec![layer]);
            self.settle();
            self.press("Apply selected preset");
            self.applied("ffx");
            let writes = self.host.presets();
            let last = writes.last().unwrap();
            assert_eq!(last.0, copy);
            assert_eq!(last.1.layers, [layer]);
            self.visible("Applied preset.");
            self.shot(&format!("arrival-{layer}"));
        }
        assert_eq!(self.host.applied().len(), 2);
        assert_eq!(fs::read(&source).unwrap(), b"changed outside the panel");
        let items = library::entries(&root).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, entry.id);
        assert_eq!(items[0].panels, [1]);
    }
}
