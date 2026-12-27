//! Explicit, non-interactive application of the user's previously reviewed
//! reservation. Neither paths to candidate executables nor hashes are accepted.
use std::{io, path::Path};

fn run() -> io::Result<()> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let usage = || {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "Usage: ty-plus-updater STORE [ORIGINAL_CEP_DIRECTORY ORIGINAL_VERSION]",
        )
    };
    let (root, original) = match args.as_slice() {
        [store] => (Path::new(store), None),
        [store, cep, version] => (
            Path::new(store),
            Some((Path::new(cep), version.to_str().ok_or_else(usage)?)),
        ),
        _ => return Err(usage()),
    };
    match ty_plus_delivery::apply_reserved(root, original)? {
        Some(installation) => println!(
            "Updated to v{}. Reopen AE to verify the panel.",
            installation.version
        ),
        None => println!("No pending update. Reopen AE to check the current installation."),
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("Update not confirmed. {error}");
        std::process::exit(1);
    }
}
