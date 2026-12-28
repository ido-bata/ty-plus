use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

// Keep tooling outside the source tree when dependencies have not been installed.
fn prepare_bridge(out: &Path) -> std::io::Result<()> {
    fs::create_dir_all(out.join("scripts"))?;
    for file in ["aepic.toml", "package.json", "bun.lock", "tsconfig.json"] {
        fs::copy(file, out.join(file))?;
    }
    for entry in fs::read_dir("scripts")? {
        let entry = entry?;
        fs::copy(entry.path(), out.join("scripts").join(entry.file_name()))?;
    }
    let result = Command::new("bun")
        .args([
            "install",
            "--frozen-lockfile",
            "--offline",
            "--ignore-scripts",
        ])
        .current_dir(out)
        .status()?;
    assert!(
        result.success(),
        "Run bun install --frozen-lockfile in native/panel first"
    );
    Ok(())
}

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }
    let root = Path::new(".");
    let scratch = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo output")).join("bridge");
    let project = if root.join("node_modules/.bin/tsc").is_file() {
        root
    } else {
        if scratch.exists() {
            fs::remove_dir_all(&scratch).expect("Clear previous bridge inputs");
        }
        prepare_bridge(&scratch).expect("Prepare aepic script tools");
        scratch.as_path()
    };
    // A new checkout may share a Cargo cache but lack its generated sources.
    for input in [
        "bun.lock",
        "package.json",
        "tsconfig.json",
        "aepic.toml",
        "scripts",
        "src/generated/config.rs",
        "src/generated/scripts.rs",
        "src/generated/scripts.bundle.js",
        "src/generated/fingerprint.txt",
    ] {
        println!("cargo:rerun-if-changed={input}");
    }
    for directive in aepic_build::plugin::emit(project).expect("Generate aepic bridge") {
        println!("{directive}");
    }
    if project != root {
        let gen = Path::new("src/generated");
        fs::create_dir_all(gen).expect("Create generated directory");
        for file in [
            "config.rs",
            "scripts.rs",
            "scripts.bundle.js",
            "fingerprint.txt",
        ] {
            fs::copy(project.join(gen).join(file), gen.join(file)).expect("Publish bridge");
        }
    }
}
