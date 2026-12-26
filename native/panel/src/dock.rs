//! AEPIC 0.2 has no close hook. Observe visibility even when the dock stops painting.
use crate::host;
use aepic_core::{Ae, AeContext};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

static CURRENT: AtomicU64 = AtomicU64::new(0);

#[derive(Clone)]
pub struct Lease {
    instance: u64,
    open: Arc<AtomicBool>,
    target: Arc<Mutex<Option<host::Observation>>>,
}

impl Lease {
    pub fn target(&self) -> Option<host::Observation> {
        self.target.lock().ok()?.clone()
    }

    pub fn active(&self) -> bool {
        self.open.load(Ordering::Acquire) && CURRENT.load(Ordering::Acquire) == self.instance
    }

    pub fn observe(&self, ae: &Ae) -> bool {
        if self.active() && host::visible(ae) {
            return true;
        }
        self.open.store(false, Ordering::Release);
        false
    }
}

pub struct Dock {
    pub lease: Lease,
}

impl Dock {
    pub fn new() -> Self {
        Self {
            lease: Lease {
                instance: CURRENT.fetch_add(1, Ordering::AcqRel) + 1,
                open: Arc::new(AtomicBool::new(false)),
                target: Arc::default(),
            },
        }
    }

    pub fn watch(&mut self, ctx: AeContext, wake: cpui::Waker) -> bool {
        if self.lease.instance != CURRENT.load(Ordering::Acquire) {
            return false;
        }
        self.lease.open = Arc::new(AtomicBool::new(true));
        self.lease.target = Arc::default();
        let lease = self.lease.clone();
        let started = std::thread::Builder::new().spawn(move || {
            while lease.active() {
                std::thread::sleep(Duration::from_millis(250));
                let check = lease.clone();
                if !lease.active() {
                    break;
                }
                let Ok(Some(target)) =
                    ctx.call(move |ae| Ok(check.observe(ae).then(|| host::observation(ae).ok())))
                else {
                    break;
                };
                let Ok(mut last) = lease.target.lock() else {
                    break;
                };
                if *last != target {
                    *last = target;
                    drop(last);
                    wake.wake();
                }
            }
            lease.open.store(false, Ordering::Release);
        });
        if started.is_err() {
            self.close();
        }
        started.is_ok()
    }

    pub fn close(&self) {
        self.lease.open.store(false, Ordering::Release);
    }
}

impl Drop for Dock {
    fn drop(&mut self) {
        self.close();
    }
}
