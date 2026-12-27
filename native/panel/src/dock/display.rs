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

#[cfg(test)]
mod tests {
    use super::Display;
    use std::sync::Mutex;

    // `INSTANCE` is process-global: only one test may own the newest
    // generation at a time.
    static LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn a_display_stays_inactive_until_reopened() {
        let _guard = LOCK.lock().unwrap();
        let mut display = Display::default();
        assert!(!display.active());
        assert!(!display.observe(|| true));
        assert!(display.reopen());
        assert!(display.active());
    }

    #[test]
    fn closing_kills_pending_requests() {
        let _guard = LOCK.lock().unwrap();
        let mut display = Display::default();
        assert!(display.reopen());
        let lease = display.clone();
        display.close();
        assert!(!display.active());
        assert!(!lease.active());
        assert!(!lease.observe(|| true));
    }

    #[test]
    fn a_hidden_surface_closes_instead_of_observing() {
        let _guard = LOCK.lock().unwrap();
        let mut display = Display::default();
        assert!(display.reopen());
        assert!(!display.observe(|| false));
        assert!(!display.active());
    }

    #[test]
    fn reopening_retires_requests_from_the_previous_open() {
        let _guard = LOCK.lock().unwrap();
        let mut display = Display::default();
        assert!(display.reopen());
        let stale = display.clone();
        display.close();
        assert!(display.reopen());
        assert!(display.active());
        assert!(!stale.active());
        assert!(!stale.observe(|| true));
    }

    #[test]
    fn a_new_display_invalidates_every_earlier_generation() {
        let _guard = LOCK.lock().unwrap();
        let mut first = Display::default();
        assert!(first.reopen());
        let first_lease = first.clone();
        let mut second = Display::default();
        assert!(!first.active());
        assert!(!first_lease.active());
        assert!(!first.reopen());
        assert!(second.reopen());
        assert!(second.active());
    }
}
