use crate::{
    editing::{unchanged, Host},
    ui::details::{Composition, Layer},
};
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use ty_plus_operations::{
    alignment, easing, motion,
    selection::{Memory, Selection},
    spatial,
};
use ty_plus_tiles::{
    catalog::{Endpoint, Method},
    workspace::Location,
    Failed,
};

const FPS: f64 = 24.;
const DURATION: f64 = 10.;
const DIMENSIONS: (i32, i32) = (1920, 1080);

struct State {
    layers: Vec<u32>,
    applied: Vec<String>,
    presets: Vec<(PathBuf, ty_plus_tiles::Target)>,
    fade: Option<motion::MotionPlan>,
    easing: Option<easing::EasingPlan>,
    changes: Vec<Value>,
    bookmarks: Memory,
}

#[derive(Clone)]
pub struct AeContext {
    state: Arc<Mutex<State>>,
    dispatch: Arc<Mutex<()>>,
    pub storage: Arc<Mutex<()>>,
    ui_thread: std::thread::ThreadId,
    pub visible: Arc<AtomicBool>,
}

pub type Ae = AeContext;

impl Default for AeContext {
    fn default() -> Self {
        Self {
            state: Arc::new(Mutex::new(State {
                layers: vec![1],
                applied: Vec::new(),
                presets: Vec::new(),
                fade: None,
                easing: None,
                changes: Vec::new(),
                bookmarks: Memory::default(),
            })),
            dispatch: Arc::default(),
            storage: Arc::default(),
            ui_thread: std::thread::current().id(),
            visible: Arc::new(AtomicBool::new(true)),
        }
    }
}

impl AeContext {
    pub fn call<T>(&self, action: impl FnOnce(&Ae) -> Result<T, ()>) -> Result<T, ()> {
        let _dispatch = self.dispatch.lock().map_err(|_| ())?;
        action(self)
    }

    pub fn changes(&self) -> Vec<Value> {
        self.state.lock().unwrap().changes.clone()
    }

    pub fn applied(&self) -> Vec<String> {
        self.state.lock().unwrap().applied.clone()
    }

    pub fn presets(&self) -> Vec<(PathBuf, ty_plus_tiles::Target)> {
        self.state.lock().unwrap().presets.clone()
    }

    pub fn fade(&self) -> motion::MotionPlan {
        self.state.lock().unwrap().fade.clone().expect("fade write")
    }

    pub fn easing(&self) -> easing::EasingPlan {
        self.state
            .lock()
            .unwrap()
            .easing
            .clone()
            .expect("easing write")
    }

    pub fn select(&self, mut ids: Vec<u32>) {
        ids.sort_unstable();
        ids.dedup();
        self.call(|ae| {
            ae.state.lock().unwrap().layers = ids;
            Ok(())
        })
        .unwrap();
    }

    fn record(&self, kind: &str) {
        self.state.lock().unwrap().applied.push(kind.into());
    }
}

pub mod host {
    use super::{dock::Lease, Ae, AeContext, Failed};
    use ty_plus_tiles::{Ready, Target};

    #[derive(Clone, PartialEq)]
    pub struct Observation {
        pub target: Target,
        pub label: String,
    }

    pub fn visible(ae: &Ae) -> bool {
        ae.visible.load(std::sync::atomic::Ordering::Acquire)
    }

    pub fn selection(ae: &Ae) -> Result<Target, Failed> {
        let layers = ae.state.lock().unwrap().layers.clone();
        if layers.contains(&0) {
            return Err(Failed::NoTarget);
        }
        Ok(Target {
            project: "Studio".into(),
            comp: 1,
            layers,
            position: "0 @ 24 fps".into(),
        })
    }

    pub fn observation(ae: &Ae) -> Result<Observation, Failed> {
        Ok(Observation {
            target: selection(ae)?,
            label: "Studio composition".into(),
        })
    }

