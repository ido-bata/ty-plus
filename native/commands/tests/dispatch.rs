use std::{sync::mpsc, thread};
use ty_plus_commands::{Action, Asset, Failed, Panel, Preset, Request, SelectedLayers};

fn visible() -> Panel {
    let mut panel = Panel::default();
    panel.set_visible(true);
    panel
}

fn preset() -> Preset {
    Preset {
        id: "local".into(),
        revision: "v1".into(),
        asset: Some(Asset {
            path: "asset.jsx".into(),
            revision: "digest".into(),
        }),
        members: vec!["first".into(), "second".into()],
    }
}

fn target() -> SelectedLayers {
    SelectedLayers {
        project: "project:1".into(),
        composition: "comp:1".into(),
        layers: ["layer:1".into(), "layer:2".into()].into(),
    }
}

fn execute() -> Action {
    Action::Execute {
        preset: preset(),
        target: target(),
    }
}

fn never<T>(_: T) -> Result<(), Failed> {
    panic!("unexpected write")
}

#[test]
fn prompt_accepts_only_its_own_current_response() {
    let mut panel = Panel::default();
    assert!(panel.ask(execute()).is_none());
    assert_eq!(panel.begin(1).unwrap_err(), Failed::Hidden);
    panel.set_visible(true);
    let stale = panel.ask(execute()).unwrap();
    assert!(panel.ask(execute()).is_none());
    assert_eq!(panel.prompt(), Some(&execute()));
    panel.set_visible(false);
    assert!(panel.prompt().is_none());
    assert!(panel.answer(&stale, true).is_none());
    panel.set_visible(true);
    let current = panel.ask(execute()).unwrap();
    assert!(panel.answer(&stale, true).is_none());
    let mut other = visible();
    let foreign = other.ask(execute()).unwrap();
    assert!(panel.answer(&foreign, true).is_none());
    assert!(other.answer(&current, true).is_none());
    let approved = panel.answer(&current, true).unwrap();
    assert!(panel.answer(&current, true).is_none());
    assert!(panel.ask(execute()).is_none());
    assert_eq!(panel.begin(2).unwrap_err(), Failed::Busy);
    panel.cancel();
    assert_eq!(
        approved.dispatch(|_| panic!("expired"), never),
        Err(Failed::Expired)
    );
    assert!(other
        .answer(&foreign, true)
        .unwrap()
        .dispatch(|_| Some(execute()), |_| Ok(()))
        .is_ok());
    let declined = panel.ask(execute()).unwrap();
    assert!(panel.answer(&declined, false).is_none());
    assert!(panel.answer(&declined, true).is_none());
    assert!(panel.ask(execute()).is_some());
}

#[test]
fn direct_activation_and_menu_recheck_the_whole_plan() {
    let mut panel = visible();
    let mut calls = Vec::new();
    let mut apply = |plan| {
        calls.push(plan);
        Ok(())
    };
    let plan = ("tile-2", "asset-v1", target());
    let direct = panel.begin(plan.clone()).unwrap();
    assert!(panel.ask(execute()).is_none());
    assert_eq!(panel.begin(plan.clone()).unwrap_err(), Failed::Busy);
    direct.dispatch(|_| Some(plan.clone()), &mut apply).unwrap();
    let changed = panel.begin(plan.clone()).unwrap();
    assert_eq!(
        changed.dispatch(|_| Some(("tile-2", "asset-v2", target())), &mut apply),
        Err(Failed::Changed)
    );
    let closed = panel.begin(plan.clone()).unwrap();
    let menu = Request::menu(plan.clone());
    drop(panel);
    assert_eq!(
        closed.dispatch(|_| panic!("closed panel"), &mut apply),
        Err(Failed::Expired)
    );
    menu.dispatch(|_| Some(plan.clone()), &mut apply).unwrap();
    assert_eq!(calls, [plan.clone(), plan.clone()]);
    assert_eq!(
        Request::menu(plan).dispatch(|_| None, never),
        Err(Failed::NoTarget)
    );
}

#[test]
fn cancel_during_lookup_fences_a_dispatcher_without_blocking_a_new_request() {
    let mut panel = visible();
    let delayed = panel.begin(1).unwrap();
    let (arrived, wait) = mpsc::channel();
    let (resume, paused) = mpsc::channel();
    let dispatcher = thread::spawn(move || {
        delayed.dispatch(
            |_| {
                arrived.send(()).unwrap();
                paused.recv().unwrap();
                Some(1)
            },
            never,
        )
    });
    wait.recv().unwrap();
    panel.set_visible(false);
    panel.set_visible(true);
    let next = panel.begin(2).unwrap();
    resume.send(()).unwrap();
    assert_eq!(dispatcher.join().unwrap(), Err(Failed::Expired));
    assert_eq!(panel.begin(3).unwrap_err(), Failed::Busy);
    assert_eq!(next.dispatch(|_| Some(2), Ok), Ok(2));
}

