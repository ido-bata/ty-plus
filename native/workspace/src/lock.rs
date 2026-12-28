//! ADR-0006: join the CEP persistence protocol without ever breaking another lock.
use crate::files::{file, invalid, metadata, publish};
use serde_json::json;
use std::{
    fs::{self, File},
    io,
    path::Path,
    sync::mpsc,
    thread,
    time::{Duration, SystemTime},
};

const WORKER: &str = "control/operation.lock";

/// flock(LOCK_NB) can report EWOULDBLOCK on macOS while the lock is actually
/// free; retry briefly so genuine contention still fails fast.
fn retried(file: &File, lock: impl Fn(&File) -> io::Result<()>) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match lock(file) {
            Err(error) if error.kind() == io::ErrorKind::WouldBlock && attempt < 4 => {
                attempt += 1;
                thread::sleep(Duration::from_millis(10));
            }
            result => return result,
        }
    }
}

pub(crate) fn exclusive(file: &File) -> io::Result<()> {
    retried(file, fs2::FileExt::try_lock_exclusive)
}

pub(crate) fn shared(file: &File) -> io::Result<()> {
    retried(file, fs2::FileExt::try_lock_shared)
}

fn worker_lock(root: &Path) -> io::Result<Option<File>> {
    let path = match file(root, Path::new(WORKER)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    let guard = File::options().read(true).write(true).open(path)?;
    exclusive(&guard)?;
    Ok(Some(guard))
}

fn with_owner<T>(locks: &Path, copy: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
    let lock = locks.join("persistence.lock");
    let private = tempfile::Builder::new()
        .prefix(".native-")
        .tempdir_in(locks)?;
    let acquired = private.path().join("acquire");
    let released = private.path().join("release");
    let pid = std::process::id();
    let time = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(io::Error::other)?;
    let token = format!(
        "native-{pid}-{}-{}",
        time.as_nanos(),
        private.path().file_name().unwrap().to_string_lossy()
    );
    let owner =
        json!({"v":1, "token":token, "pid":pid, "acquiredAtMs":time.as_millis()}).to_string();
    fs::create_dir(&acquired)?;
    fs::write(acquired.join("owner.json"), &owner)?;
    publish(&acquired, &lock)?;

    let beat = thread::scope(|scope| -> io::Result<T> {
        let (stop, receiver) = mpsc::channel::<()>();
        let path = lock.join("owner.json");
        let owner = owner.as_str();
        let heartbeat = thread::Builder::new().spawn_scoped(scope, move || -> io::Result<()> {
            while let Err(mpsc::RecvTimeoutError::Timeout) =
                receiver.recv_timeout(Duration::from_secs(1))
            {
                let handle = File::options().write(true).open(&path)?;
                if fs::read_to_string(&path)? != owner {
                    return Err(invalid("persistence lock ownership"));
                }
                handle.set_modified(SystemTime::now())?;
            }
            Ok(())
        })?;
        let result = copy();
        drop(stop);
        heartbeat.join().map_err(|_| invalid("lock heartbeat"))??;
        result
    });

    // Check the displaced owner before the private directory can be reclaimed.
    publish(&lock, &released)?;
    if fs::read_to_string(released.join("owner.json"))
        .ok()
        .as_ref()
        != Some(&owner)
    {
        if publish(&released, &lock).is_err() {
            // Preserve an unrecognized owner even if the lock was re-acquired.
            let _ = private.keep();
        }
        return Err(invalid("persistence lock ownership"));
    }
    private.close()?;
    beat
}

pub(crate) fn snapshot<T>(root: &Path, copy: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
    let worker = worker_lock(root)?;
    let locks = root.join("locks");
    let created = match fs::create_dir(&locks) {
        Ok(()) => true,
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists && metadata(&locks)?.is_dir() => false,
        Err(e) => return Err(e),
    };
    let result = with_owner(&locks, copy);
    if created {
        // Never delete a lock directory claimed by a different owner.
        let _ = fs::remove_dir(&locks);
    }
    if worker.is_none() && root.join(WORKER).try_exists()? {
        return Err(invalid("worker started during migration"));
    }
    result
}
