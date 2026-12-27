//! One verified process per request. No shell, node runtime, shared stdin or implicit retries.
mod bundle;
pub(crate) mod releases;
use crate::Failed;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Read, Write},
    path::Path,
    process::{Child, Command},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        OnceLock,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use ty_plus_protocol::{
    CancelRequest, CanonicalMethod as Method, DeadlineUnixMs, EventPayload, HostContext,
    InvocationContext, ManagedRootContext, MethodName, ProgressState, RequestEnvelope, RequestId,
    RequestMetadata, ResponseOutcome, SessionId, WireMessage, CURRENT_PROTOCOL_VERSION,
    MAX_FRAME_BYTES,
};

pub(crate) trait Endpoint {
    fn host_version(&self) -> Option<String> {
        None
    }
    fn call(
        &self,
        parent: &Path,
        method: Method,
        payload: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, Failed>;
}

pub(crate) struct Worker<'a>(pub &'a Path);

pub(crate) fn attach(
    image: &Path,
    active: &dyn Fn() -> bool,
) -> Result<ty_plus_workspace::generation::Running, Failed> {
    ty_plus_workspace::generation::Running::open_panel(image, &bundle::version(), |running| {
        let slot = running
            .workspace()?
            .parent()
            .ok_or_else(|| io::Error::other("Missing slot."))?;
        let scratch = tempfile::tempdir_in(slot)?;
        let verified = bundle::command(running.resources(), scratch.path(), Some(running))
            .map_err(|_| io::Error::other("Cannot verify the installed worker."))?;
        releases::probe(verified, active)
    })
    .map_err(|error| {
        Failed::Unchanged(format!(
            "{error} Close AE and run the updater if startup failed."
        ))
    })
}

fn active_installation(
    parent: &Path,
) -> Result<Option<&'static ty_plus_workspace::generation::Running>, Failed> {
    if !cfg!(feature = "installed") {
        return Ok(None);
    }
    let running = crate::workspace::running()?;
    let root = running.workspace().map_err(|_| Failed::Expired)?;
    let target = parent.join("ty-plus");
    // Catalog downloads use one private staging child inside the selected tree.
    if target != root
        && (parent.parent() != Some(root)
            || !parent.symlink_metadata().is_ok_and(|m| m.is_dir())
            || !target.symlink_metadata().is_ok_and(|m| m.is_dir())
            || target.canonicalize().ok().as_ref() != Some(&target))
    {
        return Err(Failed::Expired);
    }
    Ok(Some(running))
}

pub(crate) fn digest(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

pub(crate) fn is_digest(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit())
}

fn invalid() -> Failed {
    Failed::Unchanged("Worker stopped or returned an invalid result. Review and retry.".into())
}

const TIMEOUT: Duration = Duration::from_secs(90);

fn request(parent: &Path, method: Method, payload: Value) -> Result<RequestEnvelope, Failed> {
    if method == Method::OnlinePackageUninstall {
        // Never emit a CEP contentId-only removal, even on a retry.
        serde_json::from_value::<ty_plus_protocol::ApprovedPackageRemoval>(payload.clone())
            .map_err(|_| invalid())?;
    }
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| invalid())?;
    static SESSION: OnceLock<String> = OnceLock::new();
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let session =
        SESSION.get_or_init(|| format!("native-{}-{}", std::process::id(), ts.as_nanos()));
    let id = format!("{session}-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let now = ts.as_millis() as u64;
    let policy = method.operation_policy();
    let app = std::env::current_exe().map_err(|_| invalid())?;
    let root = parent.to_str().ok_or_else(invalid)?.to_owned();
    let req = RequestEnvelope {
        protocol_version: CURRENT_PROTOCOL_VERSION,
        method: MethodName::parse(method.wire_name()).map_err(|_| invalid())?,
        payload,
        metadata: RequestMetadata {
            request_id: RequestId::parse(id).map_err(|_| invalid())?,
            session_id: SessionId::parse(session).map_err(|_| invalid())?,
            deadline_unix_ms: DeadlineUnixMs::new(now + TIMEOUT.as_millis() as u64),
            cancellable: policy.cancellable,
            idempotency_key: None,
        },
        context: InvocationContext {
            host_context: HostContext {
                app_root: app
                    .parent()
                    .and_then(Path::to_str)
                    .ok_or_else(invalid)?
                    .to_owned(),
                support_root: root.clone(),
                session_id: session.clone(),
            },
            managed_root: ManagedRootContext::ExplicitShared { root },
        },
    };
    req.validate(now, policy.idempotency_key)
        .map_err(|_| invalid())?;
    Ok(req)
}

fn send(mut writer: impl Write, message: &WireMessage) -> Result<(), Failed> {
    let bytes = serde_json::to_vec(message).map_err(|_| invalid())?;
    if bytes.len() > MAX_FRAME_BYTES {
        return Err(invalid());
    }
    writer
        .write_all(&(bytes.len() as u32).to_be_bytes())
        .and_then(|_| writer.write_all(&bytes))
        .and_then(|_| writer.flush())
        .map_err(|_| invalid())
}

