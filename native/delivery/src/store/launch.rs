//! Run only the attested worker in a separate private installation. A trial
//! cannot open a workspace, refresh the feed or launch a CEP installation.
use super::*;
use crate::binary;
use std::{
    io::{Read, Seek},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use ty_plus_workspace::checked_file;

const LIMIT: u64 = 128 << 20;

fn image(path: &Path, expected: &Value, target: Target, plugin: bool) -> io::Result<()> {
    if !metadata(path)?.is_file() || metadata(path)?.len() > LIMIT {
        return Err(invalid("image size"));
    }
    let mut bytes = Vec::new();
    File::open(path)?.take(LIMIT + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > LIMIT
        || expected != &digest(&bytes)
        || !binary::compatible(&bytes, target, plugin)
    {
        return Err(invalid("image type or digest"));
    }
    Ok(())
}

fn wait(mut command: Command, scratch: &Path, limit: u64, timeout: Duration) -> io::Result<Value> {
    let mut output = tempfile::tempfile_in(scratch)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .current_dir(scratch)
        .stdin(Stdio::null())
        .stdout(output.try_clone()?)
        .stderr(Stdio::null())
        .spawn()?;
    let started = Instant::now();
    loop {
        if started.elapsed() > timeout || output.metadata()?.len() > limit {
            // This handle belongs only to our private short-lived worker.
            let _ = child.kill();
            let _ = child.wait();
            return Err(invalid("worker deadline or response size"));
        }
        if let Some(status) = child.try_wait()? {
            if !status.success() || output.metadata()?.len() > limit {
                return Err(invalid("worker exit or response size"));
            }
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    output.rewind()?;
    serde_json::from_reader(output.take(limit + 1)).map_err(|_| invalid("worker response"))
}

pub(super) enum Request {
    Trial,
    Feed,
}

pub(super) fn request(
    installed: &Installation,
    target: Target,
    pin: &str,
    action: Request,
) -> io::Result<Value> {
    if target != Target::current()? {
        return Err(invalid("platform or CPU"));
    }
    invoke(installed, target, pin, action, signature::verify, |path| {
        Command::new(path)
    })
}

fn invoke(
    installed: &Installation,
    target: Target,
    pin: &str,
    action: Request,
    inspect: package::Verify,
    command: impl FnOnce(&Path) -> Command,
) -> io::Result<Value> {
    let platform = target.platform();
    let slot = installed
        .workspace
        .parent()
        .ok_or_else(|| invalid("worker slot"))?;
    let distribution = slot.join("distribution");
    if installed.distribution.as_ref() != Some(&distribution)
        || folder(&distribution)? != distribution
        || folder(&installed.workspace)? != installed.workspace
    {
        return Err(invalid("worker location"));
    }
    let release = read(&checked_file(&distribution, Path::new("native.json"))?)?;
    let hash = release["worker"]
        .as_str()
        .ok_or_else(|| invalid("worker"))?;
    if release.as_object().is_none_or(|m| m.len() != 7)
        || release["format"] != "ty-plus.native/1"
        || release["releaseVersion"] != installed.version
        || release["platform"] != platform
        || release["profile"] != "release"
        || release["e2e"] != false
        || [hash, pin]
            .iter()
            .any(|value| value.len() != 64 || !value.bytes().all(|v| v.is_ascii_hexdigit()))
    {
        return Err(invalid("release identity"));
    }
    let (plugin, signed, resources) = if platform == "macos" {
        (
            "TyPlus.bundle/Contents/MacOS/TyPlus",
            "TyPlus.bundle",
            distribution.join("TyPlus.bundle/Contents/Resources"),
        )
    } else {
        ("TyPlus.aex", "TyPlus.aex", distribution.clone())
    };
    image(
        &checked_file(&distribution, Path::new(plugin))?,
        &release["plugin"],
        target,
        true,
    )?;
    if folder(&resources)? != resources {
        return Err(invalid("resources path"));
    }
    let manifest = read(&checked_file(
        &resources,
        Path::new("worker/manifest.json"),
    )?)?;
    let core = installed.version.split('-').next().unwrap();
    let relative = package::validate_manifest(&manifest, platform, core, hash, pin)?;
    let src = checked_file(&resources, Path::new(&relative))?;
    if metadata(&src)?.len() > LIMIT {
        return Err(invalid("worker size"));
    }
    // Scratch is outside both the candidate and the previous generation.
    let scratch = tempfile::tempdir_in(slot.parent().ok_or_else(|| invalid("store"))?)?;
    let copy = scratch.path().join("install").join(&relative);
    fs::create_dir_all(copy.parent().ok_or_else(|| invalid("worker directory"))?)?;
    fs::copy(src, &copy)?;
    image(&copy, &release["worker"], target, false)?;
    for path in [&distribution.join(signed), &copy] {
        if !inspect(target, path, scratch.path())?.eq_ignore_ascii_case(pin) {
            return Err(invalid("worker or panel publisher"));
        }
    }
    let mut process = command(&copy);
    process
        .arg("--native-release")
        .env("TY_PLUS_WORKER_ARTIFACT_SHA256", hash);
    if matches!(action, Request::Feed) {
        process.arg("feed");
        return wait(process, scratch.path(), 8 << 20, Duration::from_secs(65));
    }
    activation::validate_candidate(installed)?;
    let attempt = digest(&serde_json::to_vec(&json!({
        "slot": digest(slot.as_os_str().as_encoded_bytes()),
        "pair": activation::fingerprint(installed)?,
        "nonce": digest(scratch.path().as_os_str().as_encoded_bytes())
    }))?);
    process.args(["trial", &attempt]);
    let response = wait(process, scratch.path(), 4096, Duration::from_secs(10))?;
    if response
        != json!({
            "trial":attempt, "worker":hash, "platform":platform, "architecture":target.architecture(),
            "productVersion":core, "protocolVersion":manifest["protocolVersion"], "actions":["feed","archive"]
        })
    {
        return Err(invalid(
            "trial response did not identify the selected candidate",
        ));
    }
    Ok(response)
}

#[cfg(test)]
#[path = "launch_tests.rs"]
mod tests;