#[test]
fn revocation_cannot_release_an_already_started_write() {
    let mut panel = visible();
    let request = panel.begin(1).unwrap();
    request
        .dispatch(
            |_| Some(1),
            |_| {
                panel.cancel();
                assert_eq!(panel.begin(2).unwrap_err(), Failed::Busy);
                Ok(())
            },
        )
        .unwrap();
    assert!(panel.begin(2).is_ok());
}

#[test]
fn deletion_and_any_stale_input_prevent_confirmed_execution() {
    let mut panel = visible();
    let mut approve = || {
        let ticket = panel.ask(execute()).unwrap();
        panel.answer(&ticket, true).unwrap()
    };
    assert_eq!(approve().dispatch(|_| None, never), Err(Failed::NoTarget));
    type Mutation = fn(&mut Preset, &mut SelectedLayers);
    let changes: &[Mutation] = &[
        |p, _| p.id.push('2'),
        |p, _| p.revision.push('2'),
        |p, _| p.asset = None,
        |p, _| p.asset.as_mut().unwrap().path = "other.jsx".into(),
        |p, _| p.asset.as_mut().unwrap().revision.push('2'),
        |p, _| p.members.swap(0, 1),
        |_, t| t.project.push('2'),
        |_, t| t.composition.push('2'),
        |_, t| {
            t.layers.remove("layer:1");
            t.layers.insert("layer:3".into());
        },
    ];
    for change in changes {
        let (mut preset, mut target) = (preset(), target());
        change(&mut preset, &mut target);
        let current = Action::Execute { preset, target };
        assert_eq!(
            approve().dispatch(|_| Some(current), never),
            Err(Failed::Changed)
        );
    }
}

#[test]
fn unregister_and_original_file_deletion_require_distinct_approvals() {
    let mut panel = visible();
    let remove = Action::Unregister(preset());
    let ticket = panel.ask(remove).unwrap();
    let approval = panel.answer(&ticket, true).unwrap();
    assert_eq!(
        approval.dispatch(|_| Some(Action::DeleteOriginal(preset())), never),
        Err(Failed::Changed)
    );
    let missing_asset = Preset {
        asset: None,
        ..preset()
    };
    assert!(panel.ask(Action::DeleteOriginal(missing_asset)).is_none());
    let ticket = panel.ask(Action::DeleteOriginal(preset())).unwrap();
    let approval = panel.answer(&ticket, true).unwrap();
    let mut calls = Vec::new();
    approval
        .dispatch(
            |_| Some(Action::DeleteOriginal(preset())),
            |a| {
                calls.push(a);
                Ok(())
            },
        )
        .unwrap();
    assert_eq!(calls, [Action::DeleteOriginal(preset())]);
}

#[test]
fn host_outcomes_are_not_retried() {
    let mut panel = visible();
    let mut calls = 0;
    for outcome in [
        Ok(()),
        Err(Failed::Unchanged("locked".into())),
        Err(Failed::Partial("layer:1".into())),
        Err(Failed::Unknown("lost response".into())),
    ] {
        let ticket = panel.ask(execute()).unwrap();
        let approval = panel.answer(&ticket, true).unwrap();
        let result = approval.dispatch(
            |_| Some(execute()),
            |actual| {
                calls += 1;
                assert_eq!(actual, execute());
                outcome.clone()
            },
        );
        assert_eq!(result, outcome);
        assert!(panel.answer(&ticket, true).is_none());
    }
    assert_eq!(calls, 4);
}

#[test]
fn cancel_during_lookup_discards_stale_errors() {
    let mut panel = visible();
    for result in [None, Some(2)] {
        let request = panel.begin(1).unwrap();
        assert_eq!(
            request.dispatch(
                |_| {
                    panel.cancel();
                    result
                },
                never
            ),
            Err(Failed::Expired)
        );
    }
}

#[test]
fn invalid_confirmation_targets_are_rejected_before_display() {
    let mut panel = visible();
    for preset in [
        Preset {
            id: String::new(),
            ..preset()
        },
        Preset {
            revision: String::new(),
            ..preset()
        },
        Preset {
            members: vec![String::new()],
            ..preset()
        },
        Preset {
            asset: Some(Asset {
                path: "a.jsx".into(),
                revision: String::new(),
            }),
            ..preset()
        },
    ] {
        assert!(panel.ask(Action::Unregister(preset)).is_none());
    }
    for target in [
        SelectedLayers {
            project: String::new(),
            ..target()
        },
        SelectedLayers {
            composition: String::new(),
            ..target()
        },
        SelectedLayers {
            layers: Default::default(),
            ..target()
        },
        SelectedLayers {
            layers: [String::new()].into(),
            ..target()
        },
    ] {
        assert!(panel
            .ask(Action::Execute {
                preset: preset(),
                target
            })
            .is_none());
    }
    assert!(panel.prompt().is_none());
    assert!(panel.ask(execute()).is_some());
}
