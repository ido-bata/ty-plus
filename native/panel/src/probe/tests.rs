use super::read;
use serde_json::json;

const TOKEN: &str = "test-session-captions-01";
const HOST: &str = r#"{"ae":"fixture","os":"fixture","comp":9,"fps":30,"layers":[{"id":2}]}"#;

#[test]
fn session_and_host_fields_share_one_record() {
    let observation = read(HOST, Some(TOKEN.into())).unwrap();
    assert_eq!(
        observation,
        json!({"ae":"fixture","os":"fixture","comp":9,"fps":30,
        "layers":[{"id":2}],"session":TOKEN})
    );
}

#[test]
fn missing_or_nested_layers_and_reused_sessions_are_rejected() {
    for session in [
        None,
        Some("short".into()),
        Some("not a valid session".into()),
    ] {
        assert!(read(HOST, session).is_err());
    }
    let parsed: serde_json::Value = serde_json::from_str(HOST).unwrap();
    for bad in [json!({}), json!({"layers":parsed}), json!([{"id":2}])] {
        assert!(read(&bad.to_string(), Some(TOKEN.into())).is_err());
    }
    let mut nested = parsed.clone();
    nested["layers"] = parsed;
    assert!(read(&nested.to_string(), Some(TOKEN.into())).is_err());
    let first = read(HOST, Some(TOKEN.into())).unwrap();
    assert!(read(&first.to_string(), Some(TOKEN.into())).is_err());
}
