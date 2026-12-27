use std::{env, fs, path::PathBuf};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows")
        || env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc")
    {
        return;
    }
    // Link only into the executable, before signing and digest calculation.
    let file = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("ty-plus.res");
    fs::write(&file, include_bytes!("ty-plus.res")).expect("write icon resource");
    println!("cargo:rustc-link-arg-bins={}", file.display());
}
