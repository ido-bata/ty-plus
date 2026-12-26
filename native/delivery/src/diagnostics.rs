//! Development-only, process-local history. Never retain project names, file paths,
//! script arguments or exception text from user content.
use serde_json::{json, Value};
use std::{cell::RefCell, collections::VecDeque, panic::Location};

thread_local! {
    static HISTORY: RefCell<History> = RefCell::new(History::default());
}

pub fn host(version: Option<String>) {
    HISTORY.with(|history| history.borrow_mut().host(version));
}

pub fn activity(pending: bool) {
    HISTORY.with(|history| history.borrow_mut().activity(pending));
}

pub fn inspect(request: &Value) -> Result<Value, String> {
    HISTORY.with(|history| history.borrow_mut().inspect(request))
}

// The reader owns the reply, including the session and the layer list. Never
// borrow the history across a host call: AE can re-enter the panel while reading.
#[track_caller]
pub fn observe<T>(request: &Value, read: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let result = if request.is_null() {
        read()
    } else {
        Err("Observation takes no arguments.".into())
    };
    if result.is_err() {
        let site = Location::caller();
        HISTORY.with(|history| history.borrow_mut().failure(site));
    }
    result
}

#[derive(Default)]
struct History {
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

    fn host(&mut self, version: Option<String>) {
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

    fn activity(&mut self, pending: bool) {
        if self.pending != pending {
            self.pending = pending;
            self.push(json!({"source":"panel", "error":false, "pending":pending}));
        }
    }

    fn failure(&mut self, site: &Location<'_>) {
        let file = site.file().rsplit(['/', '\\']).next();
        self.push(json!({"source":"observe", "error":true, "file":file, "line":site.line()}));
    }

    fn inspect(&mut self, request: &Value) -> Result<Value, String> {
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
#[path = "../../panel/src/probe/observation.rs"]
mod observation;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_observer_returns_the_original_flat_record_and_rejects_rewrapping() {
        let token = "fixture-diagnostic-session";
        let read = |data: Value| {
            observe(&Value::Null, || {
                observation::read(&data.to_string(), Some(token.into())).map_err(str::to_owned)
            })
        };
        let raw = json!({"ae":"27","os":"fixture","comp":5,"fps":24,"layers":[{"id":8}]});
        let record = read(raw.clone()).unwrap();
        assert_eq!(record["session"], token);
        assert_eq!(record["layers"], raw["layers"]);
        assert!(read(record).is_err());
        assert!(read(json!({"layers":raw})).is_err());
    }

    #[test]
    fn aggregate_filter_reopen_and_clear_without_accepting_scripts() {
        let mut history = History::default();
        history.host(Some("27.0.0x15".into()));
        history.activity(true);
        history.activity(true);
        history.failure(Location::caller());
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
    fn inspection_never_repackages_or_retains_the_observation() {
        inspect(&json!("clear")).unwrap();
        let snapshot = json!({
            "session":"private-session", "ae":"27.0", "os":"fixture", "comp":9, "fps":24,
            "layers":[{"id":2, "selected":true, "keys":[{"time":1.0, "value":50}]}]
        });
        host(Some("27.0".into()));
        activity(true);
        let before = inspect(&json!("all")).unwrap();
        let received = observe(&Value::Null, || {
            assert_eq!(inspect(&json!("all")).unwrap(), before);
            Ok(snapshot.clone())
        })
        .unwrap();
        assert_eq!(received, snapshot);
        assert_eq!(inspect(&json!("all")).unwrap(), before);
        let error = observe::<()>(&Value::Null, || Err("private project".into())).unwrap_err();
        assert_eq!(error, "private project");
        let failures = inspect(&json!("errors")).unwrap();
        assert_eq!(failures.as_array().unwrap().len(), 1);
        assert_eq!(failures[0]["source"], "observe");
        assert_eq!(failures[0]["file"], "diagnostics.rs");
        assert!(failures[0]["line"].as_u64().unwrap() > 0);
        assert!(!inspect(&json!("all"))
            .unwrap()
            .to_string()
            .contains("private"));
        inspect(&json!("clear")).unwrap();
        assert_eq!(observe(&Value::Null, || Ok(snapshot.clone())), Ok(snapshot));
    }

    #[test]
    fn reject_payloads_before_reading_the_host() {
        for args in [
            json!("app.version"),
            json!({"script":"anything"}),
            json!([]),
        ] {
            let result = observe::<()>(&args, || panic!("Unexpected host read"));
            assert!(result.is_err());
            assert!(inspect(&args).is_err());
        }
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
