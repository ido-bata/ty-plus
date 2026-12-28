//! Unpack only the native distribution contract into a new private directory.
use crate::{binary, digest, invalid, Candidate, Target};
use memchr::memmem;
use serde_json::Value;
use std::{
    fs::{self, File},
    io::{self, Cursor, Read, Write},
    path::Path,
};
use zip::ZipArchive;

type Archive<'a> = ZipArchive<Cursor<&'a [u8]>>;
const MB: u64 = 1024 * 1024;
const MANIFEST_LIMIT: u64 = 131_072;

fn compatible_protocol(doc: &Value) -> bool {
    // These are schema IDs such as online_package_check_updates. Dotted wire
    // method names cannot be advertised as capabilities.
    let schema: Value = serde_json::from_str(include_str!(
        "../../../rust/crates/protocol/generated/wire.schema.json"
    ))
    .expect("generated worker protocol");
    let expected = schema["canonicalMethods"].as_array().unwrap();
    doc["protocolVersion"] == schema["protocolVersion"]
        && doc["capabilities"].as_array().is_some_and(|methods| {
            methods.len() == expected.len() && expected.iter().all(|id| methods.contains(id))
        })
}

fn signed(signature: &Value, algorithm: &str, pin: &str) -> bool {
    signature["algorithm"] == algorithm
        && signature["value"]
            .as_str()
            .is_some_and(|s| !s.trim().is_empty())
        && signature["certificateSha256"]
            .as_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(pin))
}

fn entry(archive: &mut Archive<'_>, name: &str, limit: u64) -> io::Result<Vec<u8>> {
    let file = archive
        .by_name(name)
        .map_err(|_| invalid("missing entry"))?;
    let size = file.size();
    if !file.is_file()
        || file.encrypted()
        || size == 0
        || size > limit
        || file.name_raw() != name.as_bytes()
    {
        return Err(invalid("file type or size"));
    }
    let mut data = Vec::new();
    file.take(limit + 1).read_to_end(&mut data)?;
    if data.len() as u64 != size
        || [
            "TY_PLUS_TEST_SESSION",
            "AE_E2E_TRIGGER",
            "AE_GeneralPlug.h",
            "-----BEGIN PRIVATE KEY",
            "-----BEGIN RSA PRIVATE KEY",
            "-----BEGIN EC PRIVATE KEY",
        ]
        .iter()
        .any(|needle| memmem::find(&data, needle.as_bytes()).is_some())
    {
        return Err(invalid("distribution contents"));
    }
    Ok(data)
}

fn save(root: &Path, name: &str, data: &[u8], executable: bool) -> io::Result<()> {
    let path = root.join(name);
    fs::create_dir_all(path.parent().ok_or_else(|| invalid("path"))?)?;
    let mut file = File::create_new(&path)?;
    file.write_all(data)?;
    if executable {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(0o755))?;
        }
    }
    file.sync_all()
}

fn worker_path(
    archive: &mut Archive<'_>,
    root: &Path,
    candidate: &Candidate,
    hash: &str,
    pin: &str,
) -> io::Result<String> {
    let platform = candidate.target.platform();
    let mac = platform == "macos";
    let resources = if mac {
        "TyPlus.bundle/Contents/Resources/"
    } else {
        ""
    };
    let manifest = format!("{resources}worker/manifest.json");
    let bytes = entry(archive, &manifest, MANIFEST_LIMIT)?;
    let doc: Value = serde_json::from_slice(&bytes)?;
    let version = &candidate.version;
    let core = format!("{}.{}.{}", version.major, version.minor, version.patch);
    let relative = validate_manifest(&doc, platform, &core, hash, pin)?;
    save(root, &manifest, &bytes, false)?;
    Ok(format!("{resources}{relative}"))
}

pub(crate) fn validate_manifest(
    doc: &Value,
    platform: &str,
    core: &str,
    hash: &str,
    pin: &str,
) -> io::Result<String> {
    let worker = &doc["workers"][platform];
    let mac = platform == "macos";
    let ext = if mac { "" } else { ".exe" };
    let relative = format!("worker/versions/{hash}/{platform}/operation-worker{ext}");
    let algorithm = if mac { "codesign" } else { "authenticode" };
    if doc["productVersion"] != core
        || doc["extensionVersion"] != core
        || !compatible_protocol(doc)
        || doc["trust"]["mode"] != "release"
        || doc["trust"]
            .get("signature")
            .is_some_and(|s| !signed(s, algorithm, pin))
        || doc["workers"].as_object().is_none_or(|all| all.len() != 1)
        || worker["relativePath"] != relative
        || worker["sha256"]
            .as_str()
            .is_none_or(|s| !s.eq_ignore_ascii_case(hash))
        || !signed(&worker["signature"], algorithm, pin)
    {
        return Err(invalid("worker manifest"));
    }
    Ok(relative)
}

