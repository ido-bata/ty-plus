//! The verifier takes its certificate pin from the installed product, never the download.
use crate::{invalid, Target};
use std::{fs, io, path::Path, process::Command};

fn notarized(strict: bool, accepted: bool, assessment: &str, details: &str) -> io::Result<()> {
    if !strict {
        return Err(invalid("code signature"));
    }
    if !accepted
        || !assessment
            .lines()
            .any(|line| line == "source=Notarized Developer ID")
    {
        return Err(invalid("notarized Developer ID"));
    }
    if !details
        .lines()
        .any(|line| line.starts_with("Authority=Developer ID Application:"))
    {
        return Err(invalid("Developer ID Application"));
    }
    Ok(())
}

fn mac(path: &Path, scratch: &Path) -> io::Result<String> {
    let strict = Command::new("/usr/bin/codesign")
        .args(["--verify", "--strict", "--all-architectures"])
        .arg("-R=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists")
        .arg(path)
        .output()?;
    let assessment = Command::new("/usr/sbin/spctl")
        .args(["--assess", "--type", "execute", "--verbose=4"])
        .arg(path)
        .output()?;
    let certs = tempfile::tempdir_in(scratch)?;
    let details = Command::new("/usr/bin/codesign")
        .args(["--display", "--verbose=4", "--extract-certificates"])
        .current_dir(certs.path())
        .arg(path)
        .output()?;
    notarized(
        strict.status.success() && details.status.success(),
        assessment.status.success(),
        &String::from_utf8_lossy(&assessment.stderr),
        &String::from_utf8_lossy(&details.stderr),
    )?;
    Ok(crate::digest(&fs::read(certs.path().join("codesign0"))?))
}

fn windows(path: &Path) -> io::Result<String> {
    // The file path is a literal parameter. No release text is interpolated into code.
    let script = r#"
        $ErrorActionPreference = 'Stop'
        $sig = Get-AuthenticodeSignature -LiteralPath $env:TY_PLUS_SIGNED_FILE
        if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode') { exit 1 }
        $hash = [System.Security.Cryptography.SHA256]::Create()
        [BitConverter]::ToString($hash.ComputeHash($sig.SignerCertificate.RawData)).Replace('-', '')
    "#;
    let root = std::env::var_os("SystemRoot").ok_or_else(|| invalid("Windows directory"))?;
    let status =
        Command::new(Path::new(&root).join("System32/WindowsPowerShell/v1.0/powershell.exe"))
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .env("TY_PLUS_SIGNED_FILE", path)
            .output()?;
    if !status.status.success() {
        return Err(invalid("Authenticode"));
    }
    Ok(String::from_utf8_lossy(&status.stdout)
        .trim()
        .to_ascii_lowercase())
}

pub fn verify(target: Target, path: &Path, scratch: &Path) -> io::Result<String> {
    match target {
        Target::MacArm64 | Target::MacX64 if cfg!(target_os = "macos") => mac(path, scratch),
        Target::WindowsX64 if cfg!(target_os = "windows") => windows(path),
        _ => Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Missing OS verifier",
        )),
    }
}

#[test]
fn reject_ad_hoc_unsigned_unnotarized_and_failed_tools() {
    let source = "source=Notarized Developer ID";
    let developer = "Authority=Developer ID Application: Fixture";
    assert!(notarized(true, true, source, developer).is_ok());
    assert!(notarized(false, true, source, developer).is_err());
    assert!(notarized(true, false, source, developer).is_err());
    assert!(notarized(true, true, "source=Developer ID", developer).is_err());
    assert!(notarized(true, true, source, "Signature=adhoc").is_err());
}
