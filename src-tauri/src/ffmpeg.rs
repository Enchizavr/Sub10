use crate::clipboard::strip_verbatim_prefix;
use crate::settings::{app_data_dir, temp_cache_dir};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct FfmpegPaths {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrackInfo {
    pub stream_index: usize,
    pub audio_index: usize,
    pub codec: String,
    pub channels: u32,
    pub title: Option<String>,
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipMetadata {
    pub path: String,
    pub file_name: String,
    pub duration_secs: f64,
    pub size_bytes: u64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub video_codec: String,
    pub container: String,
    pub audio_tracks: Vec<AudioTrackInfo>,
    pub needs_remux: bool,
    pub needs_proxy: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgressPayload {
    percent: u32,
    downloaded_mb: f64,
    total_mb: f64,
    status: String,
}

pub fn apply_no_window(cmd: &mut Command) {
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(windows)]
pub fn apply_no_window_tokio(cmd: &mut tokio::process::Command) {
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
pub fn apply_no_window_tokio(_cmd: &mut tokio::process::Command) {}

fn has_both(dir: &Path) -> Option<FfmpegPaths> {
    let exe_name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    let probe_name = if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" };
    let ffmpeg = dir.join(exe_name);
    let ffprobe = dir.join(probe_name);
    if ffmpeg.is_file() && ffprobe.is_file() {
        Some(FfmpegPaths { ffmpeg, ffprobe })
    } else {
        None
    }
}

pub fn find_ffmpeg() -> Option<FfmpegPaths> {
    // 1. %LOCALAPPDATA%\Sub10\bin\
    let local_bin = app_data_dir().join("bin");
    if let Some(p) = has_both(&local_bin) {
        return Some(p);
    }

    // 2. Next to current executable
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            if let Some(p) = has_both(parent) {
                return Some(p);
            }
            if let Some(p) = has_both(&parent.join("bin")) {
                return Some(p);
            }
        }
    }

    // 3. PATH
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if let Some(p) = has_both(&dir) {
                return Some(p);
            }
        }
    }

    // 4. Windows WinGet Links & Packages directories
    #[cfg(windows)]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let links = PathBuf::from(&local_app_data)
            .join("Microsoft")
            .join("WinGet")
            .join("Links");
        if let Some(p) = has_both(&links) {
            return Some(p);
        }

        let pkgs = PathBuf::from(&local_app_data)
            .join("Microsoft")
            .join("WinGet")
            .join("Packages");
        if let Ok(entries) = fs::read_dir(&pkgs) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if name.contains("ffmpeg") {
                    if let Some(found) = find_ffmpeg_recursive(&entry.path(), 3) {
                        return Some(found);
                    }
                }
            }
        }
    }

    None
}

fn find_ffmpeg_recursive(dir: &Path, depth: usize) -> Option<FfmpegPaths> {
    if let Some(p) = has_both(dir) {
        return Some(p);
    }
    if depth == 0 {
        return None;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if let Some(found) = find_ffmpeg_recursive(&p, depth - 1) {
                    return Some(found);
                }
            }
        }
    }
    None
}

