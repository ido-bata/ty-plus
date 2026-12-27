use std::fs;
use ty_plus_delivery::{Store, Target};

#[test]
fn refuse_overlapping_roots_competing_updaters_and_replaced_originals() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("native");
    let original = tmp.path().join("cep");
    let other = tmp.path().join("other");
    for path in [&root, &original, &other] {
        fs::create_dir(path).unwrap();
    }
    let open = |path| Store::open(&root, path, "0.14.0", Target::WindowsX64);
    assert!(open(tmp.path()).is_err());
    assert!(open(&root).is_err());
    let store = open(&original).unwrap();
    assert!(open(&original).is_err());
    assert!(store.current().unwrap().distribution.is_none());
    drop(store);
    assert!(open(&other).is_err());
    let mut store = open(&original).unwrap();
    assert!(store.rollback().is_err());
    drop(store);
    fs::write(root.join("activation.json"), "[]").unwrap();
    assert!(open(&original).is_err());
    assert_eq!(fs::read(root.join("activation.json")).unwrap(), b"[]");
}
