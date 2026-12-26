//! Tiny structurally representative headers. They are deliberately neither loadable nor signed.
use crate::{digest, Target};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    io::{Cursor, Write},
};
use zip::{write::SimpleFileOptions, ZipWriter};

pub const PIN: &str = "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";
pub const MAC: &str = "TyPlus.bundle/Contents/MacOS/TyPlus";
pub const WIN: &str = "TyPlus.aex";

fn image(target: Target, plugin: bool) -> Vec<u8> {
    if target == Target::WindowsX64 {
        let mut buf = vec![0; 256];
        buf[..2].copy_from_slice(b"MZ");
        buf[60] = 64;
        buf[64..70].copy_from_slice(b"PE\0\0\x64\x86");
        buf[84] = 112;
        buf[86] = 2;
        buf[87] = if plugin { 32 } else { 0 };
        buf[88..90].copy_from_slice(&0x20bu16.to_le_bytes());
        return buf;
    }
    let mut buf = vec![0; 160];
    buf[..8].copy_from_slice(b"\xca\xfe\xba\xbe\0\0\0\x02");
    for (pos, start, cpu) in [(8, 64usize, 0x0100000cu32), (28, 96, 0x01000007)] {
        buf[pos..pos + 4].copy_from_slice(&cpu.to_be_bytes());
        buf[pos + 11] = start as u8;
        buf[pos + 15] = 32;
        buf[start..start + 4].copy_from_slice(b"\xcf\xfa\xed\xfe");
        buf[start + 4..start + 8].copy_from_slice(&cpu.to_le_bytes());
        buf[start + 12] = if plugin { 8 } else { 2 };
    }
    buf
}

pub type Files = BTreeMap<String, Vec<u8>>;

pub fn package(target: Target, version: &str) -> Files {
    let mac = target != Target::WindowsX64;
    let platform = target.platform();
    let plugin = image(target, true);
    let worker = image(target, false);
    let hash = digest(&worker);
    let resources = if mac {
        "TyPlus.bundle/Contents/Resources/"
    } else {
        ""
    };
    let extension = if mac { "" } else { ".exe" };
    let executable = format!("worker/versions/{hash}/{platform}/operation-worker{extension}");
    let core = version.split('-').next().unwrap();
    let schema: Value = serde_json::from_str(include_str!(
        "../../../rust/crates/protocol/generated/wire.schema.json"
    ))
    .unwrap();
    let mut methods = schema["canonicalMethods"].as_array().unwrap().clone();
    methods.sort_by_key(|id| id.as_str().unwrap().to_owned());
    let info = json!({
        "productVersion": core, "extensionVersion": core, "trust":{"mode":"release"},
        "protocolVersion": schema["protocolVersion"], "capabilities": methods,
        "workers":{(platform):{
            "relativePath":executable,"sha256":hash,
            "signature":{"algorithm":if mac {"codesign"} else {"authenticode"},
                         "certificateSha256":PIN,"value":"signed"}
        }}
    });
    let meta = json!({
        "format":"ty-plus.native/1", "releaseVersion":version, "platform":platform,
        "profile":"release", "e2e":false, "plugin":digest(&plugin), "worker":hash
    });
    let mut files = Files::from([
        ("native.json".into(), meta.to_string().into_bytes()),
        ("LICENSE".into(), b"MIT".to_vec()),
        ("THIRD-PARTY-NOTICES.md".into(), b"Notices".to_vec()),
        (if mac { MAC } else { WIN }.into(), plugin),
        (
            format!("{resources}worker/manifest.json"),
            info.to_string().into_bytes(),
        ),
        (format!("{resources}{executable}"), worker),
    ]);
    if mac {
        for (name, content) in [
            (
                "Info.plist",
                "<key>CFBundleExecutable</key><string>TyPlus</string>",
            ),
            ("PkgInfo", "AEgxFXTC"),
            ("Resources/TyPlus.rsrc", "PiPL"),
            ("_CodeSignature/CodeResources", "Seal"),
        ] {
            files.insert(
                format!("TyPlus.bundle/Contents/{name}"),
                content.as_bytes().to_vec(),
            );
        }
    }
    files
}

pub fn archive(target: Target, version: &str, files: Files) -> (Value, Vec<u8>) {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in files {
        zip.start_file(name, SimpleFileOptions::default()).unwrap();
        zip.write_all(&bytes).unwrap();
    }
    let raw = zip.finish().unwrap().into_inner();
    let base = "https://github.com/ido-bata/ty-plus/releases";
    let target_name = if target == Target::WindowsX64 {
        "windows-x64"
    } else {
        "macos-universal"
    };
    let name = format!("ty-plus-v{version}-native-{target_name}.zip");
    let release = json!({"tag_name":format!("v{version}"), "draft":false,
        "prerelease":version.contains('-'), "html_url":format!("{base}/tag/v{version}"),
        "published_at":"2026-12-21T00:00:00Z","assets":[{"name":name,
        "browser_download_url":format!("{base}/download/v{version}/{name}"),
        "digest":format!("sha256:{}",digest(&raw)),"state":"uploaded"}]});
    (release, raw)
}
