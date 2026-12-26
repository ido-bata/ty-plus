use ty_plus_commands::{catalog::Selection, Action, Panel};
use ty_plus_protocol::OnlineCatalogSearchItem;

fn detail() -> OnlineCatalogSearchItem {
    serde_json::from_str(include_str!(
        "../../../docs/architecture/catalog/fixtures/v1/detail.preset.json"
    ))
    .unwrap()
}

#[test]
fn package_is_not_a_loose_file() {
    assert!(Selection::from_detail(&detail(), 0).is_none());
}

#[test]
fn no_file_in_a_multi_file_entry_can_be_selected() {
    let mut entry = detail();
    entry.files[0].name = "run.jsx".into();
    let mut second = entry.files[0].clone();
    second.name = "look.ffx".into();
    entry.files.push(second);
    for i in 0..2 {
        assert!(Selection::from_detail(&entry, i).is_none());
    }
}

#[test]
fn hiding_after_confirmation_revokes_the_worker_request() {
    let mut entry = detail();
    entry.files[0].name = "look.ffx".into();
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = panel
        .ask(Action::Download(Selection::from_detail(&entry, 0).unwrap()))
        .unwrap();
    let approval = panel.answer(&ticket, true).unwrap();
    panel.set_visible(false);
    panel.set_visible(true);
    assert!(approval.download().is_none());
}

fn native_layout(item: &OnlineCatalogSearchItem) -> serde_json::Value {
    use ty_plus_commands::catalog::PresetType;
    let Some(selection) = Selection::from_detail(item, 0) else {
        return serde_json::Value::Null;
    };
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = panel.ask(Action::Download(selection)).unwrap();
    let Some(Action::Download(prompt)) = panel.prompt() else {
        panic!("missing download confirmation");
    };
    let (id, file) = prompt.detail();
    let id = id.to_owned();
    let file = file.clone();
    let destination = prompt.destination();
    let preset_type = match prompt.preset_type() {
        PresetType::Preset => "preset",
        PresetType::Script => "script",
    };
    let request = panel.answer(&ticket, true).unwrap().download().unwrap();
    assert!(panel.answer(&ticket, true).is_none());
    assert!(request.signed.is_none());
    assert_eq!(request.preset_id, Some(id));
    assert_eq!(request.expected, Some(file));
    assert_eq!(request.destination, destination);
    serde_json::json!({
        "presetId": request.preset_id,
        "presetType": preset_type,
        "expected": request.expected,
        "destination": request.destination,
    })
}

#[test]
fn worker_uses_the_confirmed_snapshot_even_if_another_catalog_row_is_loaded() {
    let mut entry = detail();
    entry.files[0].name = "look.FFX".into();
    assert!(Selection::from_detail(&entry, 1).is_none());
    let mut panel = Panel::default();
    panel.set_visible(true);
    let ticket = panel
        .ask(Action::Download(Selection::from_detail(&entry, 0).unwrap()))
        .unwrap();
    let original = entry.clone();
    entry.content_id = "new".into();
    entry.revision += 1;
    entry.files[0].name = "new.jsx".into();
    entry.files[0].size += 1;
    entry.files[0].sha256 = "A".repeat(64);
    let worker = panel.answer(&ticket, true).unwrap().download().unwrap();
    assert_eq!(
        worker.destination,
        "downloads/vintage-film-look-r2/look.FFX"
    );
    assert_eq!(worker.preset_id, Some(original.content_id));
    let selected = worker.expected.unwrap();
    assert_eq!(selected.revision, original.revision);
    assert_eq!(selected.file_name, original.files[0].name);
    assert_eq!(selected.size_bytes, original.files[0].size);
    assert_eq!(selected.sha256, original.files[0].sha256);
    let ticket = panel
        .ask(Action::Download(Selection::from_detail(&entry, 0).unwrap()))
        .unwrap();
    let accepted = panel.answer(&ticket, true).unwrap();
    assert_eq!(
        accepted.dispatch::<()>(|_| panic!("no AE target"), |_| panic!("no execution")),
        Err(ty_plus_commands::Failed::WrongCommand)
    );
}

#[test]
fn loose_files_match_the_existing_typescript_resolver_and_worker_destination() {
    use std::process::{Command, Stdio};
    let mut valid = detail();
    valid.files[0].name = "file.ffx".into();
    let mut cases = vec![valid.clone()];
    let mut files = valid.clone();
    files.files.push(files.files[0].clone());
    cases.push(files.clone());
    files.files.clear();
    cases.push(files);
    for name in [
        "look.JSX",
        "run.jsxbin",
        "run.Js",
        "look.FFX",
        "look.ffx.js",
        "file.zip",
        "file.aex",
        "native.plugin",
        "comp.aep",
        "noext",
        ".ffx",
        "",
        ".",
        "..",
        "../escape.jsx",
        "dir/a.jsx",
        "dir\\a.jsx",
        "dir:a.jsx",
        "has space.ffx",
        "trailing.jsx\n",
        &format!("{}.jsx", "a".repeat(251)),
        &format!("{}.jsx", "a".repeat(252)),
    ] {
        let mut item = valid.clone();
        item.files[0].name = name.into();
        cases.push(item);
    }
    for id in ["", ".", "..", "a/b", "a\\b", "second-entry"] {
        let mut item = valid.clone();
        item.content_id = id.into();
        cases.push(item);
    }
    for size in [0, 1, (1 << 53) - 1, 1 << 53] {
        let mut item = valid.clone();
        item.files[0].size = size;
        cases.push(item);
    }
    for digest in [
        "0".repeat(63),
        "z".repeat(64),
        "F".repeat(64),
        "f".repeat(65),
    ] {
        let mut item = valid.clone();
        item.files[0].sha256 = digest;
        cases.push(item);
    }
    for revision in [0, 1, u32::MAX] {
        let mut item = valid.clone();
        item.revision = revision;
        cases.push(item);
    }
    let mut oracle = Command::new("bun")
        .args(["run", "tests/catalog.ts"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("Bun is required for the CEP parity test");
    serde_json::to_writer(oracle.stdin.take().unwrap(), &cases).unwrap();
    let output = oracle.wait_with_output().unwrap();
    assert!(output.status.success());
    let expected: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(expected.len(), cases.len());
    for (detail, layout) in cases.iter().zip(expected) {
        assert_eq!(native_layout(detail), layout, "{detail:?}");
    }
}
