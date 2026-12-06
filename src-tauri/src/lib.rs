mod clipboard;
mod encoder;
mod ffmpeg;
mod media_server;
mod settings;
mod watcher;

use clipboard::{copy_file_to_clipboard, strip_verbatim_prefix};
use encoder::{
    calculate_encode_plan, detect_encoders, encode_clip, AspectMode, EncodePlan, EncodePreset,
    EncodeRequest, EncodeResult, EncoderKind,
};
use ffmpeg::{
    download_ffmpeg, find_ffmpeg, generate_thumbnails, prepare_preview, probe_clip, ClipMetadata,
    FfmpegPaths,
};
use media_server::MediaServer;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use settings::{load_settings, save_settings_to_disk, AppSettings};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tokio::sync::Mutex as TokioMutex;
use watcher::{scan_clips, ClipEntry, ClipWatcher};

pub struct AppState {
    pub settings: TokioMutex<AppSettings>,
    pub ffmpeg: TokioMutex<Option<FfmpegPaths>>,
    pub encoders: TokioMutex<Vec<EncoderKind>>,
    pub media_server: MediaServer,
    pub watcher: ClipWatcher,
    pub encode_cancel: TokioMutex<Option<Arc<AtomicBool>>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStatus {
    pub ffmpeg_ready: bool,
    pub ffmpeg_path: Option<String>,
    pub detected_encoders: Vec<EncoderKind>,
    pub active_encoder: EncoderKind,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedClip {
    pub metadata: ClipMetadata,
    pub preview_url: String,
    pub is_proxy: bool,
}

async fn build_system_status(state: &AppState) -> SystemStatus {
    let settings = state.settings.lock().await.clone();
    let ffmpeg = state.ffmpeg.lock().await.clone();
    let encoders = state.encoders.lock().await.clone();
    let active_encoder = EncoderKind::from_preference(&settings.preferred_encoder, &encoders);

    SystemStatus {
        ffmpeg_ready: ffmpeg.is_some(),
        ffmpeg_path: ffmpeg.map(|p| strip_verbatim_prefix(&p.ffmpeg)),
        detected_encoders: encoders,
        active_encoder,
        settings,
    }
}

#[tauri::command]
async fn get_system_status(state: State<'_, AppState>) -> Result<SystemStatus, String> {
    Ok(build_system_status(&state).await)
}

#[tauri::command]
async fn install_ffmpeg(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SystemStatus, String> {
    let paths = download_ffmpeg(app).await?;
    let paths_clone = paths.clone();
    let detected = tokio::task::spawn_blocking(move || detect_encoders(&paths_clone))
        .await
        .map_err(|e| format!("Encoder detection join error: {e}"))?;

    *state.ffmpeg.lock().await = Some(paths);
    *state.encoders.lock().await = detected;

    Ok(build_system_status(&state).await)
}

#[tauri::command]
async fn list_clips(state: State<'_, AppState>) -> Result<Vec<ClipEntry>, String> {
    let watch_dirs = state.settings.lock().await.watch_dirs.clone();
    let clips = tokio::task::spawn_blocking(move || scan_clips(&watch_dirs, 60))
        .await
        .map_err(|e| format!("Scan clips error: {e}"))?;
    Ok(clips)
}

#[tauri::command]
async fn load_clip(state: State<'_, AppState>, path: String) -> Result<LoadedClip, String> {
    let ff = state
        .ffmpeg
        .lock()
        .await
        .clone()
        .ok_or_else(|| "FFmpeg is not installed yet".to_string())?;

    let path_buf = PathBuf::from(&path);
    if !path_buf.exists() {
        return Err(format!("Clip file does not exist: {path}"));
    }

    let ff_probe = ff.clone();
    let p_probe = path_buf.clone();
    let metadata = tokio::task::spawn_blocking(move || probe_clip(&ff_probe, &p_probe))
        .await
        .map_err(|e| format!("Probe join error: {e}"))??;

    let meta_clone = metadata.clone();
    let ff_prev = ff.clone();
    let p_prev = path_buf.clone();
    let force_proxy = metadata.needs_proxy;
    let playable_path =
        tokio::task::spawn_blocking(move || prepare_preview(&ff_prev, &p_prev, &meta_clone, force_proxy))
            .await
            .map_err(|e| format!("Preview join error: {e}"))??;

    let preview_url = state.media_server.register_file(playable_path).await;

    Ok(LoadedClip {
        metadata,
        preview_url,
        is_proxy: force_proxy,
    })
}

#[tauri::command]
async fn prepare_proxy_preview(
    state: State<'_, AppState>,
    path: String,
) -> Result<String, String> {
    let ff = state
        .ffmpeg
        .lock()
        .await
        .clone()
        .ok_or_else(|| "FFmpeg is not installed yet".to_string())?;

    let path_buf = PathBuf::from(&path);
    let ff_probe = ff.clone();
    let p_probe = path_buf.clone();
    let metadata = tokio::task::spawn_blocking(move || probe_clip(&ff_probe, &p_probe))
        .await
        .map_err(|e| format!("Probe join error: {e}"))??;

    let proxy_path =
        tokio::task::spawn_blocking(move || prepare_preview(&ff, &path_buf, &metadata, true))
            .await
            .map_err(|e| format!("Proxy join error: {e}"))??;

    Ok(state.media_server.register_file(proxy_path).await)
}

#[tauri::command]
async fn get_clip_thumbnails(
    state: State<'_, AppState>,
    path: String,
    duration_secs: f64,
    count: Option<usize>,
) -> Result<Vec<String>, String> {
    let ff = state
        .ffmpeg
        .lock()
        .await
        .clone()
        .ok_or_else(|| "FFmpeg is not installed".to_string())?;

    let count = count.unwrap_or(10);
    let p = PathBuf::from(path);
    let thumb_paths =
        tokio::task::spawn_blocking(move || generate_thumbnails(&ff, &p, duration_secs, count))
            .await
            .map_err(|e| format!("Thumbnails join error: {e}"))??;

    let mut urls = Vec::with_capacity(thumb_paths.len());
    for tp in thumb_paths {
        urls.push(state.media_server.register_file(tp).await);
    }
    Ok(urls)
}

#[tauri::command]
fn preview_encode_plan(
    duration_secs: f64,
    width: u32,
    height: u32,
    fps: f64,
    preset: EncodePreset,
    aspect: AspectMode,
    has_audio: bool,
    custom_target_mb: Option<f64>,
) -> EncodePlan {
    calculate_encode_plan(
        duration_secs,
        width,
        height,
        fps,
        preset,
        aspect,
        has_audio,
        custom_target_mb,
    )
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub notes: String,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseResponse {
    tag_name: String,
    html_url: String,
    body: Option<String>,
}

fn parse_semver_triplet(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches('v').split('-').next()?;
    let mut parts = cleaned.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn semver_is_newer(current: &str, latest: &str) -> bool {
    match (parse_semver_triplet(current), parse_semver_triplet(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

#[tauri::command]
async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .user_agent(format!("Sub10/{current}"))
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let resp = client
        .get("https://api.github.com/repos/Enchizavr/Sub10/releases/latest")
        .send()
        .await
        .map_err(|e| format!("Failed to reach GitHub: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub returned HTTP {}", resp.status()));
    }

    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read GitHub response: {e}"))?;
    let parsed: GithubReleaseResponse =
        serde_json::from_str(&text).map_err(|e| format!("Invalid GitHub JSON: {e}"))?;

    let latest_clean = parsed.tag_name.trim_start_matches('v').to_string();
    let has_update = semver_is_newer(&current, &latest_clean);

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: latest_clean,
        has_update,
        release_url: parsed.html_url,
        notes: parsed.body.unwrap_or_default(),
    })
}

#[tauri::command]
async fn start_encode(
    app: AppHandle,
    state: State<'_, AppState>,
    request: EncodeRequest,
) -> Result<EncodeResult, String> {
    let ff = state
        .ffmpeg
        .lock()
        .await
        .clone()
        .ok_or_else(|| "FFmpeg is not installed".to_string())?;

    let settings = state.settings.lock().await.clone();
    let encoders = state.encoders.lock().await.clone();
    let encoder = EncoderKind::from_preference(&settings.preferred_encoder, &encoders);

    let ff_probe = ff.clone();
    let src_path = PathBuf::from(&request.source_path);
    let metadata = tokio::task::spawn_blocking(move || probe_clip(&ff_probe, &src_path))
        .await
        .map_err(|e| format!("Probe join error: {e}"))??;

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state.encode_cancel.lock().await;
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::Relaxed);
        }
        *guard = Some(Arc::clone(&cancel_flag));
    }

    let export_dir = PathBuf::from(&settings.export_dir);
    let res = encode_clip(
        Some(&app),
        &ff,
        &metadata,
        &request,
        &export_dir,
        encoder,
        cancel_flag,
    )
    .await;

    *state.encode_cancel.lock().await = None;
    res
}

#[tauri::command]
async fn cancel_encode(state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.encode_cancel.lock().await;
    if let Some(flag) = guard.as_ref() {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
fn copy_to_clipboard(path: String) -> Result<(), String> {
    copy_file_to_clipboard(Path::new(&path))
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("File no longer exists".to_string());
    }
    let clean = strip_verbatim_prefix(p);
    #[cfg(windows)]
    {
        Command::new("explorer")
            .arg(format!("/select,{clean}"))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        let _ = clean;
    }
    Ok(())
}

#[tauri::command]
fn trash_file(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("File does not exist".to_string());
    }
    trash::delete(p).map_err(|e| format!("Failed to move file to Recycle Bin: {e}"))
}

#[tauri::command]
async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    new_settings: AppSettings,
) -> Result<SystemStatus, String> {
    save_settings_to_disk(&new_settings)?;
    state.watcher.update_watch_dirs(app.clone(), &new_settings.watch_dirs);

    let prev_hotkey = state.settings.lock().await.global_hotkey.clone();
    if prev_hotkey != new_settings.global_hotkey {
        let _ = app.global_shortcut().unregister_all();
        if !new_settings.global_hotkey.trim().is_empty() {
            let _ = register_global_shortcut(&app, &new_settings.global_hotkey);
        }
    }

    *state.settings.lock().await = new_settings;
    Ok(build_system_status(&state).await)
}

