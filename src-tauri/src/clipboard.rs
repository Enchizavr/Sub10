use std::path::Path;

/// Strips the Windows verbatim `\\?\` prefix produced by `std::fs::canonicalize`
/// because Explorer, Discord `CF_HDROP`, and some tools reject `\\?\C:\...` paths.
pub fn strip_verbatim_prefix(path: &Path) -> String {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{stripped}")
    } else if let Some(stripped) = s.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        s.to_string()
    }
}

#[cfg(windows)]
pub fn copy_file_to_clipboard(path: &Path) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::mem::size_of;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::copy_nonoverlapping;
    use std::thread;
    use std::time::Duration;
    use windows_sys::Win32::Foundation::{GlobalFree, POINT};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT,
    };
    use windows_sys::Win32::UI::Shell::DROPFILES;

    const CF_HDROP: u32 = 15;

    if !path.exists() {
        return Err(format!("Cannot copy non-existent file: {}", path.display()));
    }

    let abs = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let clean_str = strip_verbatim_prefix(&abs);

    // UTF-16LE path + single null terminator + final list null terminator (double null)
    let mut wide: Vec<u16> = OsStr::new(&clean_str).encode_wide().collect();
    wide.push(0);
    wide.push(0);

    let header_size = size_of::<DROPFILES>();
    let total_size = header_size + wide.len() * size_of::<u16>();

    unsafe {
        let hmem = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_size);
        if hmem.is_null() {
            return Err("GlobalAlloc failed while preparing clipboard payload".to_string());
        }

        let ptr = GlobalLock(hmem) as *mut u8;
        if ptr.is_null() {
            GlobalFree(hmem);
            return Err("GlobalLock failed while preparing clipboard payload".to_string());
        }

        let drop_files = DROPFILES {
            pFiles: header_size as u32,
            pt: POINT { x: 0, y: 0 },
            fNC: 0,
            fWide: 1,
        };
        copy_nonoverlapping(
            &drop_files as *const DROPFILES as *const u8,
            ptr,
            header_size,
        );
        copy_nonoverlapping(
            wide.as_ptr() as *const u8,
            ptr.add(header_size),
            wide.len() * size_of::<u16>(),
        );
        GlobalUnlock(hmem);

        let mut opened = false;
        for _ in 0..5 {
            if OpenClipboard(std::ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }

        if !opened {
            GlobalFree(hmem);
            return Err("Failed to open Windows clipboard (in use by another app)".to_string());
        }

        if EmptyClipboard() == 0 {
            CloseClipboard();
            GlobalFree(hmem);
            return Err("EmptyClipboard failed".to_string());
        }

        let res = SetClipboardData(CF_HDROP, hmem);
        CloseClipboard();

        if res.is_null() {
            GlobalFree(hmem);
            return Err("SetClipboardData(CF_HDROP) failed".to_string());
        }
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn copy_file_to_clipboard(_path: &Path) -> Result<(), String> {
    Err("File clipboard CF_HDROP is only implemented on Windows".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_strip_verbatim_prefix() {
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\C:\Users\gamer\clip.mp4")),
            r"C:\Users\gamer\clip.mp4"
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\UNC\server\share\clip.mp4")),
            r"\\server\share\clip.mp4"
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"C:\Sub10\clip.mp4")),
            r"C:\Sub10\clip.mp4"
        );
    }

    #[cfg(windows)]
    #[test]
    fn test_clipboard_hdrop_roundtrip() {
        use std::ffi::OsString;
        use std::os::windows::ffi::OsStringExt;
        use windows_sys::Win32::System::DataExchange::{
            CloseClipboard, GetClipboardData, OpenClipboard,
        };
        use windows_sys::Win32::UI::Shell::{DragQueryFileW, HDROP};

        let temp_file = std::env::temp_dir().join(format!(
            "sub10_clip_test_{}.mp4",
            uuid::Uuid::new_v4()
        ));
        std::fs::write(&temp_file, b"test").expect("write temp file");

        copy_file_to_clipboard(&temp_file).expect("copy_file_to_clipboard");

        let expected = strip_verbatim_prefix(
            &std::fs::canonicalize(&temp_file).unwrap_or_else(|_| temp_file.clone()),
        );

        unsafe {
            assert_ne!(OpenClipboard(std::ptr::null_mut()), 0, "OpenClipboard");
            let handle = GetClipboardData(15);
            assert!(!handle.is_null(), "GetClipboardData(CF_HDROP) non-null");
            let hdrop = handle as HDROP;
            let count = DragQueryFileW(hdrop, u32::MAX, std::ptr::null_mut(), 0);
            assert_eq!(count, 1);

            let len = DragQueryFileW(hdrop, 0, std::ptr::null_mut(), 0);
            let mut buf = vec![0u16; (len + 1) as usize];
            DragQueryFileW(hdrop, 0, buf.as_mut_ptr(), buf.len() as u32);
            CloseClipboard();

            let actual = OsString::from_wide(&buf[..len as usize])
                .to_string_lossy()
                .to_string();
            assert_eq!(actual, expected);
        }

        let _ = std::fs::remove_file(&temp_file);
    }
}
