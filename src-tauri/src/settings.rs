use crate::clipboard::strip_verbatim_prefix;
use crate::ffmpeg::apply_no_window;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub watch_dirs: Vec<String>,
    pub export_dir: String,
    pub default_preset: String,
    pub auto_copy_clipboard: bool,
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub start_with_windows: bool,
    pub preferred_encoder: String,
    pub global_hotkey: String,
}

pub fn app_data_dir() -> PathBuf {
    if let Some(base) = directories::BaseDirs::new() {
        let dir = base.data_local_dir().join("Sub10");
        let _ = fs::create_dir_all(&dir);
        return dir;
    }
    let fallback = std::env::temp_dir().join("Sub10Data");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

pub fn temp_cache_dir() -> PathBuf {
    let dir = std::env::temp_dir().join("Sub10");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_watch_dirs() -> Vec<String> {
    let mut dirs = Vec::new();
    if let Some(user_dirs) = directories::UserDirs::new() {
        if let Some(video_dir) = user_dirs.video_dir() {
            let candidates = [
                video_dir.to_path_buf(),
                video_dir.join("Captures"),
                video_dir.join("NVIDIA"),
                video_dir.join("Radeon ReLive"),
                video_dir.join("OBS"),
                video_dir.join("Steam"),
                video_dir.join("Medal"),
            ];
            for path in candidates {
                if path.exists() && path.is_dir() {
                    if let Some(s) = path.to_str() {
                        if !dirs.iter().any(|d: &String| d.eq_ignore_ascii_case(s)) {
                            dirs.push(s.to_string());
                        }
                    }
                }
            }
        }
    }
    dirs
}

impl Default for AppSettings {
    fn default() -> Self {
        let export_dir = app_data_dir().join("exports");
        let _ = fs::create_dir_all(&export_dir);
        Self {
            watch_dirs: default_watch_dirs(),
            export_dir: export_dir.to_string_lossy().to_string(),
            default_preset: "discord_10mb".to_string(),
            auto_copy_clipboard: true,
            minimize_to_tray: true,
            start_with_windows: false,
            preferred_encoder: "auto".to_string(),
            global_hotkey: "Ctrl+Shift+S".to_string(),
        }
    }
}

pub fn settings_file_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

pub fn load_settings() -> AppSettings {
    let path = settings_file_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&raw) {
            if parsed.export_dir.trim().is_empty() {
                parsed.export_dir = AppSettings::default().export_dir;
            }
            let _ = fs::create_dir_all(&parsed.export_dir);
            return parsed;
        }
    }
    let defaults = AppSettings::default();
    let _ = save_settings_to_disk(&defaults);
    defaults
}

pub fn save_settings_to_disk(settings: &AppSettings) -> Result<(), String> {
    let path = settings_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create settings dir: {e}"))?;
    }
    if !settings.export_dir.trim().is_empty() {
        let _ = fs::create_dir_all(Path::new(&settings.export_dir));
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("Failed to write settings: {e}"))
}

#[cfg(windows)]
pub fn apply_windows_autostart(enabled: bool) -> Result<(), String> {
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let mut cmd = Command::new("reg.exe");
    apply_no_window(&mut cmd);

    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed to resolve executable path: {e}"))?;
        let exe_clean = strip_verbatim_prefix(&exe);
        let value = format!("\"{exe_clean}\" --minimized");
        let out = cmd
            .args(["add", RUN_KEY, "/v", "Sub10", "/t", "REG_SZ", "/d", &value, "/f"])
            .output()
            .map_err(|e| format!("Failed to invoke reg.exe: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!("Failed to enable Windows startup: {}", err.trim()));
        }
    } else {
        let out = cmd
            .args(["delete", RUN_KEY, "/v", "Sub10", "/f"])
            .output()
            .map_err(|e| format!("Failed to invoke reg.exe: {e}"))?;
        // reg delete returns 1 if the key did not exist, which is fine
        let _ = out;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_windows_autostart(_enabled: bool) -> Result<(), String> {
    Ok(())
}
