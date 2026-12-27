//! Bookmarks belong to the plugin session, independent of the dock's lifetime.
use crate::{
    editing::{dispatch, unchanged, Controls, Failed, Host},
    host,
};
use aepic_core::{AeError, PanelCommand, PluginContext, PluginState};
use aepic_sys::AEGP_GlobalRefcon;
use std::cell::RefCell;
pub use ty_plus_operations::selection::Command;
use ty_plus_operations::selection::{Memory, SelectionPlan};
use ty_plus_tiles::{reason, Request};

thread_local! {
    static MEMORY: RefCell<Memory> = RefCell::new(Memory::default());
}

pub fn init(_: &PluginContext<'_>) -> aepic_core::Result<()> {
    MEMORY.with(|memory| memory.replace(Memory::default()));
    Ok(())
}

fn preview(host: &Host<'_>, command: Command) -> Result<SelectionPlan, Failed> {
    let plan = MEMORY
        .with(|memory| {
            memory
                .borrow()
                .preview(command, host.target.clone(), |_| true)
        })
        .map_err(unchanged)?;
    if command == Command::Recall {
        host.resolve(&plan.changes)?;
    }
    Ok(plan)
}

fn resolve(host: &Host<'_>, plan: &SelectionPlan) -> Result<SelectionPlan, Failed> {
    preview(host, plan.definition)
}

fn apply(host: &Host<'_>, plan: SelectionPlan) -> Result<String, Failed> {
    match plan.definition {
        Command::Remember => {
            let count = MEMORY
                .with(|memory| memory.borrow_mut().remember(plan.target))
                .map_err(unchanged)?;
            Ok(format!("Remembered {count} layers for this session."))
        }
        Command::Recall => {
            let layers: Vec<_> = host.resolve(&plan.changes)?.into_values().collect();
            let applied = host.comp.set_selected_layers(host.ctx, &layers);
            let result = host::selection(host.ae)
                .map_err(|_| Failed::Unknown("Cannot read back the selected layers.".into()))?;
            if result.project != plan.target.comp.project || result.comp != plan.target.comp.id {
                return Err(Failed::Unknown("Composition changed.".into()));
            }
            if result
                .layers
                .iter()
                .copied()
                .eq(plan.changes.iter().copied())
                && applied.is_ok()
            {
                return Ok(format!("Selected {} layers.", layers.len()));
            }
            if result
                .layers
                .iter()
                .copied()
                .eq(plan.target.layers.iter().copied())
            {
                return Err(unchanged("Could not replace the layer selection."));
            }
            Err(Failed::Partial("Check the timeline selection.".into()))
        }
    }
}

pub fn from_panel(controls: &mut Controls<'_>, command: Command) -> Result<(), Failed> {
    let plan = controls.inspect(move |host| preview(host, command))?;
    controls.submit(plan, resolve, apply)
}

fn menu(state: &PluginState, command: Command) -> aepic_core::Result<()> {
    let ctx = state.context().clone();
    state.context().call(move |ae| {
        Host::current(ae, &ctx)
            .and_then(|host| {
                let plan = preview(&host, command)?;
                dispatch(Request::menu(plan), &host, resolve, apply)
            })
            .map(|_| ())
            .map_err(|error| AeError::local(reason(error)))
    })
}

unsafe fn remember(refcon: AEGP_GlobalRefcon) -> aepic_core::Result<()> {
    // SAFETY: only registered as the synchronous AEGP command handler.
    menu(
        unsafe { PluginState::from_global_refcon(refcon) },
        Command::Remember,
    )
}
unsafe fn recall(refcon: AEGP_GlobalRefcon) -> aepic_core::Result<()> {
    // SAFETY: only registered as the synchronous AEGP command handler.
    menu(
        unsafe { PluginState::from_global_refcon(refcon) },
        Command::Recall,
    )
}

pub const COMMANDS: &[PanelCommand] = &[
    PanelCommand {
        name: "Ty Plus: Remember Selected Layers",
        handler: remember,
    },
    PanelCommand {
        name: "Ty Plus: Recall Layers Only",
        handler: recall,
    },
];
