//! Read-only test observations. Never create, mutate or close a project for setup.
#![cfg(not(test))]
mod observation;

use crate::generated::config::{PLUGIN_ID, PLUGIN_VERSION};
use aepic_core::{harness, script::execute_script, Ae, AeContext};
use serde_json::{json, Value};
use std::cell::RefCell;
use ty_plus_tiles::{Failed, FfxTile, Target};

#[path = "../../../delivery/src/diagnostics.rs"]
mod diagnostics;

thread_local! {
    static CONTEXT: RefCell<Option<AeContext>> = const { RefCell::new(None) };
    static VIEW: RefCell<Value> = const { RefCell::new(Value::Null) };
    static EDITING: RefCell<Value> = RefCell::new(json!({}));
    static OWNER: RefCell<Option<(String, u32)>> = const { RefCell::new(None) };
}

// The provisioner must supply a fresh fixture name. Never adopt a replacement
// project, even if it contains the same composition ID or name.
pub fn check(ae: &Ae, target: &Target) -> Result<(), Failed> {
    let token = std::env::var("TY_PLUS_TEST_SESSION").map_err(|_| Failed::Expired)?;
    if !observation::valid_session(&token) {
        return Err(Failed::Expired);
    }
    let name = execute_script(ae, "app.project.activeItem.name")
        .ok()
        .flatten();
    if name != Some(format!("Ty Plus Test {token}")) {
        return Err(Failed::Expired);
    }
    let identity = (target.project.clone(), target.comp);
    OWNER.with(|owner| {
        if owner.borrow_mut().get_or_insert_with(|| identity.clone()) == &identity {
            Ok(())
        } else {
            Err(Failed::Expired)
        }
    })
}

pub fn init(ctx: &AeContext) {
    CONTEXT.with(|slot| slot.replace(Some(ctx.clone())));
    aepic_panel::harness::identify(PLUGIN_ID, PLUGIN_VERSION);
    let version = ctx
        .call(|ae| Ok(execute_script(ae, "app.version").ok().flatten()))
        .ok()
        .flatten();
    diagnostics::host(version);
    harness::register_invoker("diagnostics", diagnostics::inspect);
    harness::set_state_provider(|| VIEW.with(|view| view.borrow().clone()));
    harness::register_invoker("observe", |request| {
        diagnostics::observe(request, read_observation)
    });
}

fn read_observation() -> Result<Value, String> {
    let ctx = CONTEXT
        .with(|slot| slot.borrow().clone())
        .ok_or("Missing test panel")?;
    ctx.call(|ae| {
        crate::host::selection(ae).map_err(|_| aepic_core::AeError::local("Lost fixture"))?;
        let data = execute_script(ae, include_str!("../../tests/observe.jsx"))
            .ok()
            .flatten()
            .ok_or_else(|| aepic_core::AeError::local("Cannot inspect fixture"))?;
        observation::read(&data, std::env::var("TY_PLUS_TEST_SESSION").ok())
            .map_err(aepic_core::AeError::local)
    })
    .map_err(|error| error.to_string())
}

pub fn region(tile: &FfxTile, rect: cpui::Rect) -> Value {
    json!({"placement": tile.placement_id, "preset": tile.preset_id, "title": tile.title,
           "x": rect.x, "y": rect.y, "w": rect.w, "h": rect.h, "unavailable": tile.unavailable})
}

pub fn editing(name: &str, value: Value) {
    EDITING.with(|data| data.borrow_mut()[name] = value);
}

pub fn publish(tiles: Vec<Value>, status: &str, pending: bool) {
    diagnostics::activity(pending);
    let editing = EDITING.with(|data| data.replace(json!({})));
    VIEW.with(|view| view.replace(json!({"session": std::env::var("TY_PLUS_TEST_SESSION").ok(), "tiles": tiles, "status": status, "pending": pending, "editing": editing})));
}
