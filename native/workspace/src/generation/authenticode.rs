//! Extract the SHA-256 of a Windows Authenticode signer after OS validation.
use crate::files::{invalid, metadata};
use std::{
    io,
    os::windows::process::CommandExt,
    path::Path,
    process::{Command, Stdio},
};

pub fn signer(file: &Path) -> io::Result<String> {
    if !file.is_absolute() || !metadata(file)?.is_file() {
        return Err(invalid("signed image"));
    }
    let system = std::env::var_os("SystemRoot").ok_or_else(|| invalid("Windows directory"))?;
    let script = r#"
        $ErrorActionPreference = 'Stop'
        $sig = Get-AuthenticodeSignature -LiteralPath $env:TY_PLUS_SIGNED_FILE
        if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode') { exit 1 }
        $hash = [System.Security.Cryptography.SHA256]::Create()
        [BitConverter]::ToString($hash.ComputeHash($sig.SignerCertificate.RawData)).Replace('-', '')
    "#;
    let exe = Path::new(&system).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    if !exe.is_absolute() {
        return Err(invalid("Windows directory"));
    }
    let status = Command::new(exe)
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("TY_PLUS_SIGNED_FILE", file)
        .stdin(Stdio::null())
        .creation_flags(0x0800_0000)
        .output()?;
    let hash = String::from_utf8_lossy(&status.stdout)
        .trim()
        .to_ascii_lowercase();
    if !status.status.success() || hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(invalid("Authenticode"));
    }
    Ok(hash)
}
