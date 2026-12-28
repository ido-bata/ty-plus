//! Read-only mode for the installed native panel. URLs are derived from the
//! public release policy. Never open a workspace or run a pending CEP update.
use reqwest::{StatusCode, blocking::Client, header, redirect::Policy};
use sha2::{Digest, Sha256};
use std::{
    io::{self, Read, Write},
    time::Duration,
};
use url::Url;

const LIST: &str = "https://api.github.com/repos/ido-bata/ty-plus/releases?per_page=100";
const BASE: &str = "https://github.com/ido-bata/ty-plus/releases/download/";
const FEED_LIMIT: u64 = 8 << 20;
const ASSET_LIMIT: u64 = 256 << 20;

fn rejected() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "Invalid native release response",
    )
}

fn asset(version: &str, platform: &str, hash: &str) -> io::Result<String> {
    if version.len() > 80
        || version.is_empty()
        || !version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        || version.contains("..")
        || hash.len() != 64
        || !hash.bytes().all(|b| b.is_ascii_hexdigit())
        || hash.bytes().all(|b| b == b'0')
    {
        return Err(rejected());
    }
    let policy: serde_json::Value =
        serde_json::from_str(include_str!("../../../../native/delivery/policy.json"))?;
    let tag = format!("v{version}");
    let name = policy["archive"][platform]
        .as_str()
        .ok_or_else(rejected)?
        .replace("{tag}", &tag);
    Ok(format!("{BASE}{tag}/{name}"))
}

fn redirect(value: &str) -> io::Result<Url> {
    let url = Url::parse(value).map_err(|_| rejected())?;
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || !matches!(
            url.host_str(),
            Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com")
        )
    {
        return Err(rejected());
    }
    Ok(url)
}

fn receive(
    mut body: impl Read,
    declared: Option<u64>,
    limit: u64,
    expected: Option<&str>,
    mut sink: impl Write,
) -> io::Result<()> {
    if declared.is_some_and(|n| n == 0 || n > limit) {
        return Err(rejected());
    }
    let mut hash = Sha256::new();
    let mut total = 0;
    let mut buffer = [0u8; 32768];
    loop {
        let n = body.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > limit {
            return Err(rejected());
        }
        hash.update(&buffer[..n]);
        sink.write_all(&buffer[..n])?;
    }
    // The parent waits for both complete output and a successful process exit.
    if total == 0
        || declared.is_some_and(|size| size != total)
        || expected.is_some_and(|value| format!("{:x}", hash.finalize()) != value)
    {
        return Err(rejected());
    }
    sink.flush()
}

