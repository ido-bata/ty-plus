//! Host boundary. Reads can run inline on an input event. Writes arrive via the dispatcher.
use crate::generated::{config::PLUGIN_MATCH_NAME, scripts};
use aepic_core::{script::ScriptContext, Ae, AeContext};
use ty_plus_tiles::{Failed, Ready, Target};

pub fn visible(ae: &Ae) -> bool {
    matches!(ae.panel_visibility(PLUGIN_MATCH_NAME), Ok((true, true)))
}

pub fn selection(ae: &Ae) -> Result<Target, Failed> {
    observation(ae).map(|observed| observed.target)
}

#[derive(Clone, PartialEq)]
pub struct Observation {
    pub target: Target,
    pub label: String,
    revision: String,
}

pub fn observation(ae: &Ae) -> Result<Observation, Failed> {
    let current = scripts::selection(&ScriptContext::new(ae)).map_err(|_| Failed::NoTarget)?;
    fn id(n: f64) -> Result<u32, Failed> {
        if n > 0.0 && f64::from(n as u32) == n {
            Ok(n as u32)
        } else {
            Err(Failed::NoTarget)
        }
    }
    let target = Target {
        project: current.project,
        comp: id(current.comp)?,
        position: current.position,
        layers: current
            .layers
            .into_iter()
            .map(id)
            .collect::<Result<_, _>>()?,
    };
    if target.project.is_empty() || target.layers.windows(2).any(|pair| pair[0] >= pair[1]) {
        return Err(Failed::NoTarget);
    }
    #[cfg(feature = "e2e")]
    crate::probe::check(ae, &target)?;
    Ok(Observation {
        target,
        label: current.label,
        revision: current.revision,
    })
}

pub fn apply(ctx: &AeContext, lease: crate::dock::Lease, ready: Ready) -> Result<String, Failed> {
    ctx.call(move |ae| {
        if !lease.observe(ae) {
            return Ok(Err(Failed::Hidden));
        }
        Ok(ready.apply(
            || selection(ae).ok(),
            |file, target| {
                scripts::apply_animation(
                    &ScriptContext::new(ae),
                    file,
                    target.project,
                    f64::from(target.comp),
                    target.layers.into_iter().map(f64::from).collect(),
                    target.position,
                )
                .map_err(|_| Failed::Unknown("The preset may have changed some layers.".into()))
            },
        ))
    })
    .map_err(|_| Failed::Unknown("AE stopped responding.".into()))?
}
