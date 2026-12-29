//! Use the production grid renderer and inspect its accessible labels and hit regions.
use super::*;
use ty_plus_operations::{
    easing::{Curve, Handle},
    motion::Motion,
    Definition,
};

fn add<T: Definition>(root: &Path, name: &str, operation: T, panels: &[u8]) -> String {
    let id = library::create(
        root,
        name,
        library::New::Recipe {
            operation: T::OPERATION.into(),
            definition: String::from_utf8(operation.save().unwrap()).unwrap(),
        },
    )
    .unwrap();
    for &number in panels {
        let current = library::entries(root)
            .unwrap()
            .into_iter()
            .find(|entry| entry.id == id)
            .unwrap();
        library::edit(root, &current, library::Edit::Place(number)).unwrap();
    }
    id
}

#[test]
fn named_operations_have_independent_hits_and_keyboard_editing_never_runs_them() {
    let (_run, root) = workspace();
    let fade = add(&root, "Caption", Motion::default(), &[1, 1, 3]);
    let ease = add(
        &root,
        "Caption",
        Curve {
            incoming: Handle::LINEAR,
            outgoing: Handle::LINEAR,
            label: None,
        },
        &[1],
    );
    let saved = fs::read(root.join("workspaces/workspace-1.json")).unwrap();
    for width in [240., 360., 600.] {
        for scale in [1., 2.] {
            let mut ctx = Context::new(Theme::dark());
            let mut surface = Offscreen::new(width, 720., scale).unwrap();
            let mut dock = Dock::default();
            dock.open(&root, 1);
            settle(&mut ctx, &mut surface, &mut dock);
            let hits: Vec<_> = dock
                .frame
                .hits
                .iter()
                .filter_map(|hit| match hit.item {
                    Item::Recipe(index) => {
                        Some((index, hit.placement.clone(), hit.response.rect()))
                    }
                    _ => None,
                })
                .collect();
            assert_eq!(hits.len(), 3);
            assert_eq!(dock.frame.hits.len(), 7);
            for (i, (index, placement, area)) in hits.iter().enumerate() {
                let recipe = &dock.recipes[*index];
                assert_eq!(recipe.identity().0, if i < 2 { &fade } else { &ease });
                assert_eq!(recipe.placement_id(), Some(placement.as_str()));
                assert!(area.w >= 48. && area.h >= 48. && area.right() <= width);
                for (_, _, before) in &hits[..i] {
                    assert!(before.bottom() <= area.y || before.right() <= area.x);
                }
            }
            let tree = ctx.accessibility();
            let labels = tree
                .nodes
                .iter()
                .filter_map(|(_, node)| node.label())
                .collect::<Vec<_>>();
            assert_eq!(
                labels
                    .iter()
                    .filter(|&&label| label == "Fade · Caption")
                    .count(),
                2
            );
            assert!(labels.contains(&"Easing · Caption"));
            click(&mut ctx, &mut surface, &mut dock, hits[0].2);
            assert_eq!(dock.events, [Intent::Open(Item::Recipe(hits[0].0))]);
            ctx.input.push_key(Key::Tab);
            settle(&mut ctx, &mut surface, &mut dock);
            ctx.input.push_key(Key::Enter);
            settle(&mut ctx, &mut surface, &mut dock);
            assert_eq!(
                dock.events.last(),
                Some(&Intent::Open(Item::Recipe(hits[1].0)))
            );
            dock.tabs[0].unlocked = true;
            settle(&mut ctx, &mut surface, &mut dock);
            click(&mut ctx, &mut surface, &mut dock, hits[0].2);
            assert_eq!(dock.tabs[0].selected.as_ref().unwrap().0, hits[0].1);
            ctx.input.push_key(Key::Tab);
            settle(&mut ctx, &mut surface, &mut dock);
            ctx.input.push_key(Key::Space);
            settle(&mut ctx, &mut surface, &mut dock);
            assert_eq!(dock.tabs[0].selected.as_ref().unwrap().0, hits[1].1);
            assert_eq!(dock.events.len(), 2);
            assert_eq!(
                fs::read(root.join("workspaces/workspace-1.json")).unwrap(),
                saved
            );
        }
    }
}

#[test]
fn clicking_identical_names_opens_the_picked_instance_and_only_an_active_origin_can_submit() {
    use ty_plus_operations::{
        motion::{Snapshot, Source},
        selection::Selection,
    };
    use ty_plus_tiles::{
        library::Parameters,
        reuse::{self, Origin},
        Panel,
    };
    let (_run, root) = workspace();
    let first = add(&root, "Caption", Motion::default(), &[1]);
    let second = add(
        &root,
        "Caption",
        Motion {
            duration: 18,
            ..Motion::default()
        },
        &[1],
    );
    let mut ctx = Context::new(Theme::dark());
    let mut surface = Offscreen::new(240., 650., 2.).unwrap();
    let mut dock = Dock::default();
    dock.open(&root, 1);
    settle(&mut ctx, &mut surface, &mut dock);
    let mut panel = Panel::default();
    panel.set_visible(true);
    let mut writes = Vec::new();
    let snapshot = Snapshot {
        target: Selection::new("test".into(), 5, &[8]).unwrap(),
        fps: 24.,
        duration: 4.,
        layers: vec![Source {
            id: 8,
            index: 0,
            in_point: 1.,
            out_point: 3.,
            opacity: Ok(65.),
        }],
    };
    for (id, detach) in [(first, true), (second, false)] {
        let board = Board::read(&root, 1).unwrap().unwrap();
        let placement = board
            .cells()
            .find(|(key, _)| board.registration(key) == Some(id.as_str()))
            .unwrap()
            .0
            .to_owned();
        let area = dock.rect(&placement);
        click(&mut ctx, &mut surface, &mut dock, area);
        let Some(Intent::Open(Item::Recipe(index))) = dock.events.pop() else {
            panic!("missing operation input")
        };
        let choice = quick::Choice::from_recipe(&dock.recipes[index]).unwrap();
        let Origin::Named(ref recipe) = choice.origin else {
            panic!("expected a named origin")
        };
        assert_eq!(recipe.placement_id(), Some(placement.as_str()));
        assert_eq!(recipe.identity().0, id);
        let Parameters::Fade(fade) = choice.parameters else {
            panic!("expected a fade")
        };
        let request = panel.begin(fade.plan(&snapshot).unwrap()).unwrap();
        if detach {
            let mut live = board;
            live.edit(&root, Change::Detach { id: placement }, || root.is_dir())
                .unwrap();
        }
        let result = reuse::submit(Some(choice.origin), request, |request| {
            request.dispatch(
                |plan| plan.definition.plan(&snapshot).ok(),
                |approved| {
                    let key = &approved.changes.fades[0];
                    writes.push((key.id, key.start, key.end, key.opacity));
                    Ok(())
                },
            )
        });
        if detach {
            assert!(result.is_err());
            assert!(writes.is_empty());
            dock.open(&root, 1);
            settle(&mut ctx, &mut surface, &mut dock);
        } else {
            result.unwrap();
        }
    }
    assert_eq!(writes, [(8, 1., 1.75, 65.)]);
}
