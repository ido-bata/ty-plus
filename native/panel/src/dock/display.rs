//! The plugin currently registers one AE dock. Its five tabs are not instances.
//! A new display invalidates the old tokens even if visibility is already true.
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc,
};

static INSTANCE: AtomicU64 = AtomicU64::new(0);

#[derive(Clone)]
pub struct Display {
    instance: u64,
    visible: Arc<AtomicBool>,
}

impl Default for Display {
    fn default() -> Self {
        Self {
            instance: INSTANCE.fetch_add(1, Ordering::AcqRel) + 1,
            visible: Arc::default(),
        }
    }
}

impl Display {
    pub fn reopen(&mut self) -> bool {
        self.close();
        if self.instance != INSTANCE.load(Ordering::Acquire) {
            return false;
        }
        self.visible = Arc::new(AtomicBool::new(true));
        true
    }

    pub fn active(&self) -> bool {
        self.visible.load(Ordering::Acquire) && self.instance == INSTANCE.load(Ordering::Acquire)
    }

    pub fn observe(&self, shown: impl FnOnce() -> bool) -> bool {
        if self.active() && shown() && self.active() {
            return true;
        }
        self.close();
        false
    }

    pub fn close(&self) {
        self.visible.store(false, Ordering::Release);
    }
}
