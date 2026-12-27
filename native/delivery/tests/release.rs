use serde_json::{json, Value};
use ty_plus_delivery::{Candidate, Target};

fn release(version: &str, system: &str) -> Value {
    let tag = format!("v{version}");
    let name = format!("ty-plus-{tag}-native-{system}.zip");
    let base = "https://github.com/ido-bata/ty-plus/releases";
    json!({
        "draft": false, "prerelease": version.contains('-'), "tag_name": tag,
        "html_url": format!("{base}/tag/{tag}"), "published_at": "2026-12-21T12:00:00Z",
        "assets": [{"name": name, "state":"uploaded",
            "browser_download_url": format!("{base}/download/{tag}/{name}"),
            "digest": format!("sha256:{}", "ab".repeat(32))}]
    })
}

#[test]
fn subscriptions_filter_versions_and_share_one_universal_archive() {
    for (version, expected) in [
        ("0.15.0", [true, true, true]),
        ("0.15.0-beta.2", [false, true, true]),
        ("0.15.0-insider.3", [false, false, true]),
    ] {
        for (channel, accepted) in ["stable", "beta", "insider"].into_iter().zip(expected) {
            let mac = release(version, "macos-universal");
            let win = release(version, "windows-x64");
            for cpu in [Target::MacArm64, Target::MacX64, Target::WindowsX64] {
                let (right, wrong) = if cpu == Target::WindowsX64 {
                    (&win, &mac)
                } else {
                    (&mac, &win)
                };
                let check = |entry| Candidate::select(entry, channel, "0.14.0", cpu);
                assert_eq!(check(right).is_some(), accepted);
                assert!(check(wrong).is_none());
            }
        }
    }
}

#[test]
fn refuse_downgrades_invalid_versions_and_ambiguous_provenance() {
    let check =
        |entry: &Value| Candidate::select(entry, "insider", "0.15.0-beta.2", Target::MacArm64);
    let fixture = |version| release(version, "macos-universal");
    for version in [
        "0.14.0",
        "0.15.0-beta.2",
        "0.15.0-beta.01",
        "0.15.0-rc.1",
        "0.15.0-foo",
        "0.15.0-beta.latest",
        "0.15.0-beta.3+dev",
        "0.15.0+dev",
        "0.15.0-insider.1.2",
    ] {
        assert!(check(&fixture(version)).is_none(), "{version}");
    }
    let valid = fixture("0.15.0-beta.10");
    assert!(check(&valid).is_some());
    for (key, bad) in [
        ("/assets/0/name", json!("ty-plus-v0.15.0-beta.10-macos.zxp")),
        ("/assets/0/name", json!("ty-plus-v0.15.0-beta.10-macos.zip")),
        (
            "/assets/0/browser_download_url",
            json!("https://github.com/unrelated.zip"),
        ),
        ("/assets/0/digest", json!("sha256:123")),
        ("/assets/0/state", json!("open")),
        ("/published_at", Value::Null),
        ("/html_url", json!("https://github.com/unrelated")),
        ("/draft", json!(true)),
        ("/prerelease", json!(false)),
    ] {
        let mut entry = valid.clone();
        *entry.pointer_mut(key).unwrap() = bad;
        assert!(check(&entry).is_none(), "{key}");
    }
    let mut duplicate = valid.clone();
    duplicate["assets"]
        .as_array_mut()
        .unwrap()
        .push(valid["assets"][0].clone());
    assert!(check(&duplicate).is_none());
}
