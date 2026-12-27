//! SDK-free test entry point. The dock and this target use the same App.
#![allow(dead_code, unexpected_cfgs)]

mod catalog;
mod editing;
mod fixture;
mod presets;
mod ui;

#[path = "../../tiles/tests/proof/driver.rs"]
mod driver;
#[path = "../../tiles/tests/proof/workspace.rs"]
mod workspace;
pub use fixture::{bookmark, dock, host};
