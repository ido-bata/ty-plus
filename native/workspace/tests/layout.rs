use serde_json::json;
use ty_plus_workspace::layout::{Layout, Rect};

#[test]
fn reject_overlaps_and_invalid_sizes_without_writing() {
    let original = json!({"gridCells":[
        {"id":"a","x":0,"y":0,"width":1,"height":1},
        {"id":"b","x":1,"y":0,"width":1,"height":1}
    ]});
    let mut panel = Layout::load(original.clone()).unwrap();
    for width in [0, 2, u32::MAX] {
        let rect = Rect {
            x: 0,
            y: 0,
            width,
            height: 1,
        };
        assert!(!panel
            .place("a", rect, |_| panic!("invalid edit persisted"))
            .unwrap());
    }
    assert!(!panel.undo(|_| panic!("unexpected history")).unwrap());
    assert_eq!(panel.document(), &original);
}
