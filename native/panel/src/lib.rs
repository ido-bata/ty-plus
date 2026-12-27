//! Development panel registration. The build script generates the configuration and bridge.

// The panel embeds an AppKit view, so the plugin only exists on macOS.
#![cfg(target_os = "macos")]

#[cfg(all(feature = "installed", feature = "e2e"))]
compile_error!("The installed panel cannot include the test protocol.");

#[cfg(not(test))]
mod bookmark;
pub mod catalog;
#[cfg(not(test))]
mod dock;
pub mod editing;
#[cfg(not(test))]
mod host;
pub mod presets;
#[cfg(feature = "e2e")]
mod probe;
mod ui;

#[cfg(test)]
#[path = "fixture.rs"]
mod fixture;
#[cfg(test)]
pub use fixture::{bookmark, dock, host};

#[cfg(not(test))]
pub mod generated {
    pub mod config;
    pub mod scripts;
}

/// Plugin identity, generated from `aepic.toml` by `build.rs` — do not
/// edit `src/generated/config.rs`; change `aepic.toml` and rebuild.
#[cfg(not(test))]
use generated::config::{
    PANEL_DEFAULT_HEIGHT, PANEL_DEFAULT_WIDTH, PANEL_TITLE, PLUGIN_MATCH_NAME, PLUGIN_MATCH_NAME_Z,
    PLUGIN_NAME_Z,
};

// The whole registration surface — PiPL discovery exports, the AEGP
// entry point, menu/panel hooks and the CPUI panel embed — is generated
// by the framework. Plugin code starts at `ui::PanelApp` and the
// `PluginContext` init callback.
#[cfg(not(test))]
aepic_panel::plugin! {
    app: ui::PanelApp,
    name_z: PLUGIN_NAME_Z,
    match_name_z: PLUGIN_MATCH_NAME_Z,
    match_name: PLUGIN_MATCH_NAME,
    title: PANEL_TITLE,
    width: PANEL_DEFAULT_WIDTH,
    height: PANEL_DEFAULT_HEIGHT,
    commands: bookmark::COMMANDS,
    init: bookmark::init,
}
