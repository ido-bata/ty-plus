use super::bundle::{artifact, executable, signature, version};
use super::*;
use serde_json::json;
use std::process::Stdio;
use ty_plus_protocol::{AcceptedEvent, EventEnvelope, ResponseEnvelope};

#[test]
fn native_uninstall_cannot_send_a_legacy_or_incomplete_request() {
    let root = tempfile::tempdir().unwrap();
    let method = Method::OnlinePackageUninstall;
    let cep = json!({"contentId":"fade"});
    assert!(request(root.path(), method, cep.clone()).is_err());
    assert!(serde_json::from_value::<ty_plus_protocol::OnlinePackageUninstallRequest>(cep).is_ok());
    let approved = json!({
        "contentId":"fade","revision":4,"installedSha256":"a".repeat(64),
        "transactionSha256":"b".repeat(64),"receiptSha256":"c".repeat(64)
    });
    assert!(request(root.path(), method, approved.clone()).is_ok());
    assert!(
        serde_json::from_value::<ty_plus_protocol::OnlinePackageUninstallRequest>(approved.clone())
            .is_err()
    );
    for key in [
        "revision",
        "installedSha256",
        "transactionSha256",
        "receiptSha256",
    ] {
        let mut incomplete = approved.clone();
        incomplete.as_object_mut().unwrap().remove(key);
        assert!(request(root.path(), method, incomplete.clone()).is_err());
        assert!(
            serde_json::from_value::<ty_plus_protocol::PackageRemovalRequest>(incomplete).is_err()
        );
    }
}

#[test]
fn a_valid_frame_alone_cannot_hide_abnormal_worker_exit() {
    let root = tempfile::tempdir().unwrap();
    for mode in ["ok", "abnormal"] {
        let mut command = Command::new("bun");
        command
            .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/catalog-response.ts"))
            .arg(mode)
            .current_dir(root.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped());
        let req = request(
            root.path(),
            Method::OnlineCatalogSearch,
            json!({"q":"fade"}),
        )
        .unwrap();
        let result = exchange(command, req, &AtomicBool::new(false));
        if mode == "ok" {
            assert_eq!(result.unwrap()["items"], json!([]));
        } else {
            assert!(result.is_err());
        }
    }
}

#[test]
fn require_macos_universal_executable_and_valid_offsets() {
    let mut bytes = [0u8; 128];
    bytes[0..4].copy_from_slice(&[0xca, 0xfe, 0xba, 0xbe]);
    bytes[4..8].copy_from_slice(&2u32.to_be_bytes());
    for (index, cpu) in [0x0100_0007u32, 0x0100_000c].into_iter().enumerate() {
        let record = 8 + index * 20;
        let offset = 64 + index * 32;
        bytes[record..record + 4].copy_from_slice(&cpu.to_be_bytes());
        bytes[record + 8..record + 12].copy_from_slice(&(offset as u32).to_be_bytes());
        bytes[record + 12..record + 16].copy_from_slice(&32u32.to_be_bytes());
        bytes[offset..offset + 4].copy_from_slice(&[0xcf, 0xfa, 0xed, 0xfe]);
        bytes[offset + 4..offset + 8].copy_from_slice(&cpu.to_le_bytes());
        bytes[offset + 12..offset + 16].copy_from_slice(&2u32.to_le_bytes());
    }
    assert!(executable(io::Cursor::new(bytes), false).unwrap());
    assert!(!executable(io::Cursor::new(bytes), true).unwrap());
    bytes[16] = 0xff;
    assert!(!executable(io::Cursor::new(bytes), false).unwrap());
}

fn manifest() -> Value {
    let sha = "ab".repeat(32);
    let schema: Value = serde_json::from_str(include_str!(
        "../../../../rust/crates/protocol/generated/wire.schema.json"
    ))
    .unwrap();
    json!({"productVersion":version(),"extensionVersion":version(),
            "capabilities":schema["canonicalMethods"],
            "protocolVersion":CURRENT_PROTOCOL_VERSION,
            "trust":{"mode":"release","signature":{"algorithm":"codesign","value":"ok","certificateSha256":sha}},
            "workers":{"macos":{"relativePath":format!("worker/versions/{sha}/macos/operation-worker"),
                "sha256":sha,"signature":{"algorithm":"codesign","value":"ok","certificateSha256":sha}}}})
}

#[test]
fn reject_substituted_paths_missing_capabilities_and_unsigned_workers() {
    let valid = manifest();
    assert!(artifact(&valid, false).is_ok());
    let mut trial = valid.clone();
    trial["trust"] = json!({"mode":"release"});
    assert!(artifact(&trial, false).is_ok());
    for (pointer, replacement) in [
        ("/workers/macos/relativePath", json!("../run")),
        ("/workers/macos/sha256", json!("ef".repeat(32))),
        ("/capabilities", json!(["online.download"])),
        ("/protocolVersion/major", json!(7)),
        ("/extensionVersion", json!("old")),
        ("/workers/macos/signature", Value::Null),
        ("/trust", Value::Null),
        ("/trust/signature/value", json!("")),
    ] {
        let mut bad = valid.clone();
        *bad.pointer_mut(pointer).unwrap() = replacement;
        assert!(artifact(&bad, false).is_err());
    }
    assert!(!signature(&json!({}), true));
    let mut dev = valid;
    dev["trust"] = json!({"mode":"development-unsigned"});
    assert!(artifact(&dev, false).is_err());
}

#[test]
fn require_accepted_and_one_complete_response_for_the_same_invocation() {
    let root = tempfile::tempdir().unwrap();
    let req = request(root.path(), Method::OnlineCatalogSearch, json!({})).unwrap();
    let meta = &req.metadata;
    let accepted = WireMessage::Event(EventEnvelope {
        protocol_version: CURRENT_PROTOCOL_VERSION,
        request_id: meta.request_id.clone(),
        session_id: meta.session_id.clone(),
        payload: EventPayload::Accepted(AcceptedEvent {
            request_id: meta.request_id.clone(),
            session_id: meta.session_id.clone(),
        }),
    });
    let response = WireMessage::Response(ResponseEnvelope {
        protocol_version: CURRENT_PROTOCOL_VERSION,
        request_id: meta.request_id.clone(),
        session_id: meta.session_id.clone(),
        outcome: ResponseOutcome::Success {
            payload: json!({"items":[]}),
            warnings: vec![],
        },
    });
    let mut data = vec![];
    send(&mut data, &accepted).unwrap();
    let offset = data.len();
    assert!(receive(data.as_slice(), meta).is_err());
    send(&mut data, &response).unwrap();
    assert_eq!(receive(data.as_slice(), meta).unwrap(), json!({"items":[]}));
    assert!(receive(&data[offset..], meta).is_err());
    assert!(receive(&data[..data.len() - 1], meta).is_err());
    let other = request(root.path(), Method::OnlineCatalogSearch, json!({})).unwrap();
    assert!(receive(data.as_slice(), &other.metadata).is_err());
    send(&mut data, &response).unwrap();
    assert!(receive(data.as_slice(), meta).is_err());
    assert!(receive(&u32::MAX.to_be_bytes()[..], meta).is_err());
}
