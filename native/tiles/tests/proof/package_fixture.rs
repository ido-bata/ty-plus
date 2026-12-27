//! A verified response from the controlled package worker, shared by the catalog and panel tests.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};

pub const SHA: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

pub fn retired(root: &Path) {
    let dir = root.join("packages/fade");
    fs::create_dir_all(dir.join("revisions/r1")).unwrap();
    fs::write(dir.join("revisions/r1/a.ffx"), b"old").unwrap();
    let record = json!({
        "contentId":"fade","revision":1,"payloadDir":"revisions/r1","title":"Fade",
        "type":"preset","version":"0.9.0","licenseId":"MIT","platforms":["after-effects"],
        "installedAt":"2026-10-01T00:00:00Z",
        "files":[{"path":"a.ffx","size":3,"sha256":format!("{:x}",Sha256::digest(b"old"))}],
    });
    fs::write(dir.join("installed.json"), record.to_string()).unwrap();
}

pub fn install(managed: &Path, fault: &str) -> Value {
    let dir = managed.join("packages/fade");
    let revision = match fault {
        "r1" => 1,
        "r2" => 2,
        _ => 4,
    };
    let payload = format!("revisions/r{revision}");
    fs::create_dir_all(dir.join(&payload)).unwrap();
    let bytes = if revision == 1 { b"old" } else { b"abc" };
    fs::write(dir.join(&payload).join("a.ffx"), bytes).unwrap();
    let mut record = json!({"contentId":"fade","revision":revision,"payloadDir":payload,"title":"Fade",
                        "type":"preset","version":"1.0.0","licenseId":"MIT","platforms":["after-effects"],
                        "installedAt":if fault=="legacy" {"2026-10-01T00:00:00Z"} else {"2026-12-01T00:00:00Z"},
                        "files":[{"path":"a.ffx","size":3,"sha256":SHA}]});
    if revision == 1 {
        record["version"] = json!("0.9.0");
        record["files"][0]["sha256"] = json!(format!("{:x}", Sha256::digest(bytes)));
    }
    if revision == 2 {
        let companion = dir.join(&payload).join("refs");
        fs::create_dir(&companion).unwrap();
        fs::write(companion.join("help.txt"), b"Use Fade").unwrap();
        record["files"].as_array_mut().unwrap().push(json!({
            "path":"refs/help.txt","size":8,"sha256":format!("{:x}",Sha256::digest(b"Use Fade"))
        }));
    }
    fs::write(dir.join("installed.json"), record.to_string()).unwrap();
    let installed = format!("{:x}", Sha256::digest(record.to_string()));
    let transaction = json!({
        "revision":format!("first-{installed}-{}", "a".repeat(64)),
        "timestamp":"2026-12-01T00:00:00Z"
    });
    fs::write(dir.join("installed.rev.json"), transaction.to_string()).unwrap();
    if fault != "legacy" {
        let mut evidence = json!({"revision":revision,"size":3,"sha256":SHA,"name":"a.zip"});
        if !matches!(fault, "" | "r1" | "r2") {
            evidence[fault] = Value::Null
        }
        fs::write(dir.join("archive.json"), evidence.to_string()).unwrap();
    }
    record
}

pub fn list(managed: &Path) -> Value {
    let file = managed.join("packages/fade/installed.json");
    let items = if file.exists() {
        vec![serde_json::from_slice::<Value>(&fs::read(file).unwrap()).unwrap()]
    } else {
        vec![]
    };
    json!({"items":items})
}
