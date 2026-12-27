//! Resolve a signed, content-addressed executable next to the loaded panel.
use super::{digest, is_digest, Failed, Method, CURRENT_PROTOCOL_VERSION};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    process::{Command, Stdio},
};
use ty_plus_workspace::{checked_file, generation::Running};

pub(super) fn version() -> String {
    let package: Value =
        serde_json::from_str(include_str!("../../../../package.json")).expect("package metadata");
    package["version"]
        .as_str()
        .expect("package version")
        .to_owned()
}

fn untrusted() -> Failed {
    Failed::Unchanged("Check the bundled operation worker and its release signature.".into())
}

pub(super) fn signature(block: &Value, windows: bool) -> bool {
    block["signature"]["algorithm"] == if windows { "authenticode" } else { "codesign" }
        && block["signature"]["value"]
            .as_str()
            .is_some_and(|s| !s.trim().is_empty())
        && block["signature"]["certificateSha256"]
            .as_str()
            .is_some_and(is_digest)
}

pub(super) fn artifact(manifest: &Value, windows: bool) -> Result<(String, String), Failed> {
    let platform = if windows { "windows" } else { "macos" };
    let exe = if windows {
        "operation-worker.exe"
    } else {
        "operation-worker"
    };
    let file = &manifest["workers"][platform];
    let sha = file["sha256"]
        .as_str()
        .filter(|s| is_digest(s))
        .ok_or_else(untrusted)?
        .to_ascii_lowercase();
    let path = format!("worker/versions/{sha}/{platform}/{exe}");
    let methods = manifest["capabilities"].as_array().ok_or_else(untrusted)?;
    // The manifest stores schema capability IDs, not dotted wire names.
    let required: BTreeSet<_> = Method::all()
        .iter()
        .map(|m| m.wire_name().replace(['.', '-'], "_"))
        .collect();
    let product = version();
    if manifest["productVersion"] != product
        || manifest["extensionVersion"] != product
        || manifest["protocolVersion"] != json!(CURRENT_PROTOCOL_VERSION)
        || methods.len() != required.len()
        || methods
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect::<BTreeSet<_>>()
            != required
        || manifest["trust"]["mode"] != "release"
        || manifest["trust"].get("signature").is_some_and(|declared| {
            !signature(&manifest["trust"], windows)
                || !declared["certificateSha256"]
                    .as_str()
                    .zip(file["signature"]["certificateSha256"].as_str())
                    .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
        })
        || manifest["workers"].as_object().is_none_or(|v| v.len() != 1)
        || file["relativePath"] != path
        || !signature(file, windows)
    {
        return Err(untrusted());
    }
    Ok((path, sha))
}

// Refuse scripts or the wrong target before spawn. The worker also checks its embedded identity.
pub(super) fn executable(mut file: impl Read + Seek, windows: bool) -> io::Result<bool> {
    if windows {
        return pe(file, false);
    }
    let length = file.seek(SeekFrom::End(0))?;
    file.rewind()?;
    let mut head = [0u8; 64];
    file.read_exact(&mut head)?;
    if head[..4] != [0xca, 0xfe, 0xba, 0xbe] {
        return Ok(false);
    }
    let count = u32::from_be_bytes(head[4..8].try_into().unwrap());
    if !(2..=16).contains(&count) {
        return Ok(false);
    }
    let mut arches = BTreeSet::new();
    for index in 0..count {
        file.seek(SeekFrom::Start(8 + u64::from(index) * 20))?;
        file.read_exact(&mut head[..20])?;
        let field = |i: usize| u32::from_be_bytes(head[i..i + 4].try_into().unwrap());
        let cpu = field(0);
        let offset = u64::from(field(8));
        let size = u64::from(field(12));
        if size < 32 || offset < 8 + u64::from(count) * 20 || offset + size > length {
            return Ok(false);
        }
        file.seek(SeekFrom::Start(offset))?;
        file.read_exact(&mut head[..16])?;
        if head[..4] != [0xcf, 0xfa, 0xed, 0xfe]
            || head[4..8] != cpu.to_le_bytes()
            || head[12..16] != 2u32.to_le_bytes()
        {
            return Ok(false);
        }
        arches.insert(cpu);
    }
    Ok(arches.contains(&0x0100_0007) && arches.contains(&0x0100_000c))
}

fn pe(mut file: impl Read + Seek, plugin: bool) -> io::Result<bool> {
    let length = file.seek(SeekFrom::End(0))?;
    file.rewind()?;
    let mut head = [0u8; 64];
    file.read_exact(&mut head)?;
    let offset = u64::from(u32::from_le_bytes(head[60..64].try_into().unwrap()));
    if &head[..2] != b"MZ" || offset < 64 || offset + 26 > length {
        return Ok(false);
    }
    file.seek(SeekFrom::Start(offset))?;
    file.read_exact(&mut head[..26])?;
    let optional = u64::from(u16::from_le_bytes([head[20], head[21]]));
    Ok(&head[..6] == b"PE\0\0\x64\x86"
        && optional >= 112
        && offset + 24 + optional <= length
        && head[22] & 2 != 0
        && (head[23] & 0x20 != 0) == plugin
        && head[24..26] == [0x0b, 0x02])
}

