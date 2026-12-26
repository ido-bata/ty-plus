use ty_plus_operations::selection::{Command, Memory, Selection, SelectionPlan};
use ty_plus_tiles::{Failed, Panel, Request};

fn target(layers: &[u32]) -> Selection {
    Selection::new("project".into(), 12, layers).unwrap()
}

#[test]
fn menu_and_panel_share_a_bookmark_but_not_a_lifetime() {
    let mut memory = Memory::default();
    let selected = target(&[31, 54]);
    let plan = memory
        .preview(Command::Remember, selected.clone(), |_| true)
        .unwrap();
    let mut panel = Panel::default();
    panel.set_visible(true);
    panel
        .begin(plan.clone())
        .unwrap()
        .try_dispatch(
            |_| Ok(plan),
            |current| {
                memory
                    .remember(current.target)
                    .map_err(|_| Failed::NoTarget)
            },
        )
        .unwrap();
    let recall = |ids: &[u32]| {
        memory
            .preview(Command::Recall, target(ids), |_| true)
            .unwrap()
    };
    let request = panel.begin(recall(&[18])).unwrap();
    panel.set_visible(false);
    assert_eq!(
        Request::menu(recall(&[18])).try_dispatch(|_| Ok(recall(&[18])), |plan| Ok(plan.changes)),
        Ok(selected.layers)
    );
    panel.set_visible(true);
    assert_eq!(
        request.try_dispatch(|_| panic!(), never),
        Err(Failed::Expired)
    );
    assert_eq!(
        panel
            .begin(recall(&[18]))
            .unwrap()
            .try_dispatch(|_| Ok(recall(&[19])), never),
        Err(Failed::Changed)
    );
}

fn never(_: SelectionPlan) -> Result<(), Failed> {
    panic!("a stale request reached the host");
}

#[test]
fn preserve_specific_failures_and_never_retry_a_partial_host_write() {
    let mut memory = Memory::default();
    memory.remember(target(&[12, 81])).unwrap();
    let recall = || {
        memory
            .preview(Command::Recall, target(&[25]), |_| true)
            .unwrap()
    };
    let missing = Failed::Unchanged("Layer removed.".into());
    assert_eq!(
        Request::menu(recall()).try_dispatch(|_| Err(missing.clone()), never),
        Err(missing)
    );
    let mut calls = 0;
    let result: Result<(), Failed> = Request::menu(recall()).try_dispatch(
        |_| Ok(recall()),
        |_| {
            calls += 1;
            Err(Failed::Partial("Check the selection.".into()))
        },
    );
    assert!(matches!(result, Err(Failed::Partial(_))));
    assert_eq!(calls, 1);
}
