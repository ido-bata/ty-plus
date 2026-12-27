//! Check both the outer architecture table and the image types inside it.
use crate::Target;

fn bytes<const N: usize>(data: &[u8], offset: usize) -> Option<[u8; N]> {
    data.get(offset..)?.get(..N)?.try_into().ok()
}

fn pe(data: &[u8], plugin: bool) -> Option<()> {
    let offset = u32::from_le_bytes(bytes(data, 60)?) as usize;
    let header = data.get(offset..)?;
    let flags = u16::from_le_bytes(bytes(header, 22)?);
    let optional = u16::from_le_bytes(bytes(header, 20)?) as usize;
    (data.starts_with(b"MZ")
        && offset >= 64
        && header.starts_with(b"PE\0\0\x64\x86")
        && optional >= 112
        && header.len() >= 24 + optional
        && u16::from_le_bytes(bytes(header, 24)?) == 0x20b
        && flags & 2 != 0
        && (flags & 0x2000 != 0) == plugin)
        .then_some(())
}

fn universal(data: &[u8], plugin: bool) -> Option<()> {
    const ARM64: u32 = 0x0100000c;
    const X64: u32 = 0x01000007;
    if !data.starts_with(b"\xca\xfe\xba\xbe\0\0\0\x02") {
        return None;
    }
    let mut arm = false;
    let mut intel = false;
    let mut first = None;
    for entry in [8, 28] {
        let cpu = u32::from_be_bytes(bytes(data, entry)?);
        let start = u32::from_be_bytes(bytes(data, entry + 8)?) as usize;
        let size = u32::from_be_bytes(bytes(data, entry + 12)?) as usize;
        let end = start.checked_add(size)?;
        let image = data.get(start..end)?;
        if start < 48
            || size < 32
            || first.is_some_and(|(a, b)| a < end && start < b)
            || !image.starts_with(b"\xcf\xfa\xed\xfe")
            || u32::from_le_bytes(bytes(image, 4)?) != cpu
            || u32::from_le_bytes(bytes(image, 12)?) != if plugin { 8 } else { 2 }
        {
            return None;
        }
        first = Some((start, end));
        arm |= cpu == ARM64;
        intel |= cpu == X64;
    }
    (arm && intel).then_some(())
}

pub fn compatible(data: &[u8], target: Target, plugin: bool) -> bool {
    match target {
        Target::MacArm64 | Target::MacX64 => universal(data, plugin).is_some(),
        Target::WindowsX64 => pe(data, plugin).is_some(),
    }
}