fn companion_files(archive: &mut Archive<'_>, root: &Path, mac: bool) -> io::Result<()> {
    for name in ["LICENSE", "THIRD-PARTY-NOTICES.md"] {
        save(root, name, &entry(archive, name, 4 * MB)?, false)?;
    }
    if mac {
        for (name, required) in [
            ("Info.plist", "<string>TyPlus</string>"),
            ("PkgInfo", "AEgxFXTC"),
            ("Resources/TyPlus.rsrc", "PiPL"),
            ("_CodeSignature/CodeResources", ""),
        ] {
            let name = format!("TyPlus.bundle/Contents/{name}");
            let bytes = entry(archive, &name, 4 * MB)?;
            if memmem::find(&bytes, required.as_bytes()).is_none() {
                return Err(invalid("bundle metadata"));
            }
            save(root, &name, &bytes, false)?;
        }
    }
    Ok(())
}

pub(crate) type Verify = fn(Target, &Path, &Path) -> io::Result<String>;

/// Extraction always creates files by literal or digest-derived names. A ZIP entry can
/// never supply a filesystem path. The staging area must not be visible to AE.
pub(crate) fn stage(
    candidate: &Candidate,
    raw: &[u8],
    root: &Path,
    pin: &str,
    inspect: Verify,
) -> io::Result<()> {
    if raw.len() > 256 * MB as usize || digest(raw) != candidate.sha256() {
        return Err(invalid("download digest"));
    }
    let mac = candidate.target != Target::WindowsX64;
    // The distribution contract is a single-volume ZIP with files only and no comment.
    // Count the directory records before the reader coalesces duplicate names.
    let entries = if mac { 10u8 } else { 6 };
    let end = raw
        .get(raw.len().saturating_sub(22)..)
        .ok_or_else(|| invalid("ZIP"))?;
    if end.len() != 22
        || !end.starts_with(b"PK\x05\x06\0\0\0\0")
        || end[8..12] != [entries, 0, entries, 0]
        || end[20..] != [0, 0]
    {
        return Err(invalid("ZIP directory"));
    }
    let mut archive = ZipArchive::new(Cursor::new(raw)).map_err(|_| invalid("ZIP"))?;
    if archive.len() != entries as usize {
        return Err(invalid("file list"));
    }
    let bytes = entry(&mut archive, "native.json", MB)?;
    let doc: Value = serde_json::from_slice(&bytes)?;
    let hash = doc["worker"].as_str().ok_or_else(|| invalid("worker"))?;
    if doc["format"] != "ty-plus.native/1"
        || doc.as_object().is_none_or(|fields| fields.len() != 7)
        || doc["releaseVersion"] != candidate.version.to_string()
        || doc["platform"] != candidate.target.platform()
        || doc["profile"] != "release"
        || doc["e2e"] != false
        || [hash, pin]
            .iter()
            .any(|s| s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err(invalid("identity or build features"));
    }
    fs::create_dir(root)?;
    save(root, "native.json", &bytes, false)?;
    companion_files(&mut archive, root, mac)?;
    let worker = worker_path(&mut archive, root, candidate, hash, pin)?;
    let plugin = if mac {
        "TyPlus.bundle/Contents/MacOS/TyPlus"
    } else {
        "TyPlus.aex"
    };
    for (key, name) in [("plugin", plugin), ("worker", worker.as_str())] {
        let data = entry(&mut archive, name, 128 * MB)?;
        if doc[key] != digest(&data)
            || !binary::compatible(&data, candidate.target, key == "plugin")
        {
            return Err(invalid("binary digest, architecture or type"));
        }
        save(root, name, &data, true)?;
    }
    for name in [worker.as_str(), if mac { "TyPlus.bundle" } else { plugin }] {
        if !inspect(candidate.target, &root.join(name), root.parent().unwrap())?
            .eq_ignore_ascii_case(pin)
        {
            return Err(invalid("signing identity"));
        }
    }
    Ok(())
}