// The manifest is not a trust root. Bind its digest to the signed bundle
// containing this plugin and to the exact copy we are about to launch.
#[cfg(target_os = "macos")]
fn verify_origin(
    resources: &Path,
    copy: &Path,
    scratch: &Path,
    manifest: &Value,
) -> Result<(), Failed> {
    let bundle = resources
        .parent()
        .filter(|p| p.ends_with("Contents"))
        .and_then(Path::parent)
        .ok_or_else(untrusted)?;
    let certificate = |file: &Path| -> Result<String, Failed> {
        let work = tempfile::tempdir_in(scratch).map_err(|_| untrusted())?;
        let inspect = |args: &[&str]| {
            Command::new("/usr/bin/codesign")
                .args(args)
                .arg(file)
                .current_dir(work.path())
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|s| s.success())
        };
        if !inspect(&[
            "--verify",
            "--strict",
            "--all-architectures",
            "-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists",
        ]) || !inspect(&["-d", "--extract-certificates"])
        {
            return Err(untrusted());
        }
        digest(&work.path().join("codesign0")).map_err(|_| untrusted())
    };
    verify_pair(bundle, copy, &manifest["workers"]["macos"], certificate)
}

#[cfg(any(target_os = "macos", all(windows, target_arch = "x86_64"), test))]
fn verify_pair(
    plugin: &Path,
    copy: &Path,
    worker: &Value,
    certificate: impl Fn(&Path) -> Result<String, Failed>,
) -> Result<(), Failed> {
    let signer = certificate(plugin)?;
    let expected = worker["signature"]["certificateSha256"]
        .as_str()
        .ok_or_else(untrusted)?;
    if !is_digest(&signer)
        || !signer.eq_ignore_ascii_case(expected)
        || !signer.eq_ignore_ascii_case(&certificate(copy)?)
    {
        return Err(untrusted());
    }
    Ok(())
}

#[cfg(all(windows, target_arch = "x86_64"))]
fn verify_origin(resources: &Path, copy: &Path, _: &Path, manifest: &Value) -> Result<(), Failed> {
    let plugin = checked_file(resources, Path::new("TyPlus.aex")).map_err(|_| untrusted())?;
    verify_pair(&plugin, copy, &manifest["workers"]["windows"], |path| {
        ty_plus_workspace::authenticode::signer(path).map_err(|_| untrusted())
    })
}

#[cfg(not(any(target_os = "macos", all(windows, target_arch = "x86_64"))))]
fn verify_origin(_: &Path, _: &Path, _: &Path, _: &Value) -> Result<(), Failed> {
    Err(untrusted())
}

// The worker acquires a writable installation lease. Run a byte-verified copy
// in private scratch so the signed bundle and its parent remain read-only.
pub(super) fn command(
    resources: &Path,
    scratch: &Path,
    current: Option<&Running>,
) -> Result<Command, Failed> {
    prepare(resources, scratch, current, cfg!(windows), verify_origin)
}

fn prepare(
    resources: &Path,
    scratch: &Path,
    current: Option<&Running>,
    windows: bool,
    verify: impl FnOnce(&Path, &Path, &Path, &Value) -> Result<(), Failed>,
) -> Result<Command, Failed> {
    let path =
        checked_file(resources, Path::new("worker/manifest.json")).map_err(|_| untrusted())?;
    let file = fs::File::open(path).map_err(|_| untrusted())?;
    if file.metadata().map_err(|_| untrusted())?.len() > 131_072 {
        return Err(untrusted());
    }
    let manifest = serde_json::from_reader(file).map_err(|_| untrusted())?;
    let (relative, sha) = artifact(&manifest, windows)?;
    if windows {
        let plugin = checked_file(resources, Path::new("TyPlus.aex")).map_err(|_| untrusted())?;
        if !fs::File::open(plugin)
            .and_then(|f| pe(f, true))
            .unwrap_or(false)
        {
            return Err(untrusted());
        }
    }
    if let Some(running) = current {
        running
            .verify_worker(resources, &sha)
            .map_err(|_| untrusted())?;
    }
    let source = checked_file(resources, Path::new(&relative)).map_err(|_| untrusted())?;
    let copy = scratch.join("install").join(&relative);
    fs::create_dir_all(copy.parent().ok_or_else(untrusted)?).map_err(|_| untrusted())?;
    fs::copy(&source, &copy).map_err(|_| untrusted())?;
    if digest(&copy).map_err(|_| untrusted())? != sha {
        return Err(untrusted());
    }
    if !fs::File::open(&copy)
        .and_then(|f| executable(f, windows))
        .unwrap_or(false)
    {
        return Err(untrusted());
    }
    verify(resources, &copy, scratch, &manifest)?;
    let mut cmd = Command::new(copy);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.env("TY_PLUS_WORKER_ARTIFACT_SHA256", sha)
        .current_dir(scratch)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

#[cfg(test)]
#[path = "bundle_tests.rs"]
mod tests;
