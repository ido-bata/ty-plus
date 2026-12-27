//! The official notification feed is independent of catalog availability.
//! All network and persistence calls run on the panel's background thread.
use crate::{catalog::directory, selected_root, Failed};
use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, Read, Write},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    time::SystemTime,
};
use ty_plus_workspace::{checked_file, presets::with_snapshot};

const CACHE: &str = "cache/notifications.json";
const LIMIT: u64 = 1_048_576;

#[derive(Clone, Debug)]
pub struct Notice {
    row: Value,
    pub read: bool,
}

impl Notice {
    pub fn id(&self) -> &str {
        self.row["notificationId"]
            .as_str()
            .expect("validated notice id")
    }
    pub fn name(&self) -> &str {
        self.row["name"].as_str().unwrap_or_default()
    }
    pub fn details(&self) -> String {
        ["severity", "publishedAt", "summary", "url"]
            .iter()
            .filter_map(|k| self.row[*k].as_str())
            .collect::<Vec<_>>()
            .join("\n")
    }
}

#[derive(Debug)]
pub struct Inbox {
    pub items: Vec<Notice>,
    pub offline: bool,
}

pub enum Action {
    Load,
    Refresh,
    Read(Notice),
}

fn unavailable() -> Failed {
    Failed::Unchanged("Cannot update notification cache. Check the workspace.".into())
}

fn parse(feed: &Value, now: DateTime<Utc>) -> Option<Vec<Value>> {
    if feed["schema"] != "ty-plus.notification-feed/1" {
        return None;
    }
    let mut seen = BTreeSet::new();
    let mut items = Vec::new();
    for entry in feed["items"].as_array()? {
        let Some(id) = entry["id"].as_str().filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some(name) = entry["title"].as_str().filter(|s| !s.trim().is_empty()) else {
            continue;
        };
        if !matches!(
            entry["severity"].as_str(),
            Some("info" | "warning" | "critical")
        ) || !entry["publishedAt"].is_string()
            || entry.get("summary").is_some_and(|s| !s.is_string())
            || entry
                .get("url")
                .is_some_and(|v| !v.as_str().is_some_and(|s| s.starts_with("https://")))
            || entry.get("expiresAt").is_some_and(|v| {
                v.as_str()
                    .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                    .is_none_or(|d| d <= now)
            })
            || !seen.insert(id)
        {
            continue;
        }
        let mut row = json!({"notificationId":id,"name":name});
        for field in ["severity", "publishedAt", "summary", "url"] {
            if let Some(value) = entry.get(field) {
                row[field] = value.clone()
            }
        }
        items.push(row);
    }
    Some(items)
}

#[cfg(target_os = "macos")]
fn fetch() -> Option<Value> {
    use std::process::{Command, Stdio};
    let mut child = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "--proto",
            "=https",
            "--max-time",
            "10",
            "--max-filesize",
            "1048576",
            "--fail",
            "--silent",
            "--header",
            "Accept: application/json",
            "https://ty-plus.app/feeds/notifications.json",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut bytes = Vec::new();
    let read = child.stdout.take()?.take(LIMIT + 1).read_to_end(&mut bytes);
    if !child.wait().ok()?.success() || read.is_err() || bytes.len() as u64 > LIMIT {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

#[cfg(not(target_os = "macos"))]
fn fetch() -> Option<Value> {
    None
}

fn load(root: &Path) -> Result<Value, Failed> {
    let path = match checked_file(root, Path::new(CACHE)) {
        Ok(path) => path,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Ok(json!({"items":[],"readAtById":{}}))
        }
        Err(_) => return Err(unavailable()),
    };
    let mut bytes = Vec::new();
    fs::File::open(path)
        .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|_| unavailable())?;
    if bytes.len() as u64 > LIMIT {
        return Err(unavailable());
    }
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| unavailable())?;
    if !value["items"].is_array() || !value["readAtById"].is_object() {
        return Err(unavailable());
    }
    Ok(value)
}

impl Action {
    pub fn run(self, root: &Path, cancel: &AtomicBool) -> Result<Inbox, Failed> {
        self.execute(root, cancel, fetch)
    }