    pub fn apply(ctx: &AeContext, lease: Lease, ready: Ready) -> Result<String, Failed> {
        ctx.call(|ae| {
            if !lease.observe(ae) {
                return Ok(Err(Failed::Hidden));
            }
            Ok(ready.apply(
                || selection(ae).ok(),
                |file, target| {
                    ae.state.lock().unwrap().presets.push((file.into(), target));
                    ae.record("ffx");
                    Ok("Applied preset.".into())
                },
            ))
        })
        .map_err(|_| Failed::Unknown("Host unavailable.".into()))?
    }
}

pub use dock::Dock;

pub mod dock {
    use super::{host, Ae, AeContext, Arc, AtomicBool, Ordering};

    #[derive(Clone, Default)]
    pub struct Lease {
        open: Arc<AtomicBool>,
        ctx: Option<AeContext>,
    }

    impl Lease {
        pub fn target(&self) -> Option<host::Observation> {
            let ctx = self.ctx.as_ref().filter(|_| self.active())?;
            host::observation(ctx).ok()
        }

        pub fn active(&self) -> bool {
            if let Some(ctx) = &self.ctx {
                if std::thread::current().id() != ctx.ui_thread {
                    // Hold the host's liveness reply to exercise in-flight edits.
                    let _reply = ctx.storage.lock().unwrap();
                }
            }
            self.open.load(Ordering::Acquire)
        }

        pub fn observe(&self, ae: &Ae) -> bool {
            self.active() && host::visible(ae)
        }
    }

    #[derive(Default)]
    pub struct Dock {
        pub lease: Lease,
    }

    impl Dock {
        pub fn new() -> Self {
            Self::default()
        }

        pub fn watch(&mut self, ctx: AeContext, _: cpui::Waker) -> bool {
            self.close();
            self.lease = Lease {
                open: Arc::new(AtomicBool::new(true)),
                ctx: Some(ctx),
            };
            true
        }

        pub fn close(&self) {
            self.lease.open.store(false, Ordering::Release);
        }
    }

    impl Drop for Dock {
        fn drop(&mut self) {
            self.close();
        }
    }
}

pub mod bookmark {
    use super::{unchanged, Failed, Host};
    use crate::editing::Controls;
    pub use ty_plus_operations::selection::Command;
    use ty_plus_operations::selection::SelectionPlan;

    fn preview(host: &Host<'_>, command: Command) -> Result<SelectionPlan, Failed> {
        host.ae
            .state
            .lock()
            .unwrap()
            .bookmarks
            .preview(command, host.target.clone(), |_| true)
            .map_err(unchanged)
    }

    fn apply(host: &Host<'_>, plan: SelectionPlan) -> Result<String, Failed> {
        let mut state = host.ae.state.lock().unwrap();
        match plan.definition {
            Command::Remember => {
                let count = state.bookmarks.remember(plan.target).map_err(unchanged)?;
                Ok(format!("Remembered {count} layers for this session."))
            }
            Command::Recall => {
                state.layers = plan.changes.into_iter().collect();
                Ok(format!("Selected {} layers.", state.layers.len()))
            }
        }
    }

    pub fn from_panel(controls: &mut Controls<'_>, command: Command) -> Result<(), Failed> {
        let plan = controls.inspect(move |host| preview(host, command))?;
        controls.submit(plan, |host, plan| preview(host, plan.definition), apply)
    }
}

pub fn details(host: &Host<'_>, show_times: bool) -> Composition {
    let selected = if show_times {
        layers(host)
            .map(|(id, index)| Layer {
                id,
                index: index as i32,
                name: format!("Layer {id}"),
                start: layer_start(index),
                duration: layer_end(index) - layer_start(index),
                locked: false,
            })
            .collect()
    } else {
        Vec::new()
    };
    Composition {
        project: host.target.comp.project.clone(),
        name: "Studio composition".into(),
        id: host.target.comp.id,
        dimensions: DIMENSIONS,
        fps: FPS,
        seconds: DURATION,
        count: host.target.layers.len() as i32,
        selected,
    }
}