fn get(
    client: &Client,
    url: &str,
    limit: u64,
    hash: Option<&str>,
    sink: impl Write,
) -> io::Result<()> {
    let mut response = client.get(url).send().map_err(|_| rejected())?;
    if hash.is_some() && response.status().is_redirection() {
        let next = redirect(
            response
                .headers()
                .get(header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(rejected)?,
        )?;
        response = client.get(next).send().map_err(|_| rejected())?;
    }
    if response.status() != StatusCode::OK {
        return Err(rejected());
    }
    let declared = response.content_length();
    receive(response, declared, limit, hash, sink)
}

// Release creation order is not version order. Preserve the CEP limit of five
// pages, but fail closed if a required page is interrupted during approval.
fn listing(mut fetch: impl FnMut(&str) -> io::Result<Vec<u8>>) -> io::Result<Vec<u8>> {
    let mut all = Vec::new();
    for number in 1..=5 {
        let url = if number == 1 {
            LIST.to_owned()
        } else {
            format!("{LIST}&page={number}")
        };
        let page: Vec<serde_json::Value> = serde_json::from_slice(&fetch(&url)?)?;
        let size = page.len();
        if size > 100 {
            return Err(rejected());
        }
        for mut row in page {
            row.as_object_mut().ok_or_else(rejected)?.retain(|k, _| {
                matches!(
                    k.as_str(),
                    "tag_name" | "draft" | "prerelease" | "published_at" | "html_url" | "assets"
                )
            });
            if let Some(files) = row
                .get_mut("assets")
                .and_then(serde_json::Value::as_array_mut)
            {
                for file in files {
                    file.as_object_mut().ok_or_else(rejected)?.retain(|k, _| {
                        matches!(
                            k.as_str(),
                            "name" | "state" | "browser_download_url" | "digest"
                        )
                    });
                }
            }
            all.push(row);
        }
        if size != 100 {
            break;
        }
    }
    let bytes = serde_json::to_vec(&all)?;
    if bytes.len() as u64 > FEED_LIMIT {
        return Err(rejected());
    }
    Ok(bytes)
}

pub fn run(args: Vec<String>) -> io::Result<()> {
    if args == ["describe"] || args.first().is_some_and(|a| a == "trial") {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../../../package.json"))?;
        let mut description = serde_json::json!({
            "productVersion": package["version"].as_str().ok_or_else(rejected)?,
            "protocolVersion": ty_plus_protocol::CURRENT_PROTOCOL_VERSION,
            "platform": std::env::consts::OS,
            "architecture": std::env::consts::ARCH,
            "actions": ["feed", "archive"]
        });
        if args[0] == "trial" {
            let [_, challenge] = args.as_slice() else {
                return Err(rejected());
            };
            if challenge.len() != 64 || !challenge.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(rejected());
            }
            // main has already checked this digest against the running image.
            // The opaque challenge supplies no file path, URL or write ability.
            let digest = std::env::var("TY_PLUS_WORKER_ARTIFACT_SHA256").map_err(|_| rejected())?;
            description["trial"] = serde_json::json!(challenge);
            description["worker"] = serde_json::json!(digest);
        }
        return io::stdout()
            .lock()
            .write_all(&serde_json::to_vec(&description)?);
    }
    let client = Client::builder()
        .user_agent("ty-plus-native")
        .no_proxy()
        .redirect(Policy::none())
        .https_only(true)
        .timeout(Duration::from_secs(55))
        .build()
        .map_err(|_| rejected())?;
    match args.as_slice() {
        [name] if name == "feed" => {
            let body = listing(|url| {
                let mut bytes = Vec::new();
                get(&client, url, FEED_LIMIT, None, &mut bytes)?;
                Ok(bytes)
            })?;
            io::stdout().lock().write_all(&body)
        }
        [name, version, sha] if name == "archive" => {
            let url = asset(version, std::env::consts::OS, sha)?;
            get(&client, &url, ASSET_LIMIT, Some(sha), io::stdout().lock())
        }
        _ => Err(rejected()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn look_past_a_full_insider_page_and_fail_closed_on_disconnect() {
        let full = serde_json::to_vec(&vec![
            serde_json::json!({"tag_name":"v1.1.0-insider.1"});
            100
        ])
        .unwrap();
        let result = listing(|url| {
            if url == LIST {
                return Ok(full.clone());
            }
            assert_eq!(url, format!("{LIST}&page=2"));
            Ok(br#"[{"tag_name":"v1.0.0","body":"ignored"}]"#.to_vec())
        })
        .unwrap();
        let parsed: serde_json::Value = serde_json::from_slice(&result).unwrap();
        assert_eq!(parsed[100], serde_json::json!({"tag_name":"v1.0.0"}));
        assert!(
            listing(|url| if url == LIST {
                Ok(full.clone())
            } else {
                Err(rejected())
            })
            .is_err()
        );
    }
    #[test]
    fn never_fetch_cep_assets_or_follow_an_untrusted_redirect() {
        let sha = "ac".repeat(32);
        assert_eq!(
            asset("0.15.0-beta.1", "windows", &sha).unwrap(),
            format!("{BASE}v0.15.0-beta.1/ty-plus-v0.15.0-beta.1-native-windows-x64.zip")
        );
        for bad in ["../download", "0.1.0#fragment", "v0?token", ""] {
            assert!(asset(bad, "macos", &sha).is_err());
        }
        assert!(asset("0.15.0", "linux", &sha).is_err());
        assert!(redirect("https://release-assets.githubusercontent.com/path?signature=a").is_ok());
        for bad in [
            "http://objects.githubusercontent.com/path",
            "https://github.com/path",
            "https://objects.githubusercontent.com.attacker.invalid/path",
            "https://user@objects.githubusercontent.com/path",
            "https://objects.githubusercontent.com:444/path",
        ] {
            assert!(redirect(bad).is_err());
        }
    }

    #[test]
    fn enforce_stream_size_declared_length_and_digest_before_success() {
        let bytes = b"fixture";
        let sha = format!("{:x}", Sha256::digest(bytes));
        let mut out = vec![];
        receive(&bytes[..], Some(7), 7, Some(&sha), &mut out).unwrap();
        assert_eq!(out, bytes);
        for (length, limit, expected) in [
            (None, 6, sha.as_str()),
            (Some(8), 8, &sha),
            (Some(7), 8, "bad"),
        ] {
            assert!(receive(&bytes[..], length, limit, Some(expected), io::sink()).is_err());
        }
        assert!(receive(&[][..], None, 8, None, io::sink()).is_err());
    }
}