fn receive(mut reader: impl Read, identity: &RequestMetadata) -> Result<Value, Failed> {
    let mut accepted = false;
    let mut ack = false;
    let mut progress: Option<ProgressState> = None;
    loop {
        let mut header = [0; 4];
        reader.read_exact(&mut header).map_err(|_| invalid())?;
        let length = u32::from_be_bytes(header) as usize;
        if !(1..=MAX_FRAME_BYTES).contains(&length) {
            return Err(invalid());
        }
        let mut data = vec![0; length];
        reader.read_exact(&mut data).map_err(|_| invalid())?;
        match WireMessage::decode_json_frame(&data).map_err(|_| invalid())? {
            WireMessage::Event(e)
                if e.protocol_version == CURRENT_PROTOCOL_VERSION
                    && e.request_id == identity.request_id
                    && e.session_id == identity.session_id =>
            {
                match e.payload {
                    EventPayload::Accepted(_) if !accepted => accepted = true,
                    EventPayload::Progress(p) if accepted => match &mut progress {
                        None => progress = Some(ProgressState::start(p).map_err(|_| invalid())?),
                        Some(state) => state.advance(p).map_err(|_| invalid())?,
                    },
                    EventPayload::CancellationAcknowledged(a)
                        if accepted && !ack && a.target_request_id == identity.request_id =>
                    {
                        ack = true
                    }
                    _ => return Err(invalid()),
                }
            }
            WireMessage::Response(r)
                if accepted
                    && r.protocol_version == CURRENT_PROTOCOL_VERSION
                    && r.request_id == identity.request_id
                    && r.session_id == identity.session_id =>
            {
                if reader.read(&mut [0; 1]).map_err(|_| invalid())? != 0 {
                    return Err(invalid());
                }
                return match r.outcome {
                    ResponseOutcome::Success { payload, .. } => Ok(payload),
                    ResponseOutcome::Failure { error } => {
                        Err(Failed::Unchanged(error.user_safe_detail))
                    }
                };
            }
            _ => return Err(invalid()),
        }
    }
}

struct Process(Child);

impl Drop for Process {
    fn drop(&mut self) {
        if !matches!(self.0.try_wait(), Ok(Some(_))) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}

impl Endpoint for Worker<'_> {
    // Package compatibility bounds refer to After Effects, not the plugin.
    #[cfg(target_os = "macos")]
    fn host_version(&self) -> Option<String> {
        let app = std::env::current_exe().ok()?;
        let info = app.parent()?.parent()?.join("Info.plist");
        let output = Command::new("/usr/bin/plutil")
            .args([
                "-extract",
                "CFBundleShortVersionString",
                "raw",
                "-o",
                "-",
                "--",
            ])
            .arg(info)
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let text = String::from_utf8(output.stdout).ok()?;
        let parts = text
            .trim()
            .split('.')
            .map(str::parse::<u32>)
            .collect::<Result<Vec<_>, _>>()
            .ok()?;
        match parts.as_slice() {
            [major, minor] => Some(format!("{major}.{minor}.0")),
            [major, minor, patch] => Some(format!("{major}.{minor}.{patch}")),
            _ => None,
        }
    }

    fn call(
        &self,
        parent: &Path,
        method: Method,
        payload: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, Failed> {
        let current = active_installation(parent)?;
        let req = request(parent, method, payload)?;
        let scratch = tempfile::tempdir_in(parent.join("ty-plus")).map_err(|_| invalid())?;
        let resources = current.map_or(self.0, |running| running.resources());
        let command = bundle::command(resources, scratch.path(), current)?;
        exchange(command, req, cancel)
    }
}

fn exchange(
    mut command: Command,
    req: RequestEnvelope,
    cancel: &AtomicBool,
) -> Result<Value, Failed> {
    let method = req.method.canonical().ok_or_else(invalid)?;
    if method == Method::OnlinePackageInstall {
        command.arg("--package-receipt");
    }
    if cancel.load(Ordering::Acquire) {
        return Err(Failed::Expired);
    }
    let mut process = Process(command.spawn().map_err(|_| invalid())?);
    let mut input = process.0.stdin.take().ok_or_else(invalid)?;
    let output = process.0.stdout.take().ok_or_else(invalid)?;
    let identity = req.metadata.clone();
    send(&mut input, &WireMessage::Request(req))?;
    let id = identity.request_id.clone();
    let cancellable = identity.cancellable;
    let read = thread::Builder::new()
        .spawn(move || receive(output, &identity))
        .map_err(|_| invalid())?;
    let start = Instant::now();
    let mut stop = None;
    let result = loop {
        match process.0.try_wait() {
            Ok(Some(status)) => break status.success(),
            Err(_) => break false,
            Ok(None) => {}
        }
        if read.is_finished() && stop.is_none() {
            stop = Some(Instant::now());
        }
        if start.elapsed() >= TIMEOUT
            || stop.is_some_and(|at: Instant| at.elapsed() > Duration::from_secs(2))
        {
            break false;
        }
        if stop.is_none()
            && method != Method::OnlinePackageUninstall
            && cancel.load(Ordering::Acquire)
        {
            stop = Some(Instant::now());
            if cancellable {
                let _ = send(
                    &mut input,
                    &WireMessage::Cancel(CancelRequest {
                        target_request_id: id.clone(),
                    }),
                );
            }
        }
        thread::sleep(Duration::from_millis(30));
    };
    drop(input);
    drop(process);
    let response = read.join().map_err(|_| invalid())?;
    if !result {
        return Err(invalid());
    }
    response
}

#[cfg(test)]
mod tests;