pub fn run_script(_: &Ae, _: &str) -> Result<String, Failed> {
    Err(unchanged("The offscreen host does not run scripts."))
}

fn layers<'a>(host: &'a Host<'_>) -> impl Iterator<Item = (u32, u32)> + 'a {
    host.target
        .layers
        .iter()
        .enumerate()
        .map(|(index, &id)| (id, index as u32))
}

fn layer_start(index: u32) -> f64 {
    ((f64::from(index) / (1. + f64::from(index)) * 2.) * FPS).round() / FPS
}

fn layer_end(index: u32) -> f64 {
    4. + layer_start(index) * 2.
}

pub fn motion_snapshot(host: &Host<'_>) -> Result<motion::Snapshot, Failed> {
    let layers = layers(host)
        .map(|(id, index)| motion::Source {
            id,
            index,
            in_point: layer_start(index),
            out_point: layer_end(index),
            opacity: Ok(100.),
        })
        .collect();
    Ok(motion::Snapshot {
        target: host.target.clone(),
        fps: FPS,
        duration: DURATION,
        layers,
    })
}

pub fn fade_apply(host: &Host<'_>, plan: motion::MotionPlan) -> Result<String, Failed> {
    host.ae.state.lock().unwrap().changes.push(json!({
        "motion":plan.definition, "layers":plan.target.layers,
        "frames":plan.changes.fades.iter().map(|k|[k.start * plan.changes.fps, k.end * plan.changes.fps, k.opacity]).collect::<Vec<_>>()
    }));
    host.ae.record("fade");
    let count = plan.changes.fades.len();
    host.ae.state.lock().unwrap().fade = Some(plan);
    Ok(if count == 1 {
        "Added two opacity keys to the selected layer.".into()
    } else {
        format!("Added two opacity keys on each of {count} layers.")
    })
}

pub fn easing_segment(_: &Host<'_>, layer: u32) -> Result<Vec<easing::Segment>, Failed> {
    let side = easing::Side {
        kind: easing::Kind::Linear,
        speed: 100.,
        influence: 100. / 3.,
    };
    let key = |index, time, value| easing::Key {
        index,
        time,
        value,
        incoming: side,
        outgoing: side,
    };
    Ok(vec![easing::Segment {
        stream: format!("Layer {layer} / Opacity"),
        first: key(1., 0., 0.),
        last: key(2., 1., 100.),
        samples: [25., 50., 75.],
    }])
}

pub fn easing_apply(host: &Host<'_>, plan: easing::EasingPlan) -> Result<String, Failed> {
    let segments: Vec<_> = plan
        .changes
        .segments
        .iter()
        .map(|change| {
            json!({
                "before": change.before, "outgoing": change.outgoing,
                "incoming": change.incoming,
            })
        })
        .collect();
    host.ae.state.lock().unwrap().changes.push(json!({
        "easing":plan.definition,"layers":plan.target.layers,
        "label":plan.changes.label,"segments":segments
    }));
    host.ae.record("easing");
    host.ae.state.lock().unwrap().easing = Some(plan);
    Ok("Applied easing to the selected keys.".into())
}

pub fn easing_values(_: &Host<'_>, layer: u32) -> Result<Vec<Vec<f64>>, Failed> {
    Ok(vec![vec![f64::from(layer)], vec![100.]])
}

pub fn easing_label_names(_: &Host<'_>) -> Result<Vec<Option<String>>, Failed> {
    Ok((1..=16)
        .map(|n| Some(format!("Fixture label {n}")))
        .collect())
}

pub fn easing_paste(
    host: &Host<'_>,
    target: &Selection,
    values: Vec<Vec<f64>>,
) -> Result<String, Failed> {
    let count = values.len();
    host.ae.state.lock().unwrap().changes.push(json!({
        "keyValues": values, "layers": target.layers,
    }));
    host.ae.record("key-values");
    Ok(format!("Pasted {count} key values."))
}