fn bring_window_to_front(app: &AppHandle, emit_latest: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
    if emit_latest {
        let _ = app.emit("focus-latest-clip", ());
    }
}

fn register_global_shortcut(app: &AppHandle, shortcut_str: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(shortcut_str, |app_handle, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                bring_window_to_front(app_handle, true);
            }
        })
        .map_err(|e| format!("Failed to register global shortcut '{shortcut_str}': {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let media_server = tauri::async_runtime::block_on(MediaServer::start()).expect("media server");

    let initial_settings = load_settings();
    let ffmpeg_paths = find_ffmpeg();
    let detected_encoders = match &ffmpeg_paths {
        Some(paths) => detect_encoders(paths),
        None => vec![EncoderKind::Cpu],
    };

    let app_state = AppState {
        settings: TokioMutex::new(initial_settings.clone()),
        ffmpeg: TokioMutex::new(ffmpeg_paths),
        encoders: TokioMutex::new(detected_encoders),
        media_server,
        watcher: ClipWatcher::new(),
        encode_cancel: TokioMutex::new(None),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(app_state)
        .setup(move |app| {
            let handle = app.handle().clone();

            // Start folder watcher
            let state = handle.state::<AppState>();
            state
                .watcher
                .update_watch_dirs(handle.clone(), &initial_settings.watch_dirs);

            // Register global shortcut
            if !initial_settings.global_hotkey.trim().is_empty() {
                let _ = register_global_shortcut(&handle, &initial_settings.global_hotkey);
            }

            // Build system tray
            let open_item = MenuItem::with_id(&handle, "open", "Open Sub10", true, None::<&str>)?;
            let latest_item =
                MenuItem::with_id(&handle, "latest", "Trim Latest Clip", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(&handle, "quit", "Quit Sub10", true, None::<&str>)?;
            let menu = Menu::with_items(&handle, &[&open_item, &latest_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Sub10 — Instant Clip Trimmer")
                .show_menu_on_left_click(false)
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "open" => bring_window_to_front(app_handle, false),
                    "latest" => bring_window_to_front(app_handle, true),
                    "quit" => app_handle.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        bring_window_to_front(tray.app_handle(), false);
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app_handle = window.app_handle();
                let minimize = {
                    let state = app_handle.state::<AppState>();
                    state
                        .settings
                        .try_lock()
                        .map(|s| s.minimize_to_tray)
                        .unwrap_or(true)
                };
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_system_status,
            install_ffmpeg,
            list_clips,
            load_clip,
            prepare_proxy_preview,
            get_clip_thumbnails,
            preview_encode_plan,
            start_encode,
            cancel_encode,
            copy_to_clipboard,
            reveal_in_explorer,
            trash_file,
            save_settings,
            check_for_updates,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sub10");
}

#[cfg(test)]
mod tests {
    use super::semver_is_newer;

    #[test]
    fn test_semver_is_newer() {
        assert!(semver_is_newer("0.1.0", "0.2.0"));
        assert!(semver_is_newer("0.2.0", "v0.2.1"));
        assert!(semver_is_newer("0.2.0", "1.0.0"));
        assert!(!semver_is_newer("0.2.0", "0.2.0"));
        assert!(!semver_is_newer("0.2.0", "v0.1.9"));
    }
}
