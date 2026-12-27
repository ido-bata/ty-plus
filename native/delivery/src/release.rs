//! Read the policy checked against the release tooling without embedding its runtime.
use semver::Version;
use serde_json::Value;
use std::{collections::BTreeMap, io, sync::OnceLock};

use crate::invalid;

const RELEASES: &str = "https://github.com/ido-bata/ty-plus/releases";
const MAX_SAFE: u64 = (1 << 53) - 1;

fn policy() -> &'static Value {
    static POLICY: OnceLock<Value> = OnceLock::new();
    POLICY.get_or_init(|| serde_json::from_str(include_str!("../policy.json")).unwrap())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Target {
    MacArm64,
    MacX64,
    WindowsX64,
}

impl Target {
    pub fn current() -> io::Result<Self> {
        match (std::env::consts::OS, std::env::consts::ARCH) {
            ("macos", "aarch64") => Ok(Self::MacArm64),
            ("macos", "x86_64") => Ok(Self::MacX64),
            ("windows", "x86_64") => Ok(Self::WindowsX64),
            _ => Err(io::Error::new(
                io::ErrorKind::Unsupported,
                "Unsupported native update target.",
            )),
        }
    }

    pub fn architecture(self) -> &'static str {
        match self {
            Self::MacArm64 => "aarch64",
            Self::MacX64 | Self::WindowsX64 => "x86_64",
        }
    }

    pub fn platform(self) -> &'static str {
        match self {
            Self::MacArm64 | Self::MacX64 => "macos",
            Self::WindowsX64 => "windows",
        }
    }
}

fn version(text: &str) -> Option<(Version, &str)> {
    let parsed = Version::parse(text).ok()?;
    if !parsed.build.is_empty()
        || [parsed.major, parsed.minor, parsed.patch]
            .into_iter()
            .any(|n| n > MAX_SAFE)
    {
        return None;
    }
    let channel = match text.split_once('-') {
        None => "stable",
        Some((_, pre)) => {
            let (channel, n) = pre.split_once('.')?;
            if channel == "stable" || n.parse::<u64>().ok()? > MAX_SAFE {
                return None;
            }
            channel
        }
    };
    policy()["subscriptions"].get(channel)?;
    Some((parsed, channel))
}

pub(crate) fn channel(settings: &Value, installed: &str) -> io::Result<String> {
    let (_, default) = version(installed).ok_or_else(|| invalid("installed version"))?;
    if !settings.is_object() || settings.get("ui").is_some_and(|v| !v.is_object()) {
        return Err(invalid("workspace settings"));
    }
    match settings["ui"].get("updateChannel") {
        None => Ok(default.to_owned()),
        Some(value) => value
            .as_str()
            .filter(|name| policy()["subscriptions"].get(*name).is_some())
            .map(str::to_owned)
            .ok_or_else(|| invalid("update channel")),
    }
}

#[derive(Debug)]
pub struct Candidate {
    pub(crate) version: Version,
    pub(crate) target: Target,
    url: String,
    sha256: String,
}

impl Candidate {
    pub(crate) fn latest(
        releases: &Value,
        subscription: &str,
        installed: &str,
        target: Target,
    ) -> io::Result<Option<Self>> {
        let entries = releases.as_array().ok_or_else(|| invalid("release feed"))?;
        let mut available = BTreeMap::new();
        for release in entries {
            if let Some(candidate) = Self::select(release, subscription, installed, target) {
                if available
                    .insert(candidate.version.clone(), candidate)
                    .is_some()
                {
                    return Err(invalid("duplicate release"));
                }
            }
        }
        Ok(available.pop_last().map(|(_, candidate)| candidate))
    }

    fn archive_name(tag: &str, target: Target) -> Option<String> {
        Some(
            policy()["archive"][target.platform()]
                .as_str()?
                .replace("{tag}", tag),
        )
    }

    /// Reconstruct the only permissible URL from local approval data. This
    /// does not assert that the release exists or is still publicly available.
    pub(crate) fn archive(
        text: &str,
        hash: &str,
        subscription: &str,
        installed: &str,
        target: Target,
    ) -> Option<Self> {
        let (candidate, channel) = version(text)?;
        let accepted = policy()["subscriptions"].get(subscription)?.as_array()?;
        if !accepted.iter().any(|item| item == channel)
            || candidate <= version(installed)?.0
            || hash.len() != 64
            || !hash.bytes().all(|b| b.is_ascii_hexdigit())
            || hash.bytes().all(|b| b == b'0')
        {
            return None;
        }
        let tag = format!("v{text}");
        let name = Self::archive_name(&tag, target)?;
        Some(Self {
            version: candidate,
            target,
            url: format!("{RELEASES}/download/{tag}/{name}"),
            sha256: hash.to_ascii_lowercase(),
        })
    }

    /// Only the exact uploaded asset on the selected public release is eligible.
    /// This describes a download, not a verified installation.
    pub fn select(
        release: &Value,
        subscription: &str,
        installed: &str,
        target: Target,
    ) -> Option<Self> {
        let tag = release["tag_name"].as_str()?;
        let text = tag.strip_prefix('v')?;
        if release["draft"] != false
            || release["prerelease"] != text.contains('-')
            || release["published_at"].as_str()?.trim().is_empty()
            || release["html_url"] != format!("{RELEASES}/tag/{tag}")
        {
            return None;
        }
        let name = Self::archive_name(tag, target)?;
        let mut matching = release["assets"]
            .as_array()?
            .iter()
            .filter(|a| a["name"] == name);
        let asset = matching.next()?;
        let hash = asset["digest"].as_str()?.strip_prefix("sha256:")?;
        let candidate = Self::archive(text, hash, subscription, installed, target)?;
        if matching.next().is_some()
            || asset["state"] != "uploaded"
            || asset["browser_download_url"] != candidate.url()
        {
            return None;
        }
        Some(candidate)
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn sha256(&self) -> &str {
        &self.sha256
    }

    pub fn version(&self) -> &Version {
        &self.version
    }

    pub fn target(&self) -> Target {
        self.target
    }
}
