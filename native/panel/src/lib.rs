//! Development panel registration. The build script generates the configuration and bridge.

// Product startup is independent of the AppKit host adapter.
#[cfg(any(target_os = "macos", all(windows, target_arch = "x86_64")))]
pub mod installation;

#[cfg(all(feature = "installed", feature = "e2e"))]
compile_error!("The installed panel cannot include the test protocol.");

#[cfg(target_os = "macos")]
mod bookmark;
#[cfg(target_os = "macos")]
pub mod catalog;
#[cfg(target_os = "macos")]
mod dock;
#[cfg(target_os = "macos")]
pub mod editing;
#[cfg(target_os = "macos")]
mod host;
#[cfg(target_os = "macos")]
pub mod presets;
#[cfg(target_os = "macos")]
#[cfg(feature = "e2e")]
mod probe;
#[cfg(target_os = "macos")]
mod ui;

#[cfg(target_os = "macos")]
pub mod generated {
    pub mod config;
    pub mod scripts;
}

/// Plugin identity, generated from `aepic.toml` by `build.rs` — do not
/// edit `src/generated/config.rs`; change `aepic.toml` and rebuild.
#[cfg(target_os = "macos")]
use generated::config::{
    PANEL_DEFAULT_HEIGHT, PANEL_DEFAULT_WIDTH, PANEL_TITLE, PLUGIN_MATCH_NAME, PLUGIN_MATCH_NAME_Z,
    PLUGIN_NAME_Z,
};

// The whole registration surface — PiPL discovery exports, the AEGP
// entry point, menu/panel hooks and the CPUI panel embed — is generated
// by the framework. Plugin code starts at `ui::PanelApp` and the
// `PluginContext` init callback.
#[cfg(target_os = "macos")]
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