    #[doc(hidden)]
    pub fn execute(
        self,
        root: &Path,
        cancel: &AtomicBool,
        remote: impl FnOnce() -> Option<Value>,
    ) -> Result<Inbox, Failed> {
        if cancel.load(Ordering::Acquire) {
            return Err(Failed::Expired);
        }
        let root = selected_root(root)?;
        let refreshing = matches!(self, Self::Refresh);
        let now = DateTime::<Utc>::from(SystemTime::now());
        let incoming = if refreshing {
            remote().and_then(|feed| parse(&feed, now))
        } else {
            None
        };
        if cancel.load(Ordering::Acquire) {
            return Err(Failed::Unchanged(
                "Cancelled. Cached notices are unchanged.".into(),
            ));
        }
        let offline = refreshing && incoming.is_none();
        with_snapshot(&root, || {
            let mut saved = load(&root)?;
            let mut update = false;
            if let Some(items) = incoming {
                saved["items"] = Value::Array(items);
                update = true;
            }
            if let Self::Read(notice) = self {
                let id = notice.row["notificationId"]
                    .as_str()
                    .ok_or_else(unavailable)?;
                if !saved["items"]
                    .as_array()
                    .ok_or_else(unavailable)?
                    .contains(&notice.row)
                {
                    return Err(Failed::Changed);
                }
                if !saved["readAtById"][id].is_string() {
                    saved["readAtById"][id] =
                        now.to_rfc3339_opts(SecondsFormat::Millis, true).into();
                    update = true;
                }
            }
            if update {
                if cancel.load(Ordering::Acquire) {
                    return Err(Failed::Expired);
                }
                selected_root(&root)?;
                let cache = directory(&root, "cache")?;
                let bytes = serde_json::to_vec(&saved).map_err(|_| unavailable())?;
                if bytes.len() as u64 > LIMIT {
                    return Err(unavailable());
                }
                let mut temp = tempfile::NamedTempFile::new_in(cache).map_err(|_| unavailable())?;
                temp.write_all(&bytes)
                    .and_then(|()| temp.as_file().sync_all())
                    .map_err(|_| unavailable())?;
                temp.persist(root.join(CACHE)).map_err(|_| unavailable())?;
            }
            let items = saved["items"]
                .as_array()
                .ok_or_else(unavailable)?
                .iter()
                .filter_map(|row| {
                    let id = row["notificationId"].as_str()?;
                    row["name"].as_str()?;
                    Some(Notice {
                        row: row.clone(),
                        read: saved["readAtById"][id].is_string(),
                    })
                })
                .collect();
            Ok(Inbox { items, offline })
        })
        .map_err(|_| unavailable())?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserve_reads_and_cached_items_offline_and_ignore_unsafe_feed_entries() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path();
        fs::write(path.join(".ty-plus-test-copy"), []).unwrap();
        fs::create_dir(path.join("cache")).unwrap();
        fs::write(
            path.join(CACHE),
            json!({"items":[],"readAtById":{"old":"2024-01-01"},"extra":true}).to_string(),
        )
        .unwrap();
        let item = json!({"id":"n1","title":"Notice","severity":"info","publishedAt":"2026-01-01T00:00:00Z","summary":"Details"});
        let mut expired = item.clone();
        expired["id"] = json!("expired");
        expired["expiresAt"] = json!("2000-01-01T00:00:00Z");
        let mut bad = item.clone();
        bad["id"] = json!("bad");
        bad["url"] = json!("http://example.invalid");
        let feed = json!({"schema":"ty-plus.notification-feed/1","items":[expired,bad,item]});
        let cancel = AtomicBool::new(false);
        let mut inbox = Action::Refresh
            .execute(path, &cancel, || Some(feed))
            .unwrap();
        assert_eq!(inbox.items.len(), 1);
        let notice = inbox.items.remove(0);
        assert!(!notice.read);
        assert!(notice.details().contains("Details"));
        Action::Read(notice).run(path, &cancel).unwrap();
        let cached = Action::Refresh.execute(path, &cancel, || None).unwrap();
        assert!(cached.offline && cached.items[0].read);
        assert_eq!(cached.items[0].name(), "Notice");
        let data = load(path).unwrap();
        assert_eq!(data["readAtById"]["old"], "2024-01-01");
        assert_eq!(data["extra"], true);
        let after = Action::Refresh
            .execute(path, &cancel, || Some(json!({"schema":"unknown"})))
            .unwrap();
        assert!(after.offline && after.items[0].read);
        fs::write(path.join(CACHE), b"bad").unwrap();
        assert!(Action::Load.run(path, &cancel).is_err());
        assert_eq!(fs::read(path.join(CACHE)).unwrap(), b"bad");
    }
}
