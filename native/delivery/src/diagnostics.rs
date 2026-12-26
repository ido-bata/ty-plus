//! Development-only, process-local history. Never retain project names, file paths,
//! script arguments or exception text from user content.
use serde_json::{json, Value};
use std::{collections::VecDeque, panic::Location};

#[derive(Default)]
pub struct History {
    events: VecDeque<Value>,
    next: u64,
    pending: bool,
}

const CAPACITY: usize = 128;

impl History {
    fn push(&mut self, mut event: Value) {
        if self.events.len() == CAPACITY {
            self.events.pop_front();
        }
        self.next += 1;
        event["id"] = json!(self.next);
        self.events.push_back(event);
    }

    pub fn host(&mut self, version: Option<String>) {
        let valid = version.filter(|v| {
            v.len() <= 48
                && v.starts_with(|c: char| c.is_ascii_digit())
                && v.bytes()
                    .all(|b| b.is_ascii_digit() || matches!(b, b'.' | b'x'))
        });
        self.push(
            json!({"source":"host", "error":valid.is_none(), "version":valid,
                         "cpu":std::env::consts::ARCH, "os":std::env::consts::OS}),
        );
    }

    pub fn activity(&mut self, pending: bool) {
        if self.pending != pending {
            self.pending = pending;
            self.push(json!({"source":"panel", "error":false, "pending":pending}));
        }
    }

    pub fn failure(&mut self, source: &'static str, site: &Location<'_>) {
        let file = site.file().rsplit(['/', '\\']).next();
        self.push(json!({"source":source, "error":true, "file":file, "line":site.line()}));
    }

    pub fn inspect(&mut self, request: &Value) -> Result<Value, String> {
        match request.as_str() {
            Some("all") => Ok(json!(self.events)),
            Some("errors") => Ok(Value::Array(
                self.events
                    .iter()
                    .filter(|item| item["error"] == true)
                    .cloned()
                    .collect(),
            )),
            Some("clear") => {
                self.events.clear();
                Ok(Value::Null)
            }
            _ => Err("Expected all, errors or clear.".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregate_filter_reopen_and_clear_without_accepting_scripts() {
        let mut history = History::default();
        history.host(Some("27.0.0x15".into()));
        history.activity(true);
        history.activity(true);
        history.failure("reader", Location::caller());
        history.activity(false);
        let first = history.inspect(&json!("all")).unwrap();
        assert_eq!(first.as_array().unwrap().len(), 4);
        assert_eq!(first[0]["version"], "27.0.0x15");
        history.host(Some("27.0.0x15".into()));
        assert_eq!(
            history.inspect(&json!("errors")).unwrap(),
            json!([first[2]])
        );
        assert!(history.inspect(&json!({"script":"anything"})).is_err());
        assert!(history.inspect(&json!("clear")).is_ok());
        assert_eq!(history.inspect(&json!("all")).unwrap(), json!([]));
        history.host(Some("private project name".into()));
        let errors = history.inspect(&json!("errors")).unwrap();
        assert!(errors[0]["version"].is_null());
        assert_eq!(errors[0]["id"], 6);
    }

    #[test]
    fn bounded_across_repeated_host_failures() {
        let mut history = History::default();
        for _ in 0..=CAPACITY {
            history.host(None);
        }
        let events = history.inspect(&json!("errors")).unwrap();
        assert_eq!(events.as_array().unwrap().len(), CAPACITY);
        assert_eq!(events[0]["id"], 2);
    }
}
