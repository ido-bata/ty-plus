//! AEPIC 0.2 has no close hook. Observe visibility even when the dock stops painting.
mod display;
use crate::host;
use aepic_core::{Ae, AeContext};
use display::Display;
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

#[derive(Clone)]
pub struct Lease {
    display: Display,
    target: Arc<Mutex<Option<host::Observation>>>,
}

impl Lease {
    pub fn target(&self) -> Option<host::Observation> {
        self.target.lock().ok()?.clone()
    }

    pub fn active(&self) -> bool {
        self.display.active()
    }

    pub fn observe(&self, ae: &Ae) -> bool {
        self.display.observe(|| host::visible(ae))
    }
}

pub struct Dock {
    pub lease: Lease,
}

impl Dock {
    pub fn new() -> Self {
        Self {
            lease: Lease {
                display: Display::default(),
                target: Arc::default(),
            },
        }
    }

    pub fn watch(&mut self, ctx: AeContext, wake: cpui::Waker) -> bool {
        if !self.lease.display.reopen() {
            return false;
        }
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
            lease.display.close();
        });
        if started.is_err() {
            self.close();
        }
        started.is_ok()
    }

    pub fn close(&self) {
        self.lease.display.close();
    }
}

impl Drop for Dock {
    fn drop(&mut self) {
        self.close();
    }
}
