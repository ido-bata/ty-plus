//! Read the policy checked against the release tooling without embedding its runtime.
use semver::Version;
use serde_json::Value;
use std::sync::OnceLock;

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

#[derive(Debug)]
pub struct Candidate {
    pub(crate) version: Version,
    pub(crate) target: Target,
    url: String,
    sha256: String,
}

impl Candidate {
    /// Only the exact uploaded asset on the selected public release is eligible.
    /// This describes a download, not a verified installation.
    pub fn select(
        release: &Value,
        subscription: &str,
        installed: &str,
        target: Target,
    ) -> Option<Self> {
        let tag = release["tag_name"].as_str()?;
        let (candidate, channel) = version(tag.strip_prefix('v')?)?;
        let accepted = policy()["subscriptions"].get(subscription)?.as_array()?;
        if !accepted.iter().any(|item| item == channel)
            || candidate <= version(installed)?.0
            || release["draft"] != false
            || release["prerelease"] != (channel != "stable")
            || release["published_at"].as_str()?.trim().is_empty()
            || release["html_url"] != format!("{RELEASES}/tag/{tag}")
        {
            return None;
        }
        let name = policy()["archive"][target.platform()]
            .as_str()?
            .replace("{tag}", tag);
        let mut matching = release["assets"]
            .as_array()?
            .iter()
            .filter(|a| a["name"] == name);
        let asset = matching.next()?;
        let url = format!("{RELEASES}/download/{tag}/{name}");
        let hash = asset["digest"].as_str()?.strip_prefix("sha256:")?;
        if matching.next().is_some()
            || asset["state"] != "uploaded"
            || asset["browser_download_url"] != url
            || hash.len() != 64
            || !hash.bytes().all(|b| b.is_ascii_hexdigit())
            || hash.bytes().all(|b| b == b'0')
        {
            return None;
        }
        Some(Self {
            version: candidate,
            target,
            url,
            sha256: hash.to_ascii_lowercase(),
        })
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
