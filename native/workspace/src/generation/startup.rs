//! First-panel readiness belongs to the selected slot, never its workspace.
//! Only an exclusive updater may restore the previous selection on failure.
use super::*;
use serde_json::json;
use std::io::Write;

const STARTUP: &str = "panel-start.json";

fn ready(slot: &Path) -> io::Result<Option<bool>> {
    let value = match read(slot, STARTUP) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        other => other?,
    };
    let key = slot
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| invalid("panel slot"))?;
    if value["slot"] != key || value.as_object().is_none_or(|m| m.len() != 2) {
        return Err(invalid("panel receipt"));
    }
    Ok(Some(
        value["ready"]
            .as_bool()
            .ok_or_else(|| invalid("panel readiness"))?,
    ))
}

pub fn incomplete_start(slot: &Path) -> io::Result<bool> {
    Ok(ready(slot)? == Some(false))
}

fn mark(slot: &Path, confirmed: bool) -> io::Result<()> {
    let key = slot
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| invalid("panel slot"))?;
    let mut receipt = tempfile::NamedTempFile::new_in(slot)?;
    receipt.write_all(&serde_json::to_vec(&json!({"slot":key,"ready":confirmed}))?)?;
    receipt.as_file().sync_all()?;
    let path = slot.join(STARTUP);
    if confirmed {
        receipt.persist(path).map_err(|e| e.error)?;
    } else {
        receipt.persist_noclobber(path).map_err(|e| e.error)?;
    }
    Ok(())
}

pub(super) fn begin(slot: &Path, panel: bool) -> io::Result<bool> {
    match ready(slot)? {
        Some(false) => Err(io::Error::other("First startup was interrupted. Close AE and run the updater to restore the previous version.")),
        None if panel => {
            mark(slot, false)?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

impl Running {
    /// Normal startup still rejects a trial. The first attached panel must
    /// verify its own worker and validate the committed workspace before use.
    pub fn open_panel(
        image: &Path,
        product: &str,
        check: impl FnOnce(&Self) -> io::Result<()>,
    ) -> io::Result<Self> {
        let (running, first) = Self::attach_inner(image, product, true)?;
        check(&running)?;
        crate::migration::validate(running.workspace()?)?;
        if first {
            let slot = running
                .workspace()?
                .parent()
                .ok_or_else(|| invalid("panel slot"))?;
            if !incomplete_start(slot)? {
                return Err(invalid("panel receipt changed"));
            }
            mark(slot, true)?;
        }
        Ok(running)
    }

    /// Display only local, known messages for the selected generation.
    /// An unreadable diagnostic must never block local work.
    pub fn update_notice(&self) -> Option<String> {
        self.workspace().ok()?;
        let report = read(&self.store, "last-update.json").ok()?;
        if report["active"] != self.state["active"] {
            return None;
        }
        let next = match report["result"].as_str()? {
            "installed" => "Update installed. Previous data retained.",
            "rollback" => {
                "Restored the previous version and data. Use Check now to choose another update."
            }
            "interrupted" | "claimed" => {
                "Update interrupted. Previous version and data kept. Use Check now to retry."
            }
            "startup-failed" => {
                "First startup failed. Previous version and data restored. Use Check now to retry."
            }
            "trial-failed" => {
                "Trial verification failed. Previous version and data kept. Use Check now to retry."
            }
            "expired" => {
                "The selected release changed. Use Check now to review the latest version."
            }
            "invalid" => {
                "The update could not be verified. Use Check now to review and download it again."
            }
            "busy" => "Update deferred. Save your work, close AE and run the updater again.",
            "offline" => {
                "Update deferred while offline. Reconnect and run the updater after closing AE."
            }
            _ => return None,
        };
        Some(format!("v{} · {next}", self.version()))
    }
}
