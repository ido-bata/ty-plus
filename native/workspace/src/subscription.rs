//! Change only the copied workspace's update subscription. No network access.
use crate::{files, lock};
use serde_json::{json, Value};
use std::{fs, io, path::Path, sync::Arc};

const NAME: &str = "settings/app.json";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    Stable,
    Beta,
    Insider,
}

impl Channel {
    pub fn key(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Beta => "beta",
            Self::Insider => "insider",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Subscription {
    pub current: Option<Channel>,
    source: Option<Arc<[u8]>>,
}

fn bytes(root: &Path) -> io::Result<Option<Arc<[u8]>>> {
    let path = match files::file(root, Path::new(NAME)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    fs::read(path).map(|data| Some(data.into()))
}

fn settings(source: Option<&[u8]>) -> io::Result<Value> {
    let Some(source) = source else {
        return Ok(json!({"version":2,"ui":{}}));
    };
    let mut app: Value = serde_json::from_slice(source).map_err(|_| files::invalid(NAME))?;
    if app.get("version").is_some_and(|value| value != 2) {
        return Err(files::invalid("settings version"));
    }
    let ui = app
        .as_object_mut()
        .ok_or_else(|| files::invalid(NAME))?
        .entry("ui")
        .or_insert_with(|| json!({}));
    if !ui.is_object() {
        return Err(files::invalid("UI settings"));
    }
    Ok(app)
}

impl Subscription {
    pub fn read(root: &Path) -> io::Result<Self> {
        let source = bytes(root)?;
        let document = settings(source.as_deref())?;
        let current = match document["ui"].get("updateChannel") {
            None => None,
            Some(value) => Some(
                [Channel::Stable, Channel::Beta, Channel::Insider]
                    .into_iter()
                    .find(|channel| Some(channel.key()) == value.as_str())
                    .ok_or_else(|| files::invalid("update channel"))?,
            ),
        };
        Ok(Self { source, current })
    }

    pub fn save(
        &self,
        root: &Path,
        channel: Channel,
        active: impl FnOnce() -> bool,
    ) -> io::Result<()> {
        let mut document = settings(self.source.as_deref())?;
        document["ui"]["updateChannel"] = channel.key().into();
        lock::snapshot(root, || {
            let folder = root.join("settings");
            match files::metadata(&folder) {
                Ok(info) if info.is_dir() => (),
                Err(error) if error.kind() == io::ErrorKind::NotFound => fs::create_dir(&folder)?,
                _ => return Err(files::invalid("settings folder")),
            }
            let mut staged = tempfile::NamedTempFile::new_in(folder)?;
            serde_json::to_writer(&mut staged, &document)?;
            staged.as_file().sync_all()?;
            if bytes(root)? != self.source || !active() {
                return Err(files::invalid("changed settings or closed panel"));
            }
            staged
                .persist(root.join(NAME))
                .map_err(|error| error.error)?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn subscription_preserves_user_settings_and_refuses_conflicts() {
        let dir = tempfile::tempdir().unwrap();
        let root = crate::migration::create(dir.path()).unwrap();
        let open = std::cell::Cell::new(true);
        let active = || open.get();
        let fresh = Subscription::read(&root).unwrap();
        assert_eq!(fresh.current, None);
        fresh.save(&root, Channel::Stable, active).unwrap();
        let path = root.join(NAME);
        let mut user = json!({"version":2,"ui":{"language":"ja","theme":"dark","updateChannel":"beta"},"plugin":{"id":12}});
        fs::write(&path, user.to_string()).unwrap();
        assert!(fresh.save(&root, Channel::Insider, active).is_err());
        let loaded = Subscription::read(&root).unwrap();
        assert_eq!(loaded.current, Some(Channel::Beta));
        open.set(false);
        assert!(loaded.save(&root, Channel::Insider, active).is_err());
        assert_eq!(files::document(&root, NAME).unwrap(), user);
        open.set(true);
        loaded.save(&root, Channel::Insider, active).unwrap();
        user["ui"]["updateChannel"] = json!("insider");
        assert_eq!(files::document(&root, NAME).unwrap(), user);
        assert_eq!(
            Subscription::read(&root).unwrap().current,
            Some(Channel::Insider)
        );
        for invalid in [
            "{",
            r#"{"version":3}"#,
            r#"{"ui":[]}"#,
            r#"{"ui":{"updateChannel":"preview"}}"#,
        ] {
            fs::write(&path, invalid).unwrap();
            assert!(Subscription::read(&root).is_err());
            assert!(loaded.save(&root, Channel::Beta, active).is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), invalid);
        }
    }
}
