use serde_json::Value;

pub(super) fn valid_session(token: &str) -> bool {
    token.len() >= 16
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

// observe.jsx returns a complete host observation. Only the harness owns the session.
pub(super) fn read(data: &str, session: Option<String>) -> Result<Value, &'static str> {
    let session = session
        .filter(|s| valid_session(s))
        .ok_or("Missing fixture session")?;
    let mut host: Value = serde_json::from_str(data).map_err(|_| "Invalid fixture")?;
    if host.get("session").is_some()
        || !host["layers"].is_array()
        || !host["comp"].is_u64()
        || !host["fps"].as_f64().is_some_and(|v| v > 0.0)
        || !host["ae"].is_string()
        || !host["os"].is_string()
    {
        return Err("Invalid host observation");
    }
    host["session"] = Value::String(session);
    Ok(host)
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