pub async fn download_ffmpeg(app: AppHandle) -> Result<FfmpegPaths, String> {
    let url = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip";
    let bin_dir = app_data_dir().join("bin");
    fs::create_dir_all(&bin_dir).map_err(|e| format!("Failed to create bin dir: {e}"))?;

    let zip_path = temp_cache_dir().join("ffmpeg-release-essentials.zip");

    let client = reqwest::Client::builder()
        .user_agent("Sub10/0.1.0")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let _ = app.emit(
        "ffmpeg-download-progress",
        DownloadProgressPayload {
            percent: 0,
            downloaded_mb: 0.0,
            total_mb: 0.0,
            status: "Connecting to gyan.dev...".to_string(),
        },
    );

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to download FFmpeg: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("FFmpeg download returned HTTP {}", resp.status()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let mut file = fs::File::create(&zip_path)
        .map_err(|e| format!("Failed to create temp zip file: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_percent: u32 = 0;
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Download stream error: {e}"))?;
        file.write_all(&chunk)
            .map_err(|e| format!("Disk write error: {e}"))?;
        downloaded += chunk.len() as u64;

        let percent = if total_bytes > 0 {
            ((downloaded as f64 / total_bytes as f64) * 90.0).round() as u32
        } else {
            0
        };
        if percent != last_percent || downloaded == total_bytes {
            last_percent = percent;
            let _ = app.emit(
                "ffmpeg-download-progress",
                DownloadProgressPayload {
                    percent,
                    downloaded_mb: downloaded as f64 / (1024.0 * 1024.0),
                    total_mb: total_bytes as f64 / (1024.0 * 1024.0),
                    status: "Downloading FFmpeg Essentials...".to_string(),
                },
            );
        }
    }
    drop(file);

    let _ = app.emit(
        "ffmpeg-download-progress",
        DownloadProgressPayload {
            percent: 94,
            downloaded_mb: downloaded as f64 / (1024.0 * 1024.0),
            total_mb: total_bytes as f64 / (1024.0 * 1024.0),
            status: "Extracting ffmpeg.exe & ffprobe.exe...".to_string(),
        },
    );

    let bin_dir_clone = bin_dir.clone();
    let zip_path_clone = zip_path.clone();
    tokio::task::spawn_blocking(move || extract_ffmpeg_binaries(&zip_path_clone, &bin_dir_clone))
        .await
        .map_err(|e| format!("Extraction task error: {e}"))??;

    let _ = fs::remove_file(&zip_path);

    let _ = app.emit(
        "ffmpeg-download-progress",
        DownloadProgressPayload {
            percent: 100,
            downloaded_mb: downloaded as f64 / (1024.0 * 1024.0),
            total_mb: total_bytes as f64 / (1024.0 * 1024.0),
            status: "FFmpeg ready".to_string(),
        },
    );

    has_both(&bin_dir).ok_or_else(|| "FFmpeg extraction succeeded but binaries missing".to_string())
}

fn extract_ffmpeg_binaries(zip_path: &Path, bin_dir: &Path) -> Result<(), String> {
    let reader = fs::File::open(zip_path).map_err(|e| format!("Open zip failed: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(reader).map_err(|e| format!("Invalid FFmpeg zip archive: {e}"))?;

    let mut extracted_ffmpeg = false;
    let mut extracted_ffprobe = false;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Zip entry error: {e}"))?;
        let name = entry.name().to_string();
        let file_name = Path::new(&name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");

        if file_name.eq_ignore_ascii_case("ffmpeg.exe")
            || file_name.eq_ignore_ascii_case("ffprobe.exe")
        {
            let target = bin_dir.join(file_name);
            let mut out = fs::File::create(&target)
                .map_err(|e| format!("Failed creating {}: {e}", target.display()))?;
            let mut buf = vec![0u8; 65536];
            loop {
                let n = entry
                    .read(&mut buf)
                    .map_err(|e| format!("Zip read error: {e}"))?;
                if n == 0 {
                    break;
                }
                out.write_all(&buf[..n])
                    .map_err(|e| format!("Write binary error: {e}"))?;
            }
            if file_name.eq_ignore_ascii_case("ffmpeg.exe") {
                extracted_ffmpeg = true;
            } else {
                extracted_ffprobe = true;
            }
        }
    }

    if !extracted_ffmpeg || !extracted_ffprobe {
        return Err("Could not locate ffmpeg.exe and ffprobe.exe inside archive".to_string());
    }
    Ok(())
}

#[derive(Deserialize)]
struct FfprobeOutput {
    format: Option<FfprobeFormat>,
    streams: Option<Vec<FfprobeStream>>,
}

#[derive(Deserialize)]
struct FfprobeFormat {
    duration: Option<String>,
    size: Option<String>,
    format_name: Option<String>,
}

#[derive(Deserialize)]
struct FfprobeStream {
    index: Option<usize>,
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    avg_frame_rate: Option<String>,
    r_frame_rate: Option<String>,
    channels: Option<u32>,
    tags: Option<FfprobeTags>,
}

#[derive(Deserialize)]
struct FfprobeTags {
    title: Option<String>,
    language: Option<String>,
}

fn parse_fps(raw: Option<&str>) -> f64 {
    let Some(s) = raw else {
        return 0.0;
    };
    if let Some((num_s, den_s)) = s.split_once('/') {
        let num: f64 = num_s.parse().unwrap_or(0.0);
        let den: f64 = den_s.parse().unwrap_or(1.0);
        if den > 0.0 {
            let val = num / den;
            if val.is_finite() && val > 0.0 && val <= 1000.0 {
                return val;
            }
        }
        0.0
    } else {
        s.parse::<f64>().unwrap_or(0.0)
    }
}

pub fn probe_clip(paths: &FfmpegPaths, file_path: &Path) -> Result<ClipMetadata, String> {
    let clean_path = strip_verbatim_prefix(file_path);
    let mut cmd = Command::new(&paths.ffprobe);
    apply_no_window(&mut cmd);
    cmd.args([
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        &clean_path,
    ]);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run ffprobe: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffprobe failed for {}: {}", clean_path, stderr.trim()));
    }

    let parsed: FfprobeOutput = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Failed to parse ffprobe JSON: {e}"))?;

    let format = parsed.format.unwrap_or(FfprobeFormat {
        duration: None,
        size: None,
        format_name: None,
    });
    let streams = parsed.streams.unwrap_or_default();

    let mut duration_secs: f64 = format
        .duration
        .as_deref()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);

    let size_bytes: u64 = format
        .size
        .as_deref()
        .and_then(|s| s.parse::<u64>().ok())
        .or_else(|| fs::metadata(file_path).ok().map(|m| m.len()))
        .unwrap_or(0);

    let container = format
        .format_name
        .unwrap_or_default()
        .to_ascii_lowercase();

    let mut width = 0;
    let mut height = 0;
    let mut fps = 0.0;
    let mut video_codec = String::new();
    let mut audio_tracks = Vec::new();
    let mut audio_idx = 0usize;

    for stream in streams {
        let ctype = stream.codec_type.as_deref().unwrap_or("");
        if ctype == "video" && video_codec.is_empty() {
            video_codec = stream
                .codec_name
                .unwrap_or_default()
                .to_ascii_lowercase();
            width = stream.width.unwrap_or(0);
            height = stream.height.unwrap_or(0);
            let avg = parse_fps(stream.avg_frame_rate.as_deref());
            let r = parse_fps(stream.r_frame_rate.as_deref());
            fps = if avg > 0.0 { avg } else { r };
        } else if ctype == "audio" {
            let (title, language) = match stream.tags {
                Some(t) => (t.title, t.language),
                None => (None, None),
            };
            audio_tracks.push(AudioTrackInfo {
                stream_index: stream.index.unwrap_or(audio_idx),
                audio_index: audio_idx,
                codec: stream.codec_name.unwrap_or_else(|| "audio".to_string()),
                channels: stream.channels.unwrap_or(2),
                title,
                language,
            });
            audio_idx += 1;
        }
    }

    if duration_secs <= 0.0 {
        duration_secs = 0.1;
    }
    if fps <= 0.0 {
        fps = 60.0;
    }

    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let needs_remux = container.contains("matroska") || ext == "mkv";
    let needs_proxy = matches!(video_codec.as_str(), "hevc" | "h265" | "av1");

    let file_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("clip")
        .to_string();

    Ok(ClipMetadata {
        path: clean_path,
        file_name,
        duration_secs,
        size_bytes,
        width,
        height,
        fps,
        video_codec,
        container,
        audio_tracks,
        needs_remux,
        needs_proxy,
    })
}

pub fn file_cache_key(file_path: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    strip_verbatim_prefix(file_path).hash(&mut hasher);
    if let Ok(meta) = fs::metadata(file_path) {
        meta.len().hash(&mut hasher);
        if let Ok(mtime) = meta.modified() {
            if let Ok(dur) = mtime.duration_since(UNIX_EPOCH) {
                dur.as_secs().hash(&mut hasher);
            }
        }
    }
    format!("{:016x}", hasher.finish())
}

pub fn prepare_preview(
    paths: &FfmpegPaths,
    file_path: &Path,
    metadata: &ClipMetadata,
    force_proxy: bool,
) -> Result<PathBuf, String> {
    if !metadata.needs_remux && !force_proxy {
        return Ok(file_path.to_path_buf());
    }

    let cache_dir = temp_cache_dir().join("preview_cache");
    fs::create_dir_all(&cache_dir).map_err(|e| format!("Failed to create preview cache: {e}"))?;

    let key = file_cache_key(file_path);
    let suffix = if force_proxy || metadata.needs_proxy {
        "proxy"
    } else {
        "remux"
    };
    let out_path = cache_dir.join(format!("{key}_{suffix}.mp4"));

    if out_path.exists() && fs::metadata(&out_path).map(|m| m.len() > 0).unwrap_or(false) {
        return Ok(out_path);
    }

    let input_clean = strip_verbatim_prefix(file_path);
    let out_clean = strip_verbatim_prefix(&out_path);

    let mut cmd = Command::new(&paths.ffmpeg);
    apply_no_window(&mut cmd);

    if metadata.needs_remux && !metadata.needs_proxy && !force_proxy {
        // Instant stream-copy remux from MKV to MP4
        cmd.args([
            "-y",
            "-i",
            &input_clean,
            "-map",
            "0:v:0",
            "-map",
            "0:a?",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            &out_clean,
        ]);
    } else {
        // Fast 720p H.264 proxy for HEVC/AV1 or fallback playback
        cmd.args([
            "-y",
            "-i",
            &input_clean,
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            "scale=-2:min(720\\,ih)",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "26",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "96k",
            "-movflags",
            "+faststart",
            &out_clean,
        ]);
    }

    let out = cmd
        .output()
        .map_err(|e| format!("Failed to prepare preview: {e}"))?;

    if !out.status.success() {
        let _ = fs::remove_file(&out_path);
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Preview generation failed: {}", stderr.trim()));
    }

    Ok(out_path)
}

pub fn generate_thumbnails(
    paths: &FfmpegPaths,
    file_path: &Path,
    duration_secs: f64,
    count: usize,
) -> Result<Vec<PathBuf>, String> {
    let count = count.clamp(1, 16);
    let key = file_cache_key(file_path);
    let thumb_dir = temp_cache_dir().join("thumbs").join(key);
    fs::create_dir_all(&thumb_dir).map_err(|e| format!("Failed to create thumb dir: {e}"))?;

    let mut existing = Vec::new();
    for i in 1..=count {
        let p = thumb_dir.join(format!("thumb_{i:02}.jpg"));
        if p.exists() {
            existing.push(p);
        }
    }
    if existing.len() == count {
        return Ok(existing);
    }

    let input_clean = strip_verbatim_prefix(file_path);
    let fps_expr = (count as f64 / duration_secs.max(0.5)).max(0.02);
    let pattern = strip_verbatim_prefix(&thumb_dir.join("thumb_%02d.jpg"));
    let vf = format!("fps={fps_expr:.4},scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2:color=#0a0c10");

    let mut cmd = Command::new(&paths.ffmpeg);
    apply_no_window(&mut cmd);
    cmd.args([
        "-y",
        "-i",
        &input_clean,
        "-vf",
        &vf,
        "-frames:v",
        &count.to_string(),
        "-q:v",
        "6",
        &pattern,
    ]);

    let out = cmd
        .output()
        .map_err(|e| format!("Thumbnail generation error: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("FFmpeg thumbnails failed: {}", stderr.trim()));
    }

    let mut result = Vec::new();
    for i in 1..=count {
        let p = thumb_dir.join(format!("thumb_{i:02}.jpg"));
        if p.exists() {
            result.push(p);
        }
    }
    Ok(result)
}