pub fn alignment_snapshot(host: &Host<'_>) -> Result<alignment::Snapshot, Failed> {
    let frame = |seconds: f64| (seconds * FPS).round() as i32;
    Ok(alignment::Snapshot {
        selection: host.target.clone(),
        fps: FPS,
        duration: frame(DURATION),
        layers: layers(host)
            .map(|(id, index)| alignment::Span {
                id,
                index,
                start: frame(layer_start(index)),
                end: frame(layer_end(index)),
            })
            .collect(),
    })
}

pub fn timing_apply(host: &Host<'_>, plan: alignment::AlignmentPlan) -> Result<String, Failed> {
    host.ae.record("align timing");
    Ok(if plan.definition == alignment::Alignment::TrimShortest {
        "Trimmed the OUT points."
    } else {
        "Moved the layers without trimming."
    }
    .into())
}

pub fn spatial_scene(host: &Host<'_>) -> Result<spatial::Scene, Failed> {
    if host.target.layers.is_empty() {
        return Err(unchanged("Select at least one 2D layer."));
    }
    let vector = |xy| spatial::Vector { xy, z: None };
    Ok(spatial::Scene {
        target: host.target.clone(),
        size: [f64::from(DIMENSIONS.0), f64::from(DIMENSIONS.1)],
        time: 0.,
        layers: layers(host)
            .map(|(id, index)| spatial::Layer {
                id,
                index,
                source: spatial::Bounds {
                    min: [0., 0.],
                    max: [160., 90.],
                },
                anchor: vector([80., 45.]),
                position: vector([320. + f64::from(index) * 100., 240.]),
                scale: vector([100., 100.]),
                rotation: 0.,
            })
            .collect(),
    })
}

pub fn spatial_apply(host: &Host<'_>, plan: spatial::Arrangement) -> Result<String, Failed> {
    let geometry: Vec<_> = plan
        .changes
        .edits
        .iter()
        .map(|edit| {
            json!({
                "layer": edit.after.id,
                "position": edit.after.position.xy,
                "anchor": edit.after.anchor.xy,
            })
        })
        .collect();
    host.ae
        .state
        .lock()
        .unwrap()
        .changes
        .push(json!({"geometry": geometry}));
    host.ae.record("align geometry");
    let count = plan.changes.edits.len();
    Ok(if count == 1 {
        "Updated one layer.".into()
    } else {
        format!("Updated {count} layers.")
    })
}

pub fn location() -> Location {
    Location::Preferences(PathBuf::from(
        std::env::var_os("TY_PLUS_PROOF_HOME").unwrap_or_default(),
    ))
}

#[path = "../../tiles/tests/proof/package_fixture.rs"]
pub(crate) mod package_fixture;

#[derive(Clone)]
pub(crate) enum Network {
    Packages(Arc<AtomicUsize>),
    Online,
    Offline,
    Wait,
}

thread_local! {
    static NETWORK: RefCell<Network> = const { RefCell::new(Network::Online) };
}

pub fn packages() -> Arc<AtomicUsize> {
    let calls = Arc::new(AtomicUsize::new(0));
    NETWORK.replace(Network::Packages(calls.clone()));
    calls
}

pub fn network(mode: &str) {
    NETWORK.replace(match mode {
        "online" => Network::Online,
        "offline" => Network::Offline,
        "wait" => Network::Wait,
        _ => panic!("Unknown fixture network mode: {mode}"),
    });
}

pub(crate) fn network_state() -> Network {
    NETWORK.with_borrow(Clone::clone)
}

