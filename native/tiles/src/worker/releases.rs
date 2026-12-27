//! Use only the signed worker attached to the current installation. A failed
//! child can have sent valid-looking bytes. Never consume those bytes.
use super::{bundle, Process, TIMEOUT};
use std::{
    io::{self, Read},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use ty_plus_delivery::Candidate;
use ty_plus_workspace::generation::Running;

fn unavailable() -> io::Error {
    io::Error::other("Release request failed. Check the signed worker and network, then try again.")
}

fn execute(mut command: Command, limit: u64, active: &dyn Fn() -> bool) -> io::Result<Vec<u8>> {
    if !active() {
        return Err(unavailable());
    }
    let mut process = Process(
        command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| unavailable())?,
    );
    let output = process.0.stdout.take().ok_or_else(unavailable)?;
    let read = thread::Builder::new().spawn(move || {
        let mut bytes = Vec::new();
        output.take(limit + 1).read_to_end(&mut bytes)?;
        if bytes.is_empty() || bytes.len() as u64 > limit {
            return Err(unavailable());
        }
        Ok(bytes)
    })?;
    let start = Instant::now();
    let success = loop {
        if !active() || start.elapsed() >= TIMEOUT {
            break false;
        }
        match process.0.try_wait() {
            Ok(Some(status)) => break status.success(),
            Err(_) => break false,
            Ok(None) => thread::sleep(Duration::from_millis(30)),
        }
    };
    drop(process);
    let bytes = read.join().map_err(|_| unavailable())??;
    if !success || !active() {
        return Err(unavailable());
    }
    Ok(bytes)
}

pub(super) fn probe(mut command: Command, active: &dyn Fn() -> bool) -> io::Result<()> {
    command.args(["--native-release", "describe"]);
    let bytes = execute(command, 4096, active)?;
    let actual: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| unavailable())?;
    let expected = serde_json::json!({
        "productVersion": bundle::version(),
        "protocolVersion": ty_plus_protocol::CURRENT_PROTOCOL_VERSION,
        "platform": std::env::consts::OS,
        "architecture": std::env::consts::ARCH,
        "actions": ["feed", "archive"]
    });
    if actual != expected {
        return Err(unavailable());
    }
    Ok(())
}

pub(crate) fn fetch(
    current: &Running,
    asset: Option<&Candidate>,
    active: &dyn Fn() -> bool,
) -> io::Result<Vec<u8>> {
    let workspace = current.workspace()?;
    let slot = workspace.parent().ok_or_else(unavailable)?;
    let scratch = tempfile::tempdir_in(slot)?;
    let command = bundle::command(current.resources(), scratch.path(), Some(current))
        .map_err(|_| unavailable())?;
    let bytes = request(command, asset, active)?;
    current.workspace()?;
    Ok(bytes)
}

fn request(
    mut command: Command,
    asset: Option<&Candidate>,
    active: &dyn Fn() -> bool,
) -> io::Result<Vec<u8>> {
    command.arg("--native-release");
    let limit = if let Some(candidate) = asset {
        command
            .arg("archive")
            .arg(candidate.version().to_string())
            .arg(candidate.sha256());
        256 << 20
    } else {
        command.arg("feed");
        8 << 20
    };
    execute(command, limit, active)
}

#[cfg(test)]
pub(crate) fn controlled(
    command: Command,
    asset: Option<&Candidate>,
    active: &dyn Fn() -> bool,
) -> io::Result<Vec<u8>> {
    request(command, asset, active)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn launch_checks_the_running_binary_before_enabling_updates() {
        let command = |reply: &serde_json::Value, code: u8| {
            let mut cmd = Command::new("bun");
            cmd.env("FIXTURE_REPLY", reply.to_string())
                .env("FIXTURE_STATUS", code.to_string())
                .args(["-e", "if(process.argv.slice(-2).join(' ')!=='--native-release describe')process.exit(3);process.stdout.write(process.env.FIXTURE_REPLY);process.exitCode=Number(process.env.FIXTURE_STATUS);", "--"]);
            cmd
        };
        let expected = serde_json::json!({
            "productVersion": bundle::version(),
            "protocolVersion": ty_plus_protocol::CURRENT_PROTOCOL_VERSION,
            "platform": std::env::consts::OS,
            "architecture": std::env::consts::ARCH,
            "actions": ["feed", "archive"]
        });
        let shown = std::cell::Cell::new(true);
        let active = || shown.get();
        probe(command(&expected, 0), &active).unwrap();
        for field in [
            "productVersion",
            "protocolVersion",
            "platform",
            "architecture",
            "actions",
        ] {
            let mut altered = expected.clone();
            altered[field] = serde_json::json!("other");
            assert!(probe(command(&altered, 0), &active).is_err());
        }
        assert!(probe(command(&expected, 1), &active).is_err());
        shown.set(false);
        assert!(probe(command(&expected, 0), &active).is_err());
    }

    #[test]
    fn accept_a_complete_response_only_after_the_child_exits_successfully() {
        let command = |expression: &str| {
            let mut process = Command::new("bun");
            process.args(["-e", expression]);
            process
        };
        let valid = "process.stdout.write('[]')";
        let visible = std::cell::Cell::new(true);
        let active = || visible.get();
        assert_eq!(execute(command(valid), 2, &active).unwrap(), b"[]");
        assert!(execute(command(valid), 1, &active).is_err());
        assert!(execute(
            command("process.stdout.write('[]');process.exitCode=1"),
            2,
            &active
        )
        .is_err());
        visible.set(false);
        assert!(execute(command(valid), 2, &active).is_err());
    }
}
