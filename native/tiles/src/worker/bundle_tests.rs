use super::*;
use std::cell::Cell;

fn image(plugin: bool) -> Vec<u8> {
    let mut data = vec![0; 256];
    data[..2].copy_from_slice(b"MZ");
    data[60] = 64;
    data[64..70].copy_from_slice(b"PE\0\0\x64\x86");
    data[84] = 112;
    data[86] = 2;
    data[87] = if plugin { 32 } else { 0 };
    data[88..90].copy_from_slice(&[0x0b, 0x02]);
    data
}

#[test]
fn only_an_authenticode_pair_can_produce_a_windows_launch_command() {
    let folder = tempfile::tempdir().unwrap();
    let base = folder.path();
    let plugin = base.join("TyPlus.aex");
    fs::write(&plugin, image(true)).unwrap();
    let worker = image(false);
    let pin = "ab".repeat(32);
    let sha = {
        use sha2::{Digest, Sha256};
        format!("{:x}", Sha256::digest(&worker))
    };
    let relative = format!("worker/versions/{sha}/windows/operation-worker.exe");
    let executable = base.join(&relative);
    fs::create_dir_all(executable.parent().unwrap()).unwrap();
    fs::write(&executable, &worker).unwrap();
    let capabilities: Vec<_> = Method::all()
        .iter()
        .map(|m| m.wire_name().replace(['.', '-'], "_"))
        .collect();
    let signature = json!({"algorithm":"authenticode","value":"fixture","certificateSha256":pin});
    let valid = json!({
        "productVersion":version(), "extensionVersion":version(),
        "capabilities":capabilities, "protocolVersion":CURRENT_PROTOCOL_VERSION,
        "trust":{"mode":"release","signature":signature},
        "workers":{"windows":{"relativePath":relative,"sha256":sha,"signature":signature}}
    });
    let prepared = Cell::new(0);
    let attempt = |doc: &Value, signer: Option<&str>| {
        fs::write(base.join("worker/manifest.json"), doc.to_string()).unwrap();
        let scratch = tempfile::tempdir_in(base).unwrap();
        let command = prepare(
            base,
            scratch.path(),
            None,
            true,
            |root, copy, _, manifest| {
                assert!(copy.starts_with(scratch.path()));
                verify_pair(
                    &root.join("TyPlus.aex"),
                    copy,
                    &manifest["workers"]["windows"],
                    |file| {
                        if file == plugin {
                            Ok(pin.to_uppercase())
                        } else {
                            signer.map(str::to_owned).ok_or_else(untrusted)
                        }
                    },
                )
            },
        )?;
        assert_eq!(
            Path::new(command.get_program()),
            scratch.path().join("install").join(&relative)
        );
        prepared.set(prepared.get() + 1);
        Ok::<(), Failed>(())
    };
    for (field, value) in [
        ("/extensionVersion", json!("0.0.0")),
        ("/capabilities", json!([])),
        ("/workers/windows/signature", Value::Null),
        ("/workers/windows/signature/algorithm", json!("codesign")),
        ("/trust/signature/certificateSha256", json!("cd".repeat(32))),
    ] {
        let mut bad = valid.clone();
        *bad.pointer_mut(field).unwrap() = value;
        assert!(attempt(&bad, Some(&pin)).is_err());
    }
    assert!(attempt(&valid, None).is_err());
    assert!(attempt(&valid, Some(&"cd".repeat(32))).is_err());
    fs::write(&plugin, image(false)).unwrap();
    assert!(attempt(&valid, Some(&pin)).is_err());
    fs::write(&plugin, image(true)).unwrap();
    fs::write(&executable, image(true)).unwrap();
    assert!(attempt(&valid, Some(&pin)).is_err());
    assert_eq!(prepared.get(), 0);
    fs::write(&executable, worker).unwrap();
    attempt(&valid, Some(&pin)).unwrap();
    assert_eq!(prepared.get(), 1);
}
