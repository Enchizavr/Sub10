use crate::clipboard::strip_verbatim_prefix;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "mov", "webm", "avi", "flv", "ts"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipEntry {
    pub path: String,
    pub file_name: String,
    pub folder_name: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

pub fn is_video_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| VIDEO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn collect_videos_in_dir(
    dir: &Path,
    depth: usize,
    seen: &mut HashSet<String>,
    out: &mut Vec<ClipEntry>,
) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if depth > 0 {
                collect_videos_in_dir(&path, depth - 1, seen, out);
            }
            continue;
        }
        if !path.is_file() || !is_video_file(&path) {
            continue;
        }
        let clean = strip_verbatim_prefix(&path);
        let key = clean.to_ascii_lowercase();
        if !seen.insert(key) {
            continue;
        }

        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() < 1024 {
            continue;
        }
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("clip")
            .to_string();
        let folder_name = path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("Videos")
            .to_string();

        out.push(ClipEntry {
            path: clean,
            file_name,
            folder_name,
            size_bytes: meta.len(),
            modified_ms,
        });
    }
}

pub fn scan_clips(watch_dirs: &[String], limit: usize) -> Vec<ClipEntry> {
    let mut seen = HashSet::new();
    let mut clips = Vec::new();

    for dir_str in watch_dirs {
        let dir = PathBuf::from(dir_str);
        if dir.exists() && dir.is_dir() {
            // Depth 1 inside watched dir covers ShadowPlay game subfolders like Videos\NVIDIA\Valorant\*.mp4
            collect_videos_in_dir(&dir, 1, &mut seen, &mut clips);
        }
    }

    clips.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    clips.truncate(limit);
    clips
}

pub struct ClipWatcher {
    watcher: Mutex<Option<RecommendedWatcher>>,
    stop_flag: Mutex<Option<Arc<AtomicBool>>>,
}

impl ClipWatcher {
    pub fn new() -> Self {
        Self {
            watcher: Mutex::new(None),
            stop_flag: Mutex::new(None),
        }
    }

    pub fn update_watch_dirs(&self, app: AppHandle, dirs: &[String]) {
        let stop = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = self.stop_flag.lock() {
            if let Some(prev) = guard.take() {
                prev.store(true, Ordering::Relaxed);
            }
            *guard = Some(Arc::clone(&stop));
        }

        let pending_emit: Arc<Mutex<Option<(std::time::Instant, Option<String>)>>> =
            Arc::new(Mutex::new(None));
        let pending_worker = Arc::clone(&pending_emit);
        let app_for_thread = app.clone();
        let stop_worker = Arc::clone(&stop);

        // Debounce thread: waits 1.5s after last filesystem event before notifying UI
        std::thread::spawn(move || {
            loop {
                if stop_worker.load(Ordering::Relaxed) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(400));
                if stop_worker.load(Ordering::Relaxed) {
                    break;
                }
                let trigger = {
                    let mut guard = match pending_worker.lock() {
                        Ok(g) => g,
                        Err(_) => break,
                    };
                    if let Some((last_time, latest_path)) = guard.as_ref() {
                        if last_time.elapsed() >= Duration::from_millis(1500) {
                            let res = latest_path.clone();
                            *guard = None;
                            Some(res)
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                };

                if let Some(maybe_new_path) = trigger {
                    let _ = app_for_thread.emit("clips-updated", ());
                    if let Some(new_path) = maybe_new_path {
                        let _ = app_for_thread.emit("new-clip-detected", new_path);
                    }
                }
            }
        });

        let pending_cb = Arc::clone(&pending_emit);
        let watcher_res = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
            if let Ok(ev) = res {
                let is_relevant = matches!(
                    ev.kind,
                    EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)
                );
                if !is_relevant {
                    return;
                }
                let video_path = ev
                    .paths
                    .iter()
                    .find(|p| is_video_file(p))
                    .map(|p| strip_verbatim_prefix(p));

                if video_path.is_some() || matches!(ev.kind, EventKind::Remove(_)) {
                    if let Ok(mut guard) = pending_cb.lock() {
                        let existing_path = guard.as_ref().and_then(|(_, p)| p.clone());
                        *guard = Some((
                            std::time::Instant::now(),
                            video_path.or(existing_path),
                        ));
                    }
                }
            }
        });

        if let Ok(mut w) = watcher_res {
            for dir_str in dirs {
                let p = Path::new(dir_str);
                if p.exists() && p.is_dir() {
                    let _ = w.watch(p, RecursiveMode::Recursive);
                }
            }
            if let Ok(mut guard) = self.watcher.lock() {
                *guard = Some(w);
            }
        }
    }
}
