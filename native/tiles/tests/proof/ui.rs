//! Panel UI modules compiled into this test crate so the offscreen proof
//! renders the same controls the dock uses. `super::` inside each module
//! resolves to this `ui` module, mirroring `panel/src/ui/`.
#[path = "../../../panel/src/ui/grid.rs"]
pub mod grid;
#[path = "../../../panel/src/ui/navigation.rs"]
pub mod navigation;
#[path = "../../../panel/src/ui/position.rs"]
pub mod position;
#[path = "../../../panel/src/ui/preferences/mod.rs"]
pub mod preferences;
#[path = "../../../panel/src/ui/quick.rs"]
pub mod quick;
#[path = "../../../panel/src/ui/shelf.rs"]
pub mod shelf;
