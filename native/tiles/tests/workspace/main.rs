use std::{fs, path::Path};
use ty_plus_tiles::test_copy;

#[test]
fn only_an_explicitly_marked_copy_can_be_used() {
    let scratch = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.tmp/runs/tiles");
    fs::create_dir_all(&scratch).unwrap();
    let run = tempfile::tempdir_in(scratch).unwrap();
    let root = run.path();
    assert!(test_copy(Path::new(".")).is_err());
    assert!(test_copy(root).is_err());
    let marker = root.join(".ty-plus-test-copy");
    fs::write(&marker, b"legacy data").unwrap();
    assert!(test_copy(root).is_err());
    fs::write(marker, b"").unwrap();
    assert_eq!(test_copy(root).unwrap(), root.canonicalize().unwrap());
}
