//! AE editing plans contain only comparable data, never SDK pointers or approval.
#![forbid(unsafe_code)]

pub mod alignment;
pub mod easing;
pub mod motion;
pub mod selection;
pub mod spatial;

/// Bind an operation to exactly the input and proposed changes seen in its preview.
/// Only the reusable definition has a persistence format.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan<D, C> {
    pub definition: D,
    pub target: selection::Selection,
    pub changes: C,
}

/// The kind determines the deserializer. Reject foreign versions before editing.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Recipe<D> {
    version: u32,
    operation: String,
    arguments: D,
}

pub trait Definition: serde::Serialize + serde::de::DeserializeOwned {
    const OPERATION: &'static str;
    fn validate(&self) -> Result<(), &'static str>;

    fn save(&self) -> Result<Vec<u8>, &'static str> {
        self.validate()?;
        serde_json::to_vec(&Recipe {
            version: 1,
            operation: Self::OPERATION.to_owned(),
            arguments: self,
        })
        .map_err(|_| "Cannot encode these settings.")
    }

    fn load(bytes: &[u8]) -> Result<Self, &'static str> {
        let recipe: Recipe<Self> =
            serde_json::from_slice(bytes).map_err(|_| "Unsupported settings.")?;
        if recipe.version != 1 || recipe.operation != Self::OPERATION {
            return Err("Unsupported operation or version.");
        }
        recipe.arguments.validate()?;
        Ok(recipe.arguments)
    }
}
