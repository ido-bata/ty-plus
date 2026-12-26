use crate::{
    digest,
    fixtures::{archive, package, Files, MAC, PIN, WIN},
    package::stage,
    Candidate, Target,
};
use serde_json::{json, Value};
use std::{fs, io};

const VERSION: &str = "0.15.0-beta.3";

fn check(target: Target, files: Files) -> io::Result<()> {
    let dir = tempfile::tempdir()?;
    let (entry, raw) = archive(target, VERSION, files);
    let candidate = Candidate::select(&entry, "beta", "0.15.0-beta.2", target).unwrap();
    stage(
        &candidate,
        &raw,
        &dir.path().join("distribution"),
        PIN,
        |_, path, _| {
            assert!(path.exists());
            Ok(PIN.into())
        },
    )
}

fn edit(files: &mut Files, key: &str, change: impl FnOnce(&mut Value)) {
    let bytes = files.get_mut(key).unwrap();
    let mut doc = serde_json::from_slice(bytes).unwrap();
    change(&mut doc);
    *bytes = doc.to_string().into_bytes();
}

#[test]
fn archive_contract_rejects_extra_files_and_declared_or_embedded_test_features() {
    for target in [Target::MacArm64, Target::MacX64, Target::WindowsX64] {
        let files = package(target, VERSION);
        check(target, files.clone()).unwrap();
        for extra in [
            "SDK/AE_GeneralPlug.h",
            "../escaped",
            "app.ty-plus.zxp",
            "probe.jsx",
        ] {
            let mut bad = files.clone();
            bad.insert(extra.into(), vec![1]);
            assert!(check(target, bad).is_err());
        }
        for (field, value) in [
            ("e2e", json!(true)),
            ("profile", json!("debug")),
            ("releaseVersion", json!("0.15.0")),
            ("worker", json!("../../worker")),
        ] {
            let mut bad = files.clone();
            edit(&mut bad, "native.json", |doc| doc[field] = value);
            assert!(check(target, bad).is_err());
        }
        let mut bad = files.clone();
        bad.get_mut("LICENSE")
            .unwrap()
            .extend_from_slice(b"TY_PLUS_TEST_SESSION");
        assert!(check(target, bad).is_err());
    }
}

#[test]
fn release_metadata_cannot_override_a_test_channel_in_the_image() {
    for (target, plugin) in [
        (Target::MacArm64, MAC),
        (Target::MacX64, MAC),
        (Target::WindowsX64, WIN),
    ] {
        for marker in ["AE_E2E_TRIGGER", "TY_PLUS_TEST_SESSION"] {
            let mut files = package(target, VERSION);
            let image = files.get_mut(plugin).unwrap();
            image.extend_from_slice(marker.as_bytes());
            let hash = digest(image);
            edit(&mut files, "native.json", |doc| doc["plugin"] = json!(hash));
            let error = check(target, files).unwrap_err();
            assert!(error.to_string().contains("distribution contents"));
        }
    }
}

#[test]
fn reject_wrong_image_even_after_recomputing_both_digests() {
    for (target, path, byte) in [
        (Target::MacArm64, MAC, 7),    // Missing slice
        (Target::MacX64, MAC, 100),    // Wrong embedded CPU
        (Target::MacX64, MAC, 108),    // Not a bundle
        (Target::WindowsX64, WIN, 68), // Wrong machine
        (Target::WindowsX64, WIN, 87), // Not a DLL
    ] {
        let mut files = package(target, VERSION);
        let data = files.get_mut(path).unwrap();
        data[byte] = 0;
        let hash = digest(data);
        edit(&mut files, "native.json", |doc| doc["plugin"] = json!(hash));
        assert!(check(target, files).is_err());
    }
}

#[test]
fn trust_is_not_taken_from_the_worker_manifest() {
    let target = Target::WindowsX64;
    let mut files = package(target, VERSION);
    let path = files.keys().find(|k| k.ends_with(".exe")).unwrap().clone();
    files.get_mut(&path).unwrap().push(1);
    assert!(check(target, files).is_err());
    let mut files = package(target, VERSION);
    edit(&mut files, "worker/manifest.json", |doc| {
        doc["workers"]["windows"]["signature"] = Value::Null;
    });
    assert!(check(target, files).is_err());
    let (entry, raw) = archive(target, VERSION, package(target, VERSION));
    let candidate = Candidate::select(&entry, "beta", "0.14.0", target).unwrap();
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("package");
    let bad = stage(&candidate, &raw, &root, PIN, |_, path, _| {
        if path.ends_with(WIN) {
            return Ok("a".repeat(64));
        }
        Ok(PIN.into())
    });
    assert!(bad.is_err());
    assert!(fs::read(root.join(WIN)).is_ok());
}

#[test]
fn match_the_worker_reader_before_attempting_to_launch_a_candidate() {
    for (target, path) in [
        (
            Target::MacArm64,
            "TyPlus.bundle/Contents/Resources/worker/manifest.json",
        ),
        (Target::WindowsX64, "worker/manifest.json"),
    ] {
        let platform = target.platform();
        let mut files = package(target, VERSION);
        edit(&mut files, path, |doc| {
            assert_eq!(doc["productVersion"], "0.15.0");
            let worker = &doc["workers"][platform];
            let signature = worker["signature"].clone();
            let digest = worker["sha256"].as_str().unwrap().to_ascii_uppercase();
            doc["workers"][platform]["sha256"] = json!(digest);
            doc["trust"]["signature"] = signature;
            doc["capabilities"].as_array_mut().unwrap().reverse();
        });
        check(target, files.clone()).unwrap();
        for (pointer, value) in [
            ("/productVersion", json!(VERSION)),
            ("/extensionVersion", json!("0.14.0")),
            ("/protocolVersion", Value::Null),
            ("/protocolVersion/minor", json!(99)),
            ("/capabilities", json!([])),
            ("/capabilities/0", json!("online.package.check-updates")),
            ("/trust/signature", Value::Null),
            ("/trust/signature/value", json!("  ")),
            ("/trust/signature/algorithm", json!("unsigned")),
            ("/trust/signature/certificateSha256", json!("ab".repeat(32))),
            ("/trust/mode", json!("development-unsigned")),
        ] {
            let mut bad = files.clone();
            edit(&mut bad, path, |doc| {
                *doc.pointer_mut(pointer).unwrap() = value
            });
            assert!(check(target, bad).is_err(), "{pointer}");
        }
        let mut bad = files.clone();
        edit(&mut bad, path, |doc| {
            doc["capabilities"][0] = doc["capabilities"][1].clone();
        });
        assert!(check(target, bad).is_err());
        let mut bad = files.clone();
        edit(&mut bad, path, |doc| {
            doc["workers"][platform]["relativePath"] = json!("worker/operation-worker");
        });
        assert!(check(target, bad).is_err());
        let mut bad = files.clone();
        edit(&mut bad, path, |doc| {
            doc["workers"]["other"] = doc["workers"][platform].clone();
        });
        assert!(check(target, bad).is_err());
        files.get_mut(path).unwrap().resize(131_073, b' ');
        assert!(check(target, files).is_err());
    }
}