impl Network {
    fn available(&self, cancel: &AtomicBool) -> Result<(), Failed> {
        if matches!(self, Self::Wait) {
            let until = Instant::now() + Duration::from_secs(5);
            while Instant::now() < until && !cancel.load(Ordering::Acquire) {
                std::thread::sleep(Duration::from_millis(5));
            }
        }
        if cancel.load(Ordering::Acquire) {
            return Err(unchanged("Cancelled. Review before retrying."));
        }
        match self {
            Self::Online | Self::Packages(_) => Ok(()),
            Self::Offline => Err(unchanged("Offline. Check your connection and retry.")),
            Self::Wait => Err(unchanged("Catalog request timed out. Retry.")),
        }
    }

    pub(crate) fn feed(self, cancel: &AtomicBool) -> Option<Value> {
        self.available(cancel).ok()?;
        Some(json!({"schema":"ty-plus.notification-feed/1", "items":[]}))
    }
}

const FFX: &[u8] = b"RIFX\0\0\0\x04FaFX";
const SHA: &str = "e2080c981fb330a8a173c87eeae157a15538248991c84852e4c13d089eb4a8ba";
const DESTINATION: &str = "downloads/studio-fade-r1/studio-fade.ffx";

impl Endpoint for Network {
    fn call(
        &self,
        parent: &Path,
        method: Method,
        payload: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, Failed> {
        self.available(cancel)?;
        if let Self::Packages(attempts) = self {
            let managed = parent.join("ty-plus");
            return match method {
                Method::OnlineCatalogSearch => {
                    assert_eq!(payload["q"], "fade");
                    Ok(json!({"items":[{
                        "contentId":"fade", "revision":2, "type":"preset", "creatorId":"publisher",
                        "title":"Fade", "author":{"name":"Sample"}, "platforms":["after-effects"],
                        "license":{"id":"MIT"},"files":[{"name":"a.zip","sha256":package_fixture::SHA,"size":3}],
                        "publishedAt":"2026-12-01T00:00:00Z"
                    }],"total":1,"limit":20,"offset":0}))
                }
                Method::OnlinePackageList => Ok(package_fixture::list(&managed)),
                Method::OnlinePackageInstall => {
                    assert_eq!(payload["contentId"], "fade");
                    if attempts.fetch_add(1, Ordering::SeqCst) == 0 {
                        return Err(unchanged("Offline. Check your connection and retry."));
                    }
                    Ok(package_fixture::install(&managed, "r2"))
                }
                _ => panic!("unexpected package worker request {method:?}"),
            };
        }
        match method {
            Method::OnlineCatalogSearch => {
                let query = payload["q"].as_str().unwrap_or_default().to_lowercase();
                let total = u64::from("studio fade".contains(query.trim()));
                let offset = payload["offset"].as_u64().unwrap_or_default();
                let mut items = Vec::new();
                if offset == 0 && total == 1 {
                    items.push(json!({
                        "contentId":"studio-fade", "revision":1, "type":"preset",
                        "title":"Studio fade", "author":{"name":"Studio"},
                        "platforms":["after-effects"], "license":{"id":"MIT"},
                        "files":[{"name":"studio-fade.ffx","sha256":SHA,"size":FFX.len()}],
                        "publishedAt":"2026-12-01T00:00:00Z"
                    }));
                }
                Ok(json!({"items":items,"total":total,"limit":20,"offset":offset}))
            }
            Method::OnlineDownload if payload["destination"] == DESTINATION => {
                let path = parent.join("ty-plus").join(DESTINATION);
                fs::create_dir_all(path.parent().unwrap())
                    .and_then(|()| fs::write(&path, FFX))
                    .map_err(|error| Failed::Unchanged(error.to_string()))?;
                Ok(json!({"bytes_written":FFX.len(),"destination":DESTINATION,"sha256":SHA}))
            }
            Method::OnlinePackageList | Method::OnlinePackageCheckUpdates => {
                Ok(json!({"items":[]}))
            }
            _ => Err(unchanged("Unsupported fixture catalog request.")),
        }
    }
}
