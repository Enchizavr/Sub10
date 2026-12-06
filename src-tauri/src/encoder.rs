use crate::clipboard::{copy_file_to_clipboard, strip_verbatim_prefix};
use crate::ffmpeg::{apply_no_window, apply_no_window_tokio, ClipMetadata, FfmpegPaths};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as TokioCommand;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EncoderKind {
    Nvenc,
    Amf,
    Qsv,
    Cpu,
}

impl EncoderKind {
    pub fn ffmpeg_codec(&self) -> &'static str {
        match self {
            EncoderKind::Nvenc => "h264_nvenc",
            EncoderKind::Amf => "h264_amf",
            EncoderKind::Qsv => "h264_qsv",
            EncoderKind::Cpu => "libx264",
        }
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            EncoderKind::Nvenc => "NVENC",
            EncoderKind::Amf => "AMF",
            EncoderKind::Qsv => "QSV",
            EncoderKind::Cpu => "CPU (x264)",
        }
    }

    pub fn from_preference(pref: &str, available: &[EncoderKind]) -> EncoderKind {
        let requested = match pref.to_ascii_lowercase().as_str() {
            "nvenc" => Some(EncoderKind::Nvenc),
            "amf" => Some(EncoderKind::Amf),
            "qsv" => Some(EncoderKind::Qsv),
            "cpu" => Some(EncoderKind::Cpu),
            _ => None,
        };
        if let Some(req) = requested {
            if available.contains(&req) {
                return req;
            }
        }
        for candidate in [
            EncoderKind::Nvenc,
            EncoderKind::Amf,
            EncoderKind::Qsv,
            EncoderKind::Cpu,
        ] {
            if available.contains(&candidate) {
                return candidate;
            }
        }
        EncoderKind::Cpu
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EncodePreset {
    #[serde(rename = "discord_10mb")]
    Discord10Mb,
    #[serde(rename = "discord_25mb")]
    Discord25Mb,
    #[serde(rename = "discord_50mb")]
    Discord50Mb,
    #[serde(rename = "discord_100mb")]
    Discord100Mb,
    #[serde(rename = "custom")]
    Custom,
    #[serde(rename = "lossless_trim")]
    LosslessTrim,
}

impl EncodePreset {
    pub fn target_mb(&self, custom_mb: Option<f64>) -> Option<f64> {
        match self {
            EncodePreset::Discord10Mb => Some(9.5),
            EncodePreset::Discord25Mb => Some(24.0),
            EncodePreset::Discord50Mb => Some(48.0),
            EncodePreset::Discord100Mb => Some(96.0),
            EncodePreset::Custom => Some(custom_mb.unwrap_or(15.0).clamp(1.0, 500.0)),
            EncodePreset::LosslessTrim => None,
        }
    }

    pub fn hard_cap_bytes(&self, custom_mb: Option<f64>) -> Option<u64> {
        match self {
            EncodePreset::Discord10Mb => Some((9.95 * 1024.0 * 1024.0) as u64),
            EncodePreset::Discord25Mb => Some((24.9 * 1024.0 * 1024.0) as u64),
            EncodePreset::Discord50Mb => Some((49.8 * 1024.0 * 1024.0) as u64),
            EncodePreset::Discord100Mb => Some((99.5 * 1024.0 * 1024.0) as u64),
            EncodePreset::Custom => {
                let mb = custom_mb.unwrap_or(15.0).clamp(1.0, 500.0);
                Some((mb * 1.03 * 1024.0 * 1024.0) as u64)
            }
            EncodePreset::LosslessTrim => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AspectMode {
    #[serde(rename = "original")]
    Original,
    #[serde(rename = "vertical916_crop")]
    Vertical916Crop,
    #[serde(rename = "vertical916_blur")]
    Vertical916Blur,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OverlayPosition {
    #[serde(rename = "top")]
    Top,
    #[serde(rename = "bottom")]
    Bottom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerticalLayout {
    pub main_crop: NormalizedRect,
    pub overlay_enabled: bool,
    pub overlay_crop: NormalizedRect,
    pub overlay_position: OverlayPosition,
    pub overlay_height_ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodePlan {
    pub video_kbps: u32,
    pub maxrate_kbps: u32,
    pub bufsize_kbps: u32,
    pub audio_kbps: u32,
    pub target_width: u32,
    pub target_height: u32,
    pub target_fps: u32,
    pub quality_label: String,
    pub estimated_mb: f64,
    pub is_lossless: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeRequest {
    pub source_path: String,
    pub start_secs: f64,
    pub end_secs: f64,
    pub preset: EncodePreset,
    pub aspect: AspectMode,
    pub audio_indices: Vec<usize>,
    pub copy_to_clipboard: bool,
    #[serde(default)]
    pub custom_target_mb: Option<f64>,
    #[serde(default)]
    pub vertical_layout: Option<VerticalLayout>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeProgressEvent {
    pub percent: u32,
    pub speed: String,
    pub attempt: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeResult {
    pub output_path: String,
    pub size_bytes: u64,
    pub duration_ms: u64,
    pub encoder_used: String,
    pub copied_to_clipboard: bool,
    pub retried: bool,
}

pub fn detect_encoders(paths: &FfmpegPaths) -> Vec<EncoderKind> {
    let mut found = Vec::new();
    for kind in [EncoderKind::Nvenc, EncoderKind::Amf, EncoderKind::Qsv] {
        if probe_hw_encoder(paths, kind) {
            found.push(kind);
        }
    }
    found.push(EncoderKind::Cpu);
    found
}

fn probe_hw_encoder(paths: &FfmpegPaths, kind: EncoderKind) -> bool {
    let mut cmd = Command::new(&paths.ffmpeg);
    apply_no_window(&mut cmd);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=256x256:d=0.1",
        "-frames:v",
        "2",
        "-c:v",
        kind.ffmpeg_codec(),
        "-f",
        "null",
        "-",
    ]);
    cmd.output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn round_even(val: u32) -> u32 {
    let v = (val / 2) * 2;
    v.max(2)
}

pub fn sanitize_crop_rect(rect: &NormalizedRect, src_w: u32, src_h: u32) -> (u32, u32, u32, u32) {
    let sw = src_w.max(16);
    let sh = src_h.max(16);
    let nx = if rect.x.is_finite() { rect.x.clamp(0.0, 0.96) } else { 0.0 };
    let ny = if rect.y.is_finite() { rect.y.clamp(0.0, 0.96) } else { 0.0 };
    let nw = if rect.w.is_finite() { rect.w.clamp(0.04, 1.0 - nx) } else { 1.0 - nx };
    let nh = if rect.h.is_finite() { rect.h.clamp(0.04, 1.0 - ny) } else { 1.0 - ny };

    let mut x = ((nx * sw as f64).round() as u32).min(sw.saturating_sub(2));
    let mut y = ((ny * sh as f64).round() as u32).min(sh.saturating_sub(2));
    x = (x / 2) * 2;
    y = (y / 2) * 2;

    let max_w = (sw - x).max(2);
    let max_h = (sh - y).max(2);
    let w = round_even(((nw * sw as f64).round() as u32).clamp(2, max_w)).min(max_w);
    let h = round_even(((nh * sh as f64).round() as u32).clamp(2, max_h)).min(max_h);
    (x, y, w.max(2), h.max(2))
}

pub fn calculate_encode_plan(
    duration_secs: f64,
    src_w: u32,
    src_h: u32,
    src_fps: f64,
    preset: EncodePreset,
    aspect: AspectMode,
    has_audio: bool,
    custom_target_mb: Option<f64>,
) -> EncodePlan {
    let duration = duration_secs.max(0.25);
    let safe_w = if src_w >= 16 { src_w } else { 1920 };
    let safe_h = if src_h >= 16 { src_h } else { 1080 };
    let safe_fps = if src_fps >= 1.0 { src_fps.round() as u32 } else { 60 };

    if preset == EncodePreset::LosslessTrim && aspect == AspectMode::Original {
        return EncodePlan {
            video_kbps: 0,
            maxrate_kbps: 0,
            bufsize_kbps: 0,
            audio_kbps: 0,
            target_width: safe_w,
            target_height: safe_h,
            target_fps: safe_fps,
            quality_label: "Lossless Copy".to_string(),
            estimated_mb: 0.0,
            is_lossless: true,
        };
    }

    let target_mb = preset.target_mb(custom_target_mb).unwrap_or(48.0);
    let target_bytes = (target_mb * 1024.0 * 1024.0 * 0.95) as u64;

    let audio_kbps: u32 = if !has_audio {
        0
    } else if duration <= 35.0 {
        128
    } else if duration <= 75.0 {
        96
    } else {
        64
    };

    let raw_video_kbps = ((target_bytes as f64 * 8.0) / duration / 1000.0) - audio_kbps as f64;
    let video_kbps = raw_video_kbps.clamp(250.0, 14000.0) as u32;
    let maxrate_kbps = ((video_kbps as f64) * 1.15) as u32;
    let bufsize_kbps = ((video_kbps as f64) * 1.5) as u32;

    let (target_width, target_height, target_fps) = match aspect {
        AspectMode::Original => {
            let (max_h, max_fps) = if video_kbps >= 3200 {
                (1080, 60)
            } else if video_kbps >= 2000 {
                (720, 60)
            } else if video_kbps >= 750 {
                (720, 30)
            } else if video_kbps >= 400 {
                (540, 30)
            } else {
                (480, 30)
            };

            let target_h = safe_h.min(max_h);
            let scaled_w = ((safe_w as f64 * (target_h as f64 / safe_h as f64)).round() as u32)
                .max(16);
            (
                round_even(scaled_w),
                round_even(target_h),
                safe_fps.min(max_fps),
            )
        }
        AspectMode::Vertical916Crop | AspectMode::Vertical916Blur => {
            if video_kbps >= 3200 {
                (1080, 1920, safe_fps.min(60))
            } else if video_kbps >= 800 {
                (720, 1280, if video_kbps >= 2000 { safe_fps.min(60) } else { safe_fps.min(30) })
            } else {
                (540, 960, safe_fps.min(30))
            }
        }
    };

    let quality_label = if video_kbps >= 3200 {
        "Ultra".to_string()
    } else if video_kbps >= 1800 {
        "Crisp".to_string()
    } else if video_kbps >= 850 {
        "Balanced".to_string()
    } else {
        "Compact".to_string()
    };

    let estimated_mb = ((video_kbps + audio_kbps) as f64 * 1000.0 * duration) / 8.0 / (1024.0 * 1024.0);

    EncodePlan {
        video_kbps,
        maxrate_kbps,
        bufsize_kbps,
        audio_kbps,
        target_width,
        target_height,
        target_fps,
        quality_label,
        estimated_mb,
        is_lossless: false,
    }
}

fn build_output_path(export_dir: &Path, source_path: &Path, preset: EncodePreset, aspect: AspectMode) -> PathBuf {
    let _ = fs::create_dir_all(export_dir);
    let stem = source_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("clip");
    let sanitized: String = stem
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let tag = match (preset, aspect) {
        (EncodePreset::LosslessTrim, AspectMode::Original) => "trim",
        (_, AspectMode::Vertical916Crop) => "sub10_9x16_crop",
        (_, AspectMode::Vertical916Blur) => "sub10_9x16_blur",
        (EncodePreset::Discord10Mb, _) => "sub10",
        (EncodePreset::Discord25Mb, _) => "sub25",
        (EncodePreset::Discord50Mb, _) => "sub50",
        (EncodePreset::Discord100Mb, _) => "sub100",
        (EncodePreset::Custom, _) => "custom",
    };
    let unique = &uuid::Uuid::new_v4().to_string()[..6];
    export_dir.join(format!("{sanitized}_{tag}_{unique}.mp4"))
}

fn parse_out_time_us(val: &str) -> Option<f64> {
    if let Ok(us) = val.trim().parse::<u64>() {
        return Some(us as f64 / 1_000_000.0);
    }
    None
}

pub async fn encode_clip(
    app: Option<&AppHandle>,
    paths: &FfmpegPaths,
    metadata: &ClipMetadata,
    req: &EncodeRequest,
    export_dir: &Path,
    encoder: EncoderKind,
    cancel_flag: Arc<AtomicBool>,
) -> Result<EncodeResult, String> {
    let start_secs = req.start_secs.max(0.0);
    let end_secs = req.end_secs.min(metadata.duration_secs).max(start_secs + 0.2);
    let duration_secs = (end_secs - start_secs).max(0.2);

    let has_audio = !req.audio_indices.is_empty() && !metadata.audio_tracks.is_empty();
    let mut plan = calculate_encode_plan(
        duration_secs,
        metadata.width,
        metadata.height,
        metadata.fps,
        req.preset,
        req.aspect,
        has_audio,
        req.custom_target_mb,
    );

    let output_path = build_output_path(export_dir, Path::new(&req.source_path), req.preset, req.aspect);
    let started = Instant::now();

    let mut actual_encoder = encoder;
    let mut retried = false;

    // Attempt 1
    let run_res = run_ffmpeg_attempt(
        app,
        paths,
        metadata,
        req,
        &plan,
        start_secs,
        duration_secs,
        &output_path,
        actual_encoder,
        1,
        cancel_flag.clone(),
    )
    .await;

    // If hardware encoder failed on an unusual clip, fall back cleanly to CPU x264
    if run_res.is_err() && actual_encoder != EncoderKind::Cpu && !cancel_flag.load(Ordering::Relaxed) {
        actual_encoder = EncoderKind::Cpu;
        run_ffmpeg_attempt(
            app,
            paths,
            metadata,
            req,
            &plan,
            start_secs,
            duration_secs,
            &output_path,
            actual_encoder,
            1,
            cancel_flag.clone(),
        )
        .await?;
    } else {
        run_res?;
    }

    let mut size_bytes = fs::metadata(&output_path)
        .map_err(|e| format!("Output missing after encode: {e}"))?
        .len();

    // Size guard auto-retry if output exceeds hard cap (e.g. 9.95 MB)
    if let Some(cap) = req.preset.hard_cap_bytes(req.custom_target_mb) {
        if size_bytes > cap && !plan.is_lossless {
            retried = true;
            let scale_factor = ((cap as f64 * 0.90) / (size_bytes as f64)).clamp(0.45, 0.88);
            plan.video_kbps = ((plan.video_kbps as f64) * scale_factor).max(200.0) as u32;
            plan.maxrate_kbps = ((plan.video_kbps as f64) * 1.1) as u32;
            plan.bufsize_kbps = ((plan.video_kbps as f64) * 1.4) as u32;
            if plan.audio_kbps > 64 {
                plan.audio_kbps = 64;
            }

            run_ffmpeg_attempt(
                app,
                paths,
                metadata,
                req,
                &plan,
                start_secs,
                duration_secs,
                &output_path,
                actual_encoder,
                2,
                cancel_flag.clone(),
            )
            .await?;

            size_bytes = fs::metadata(&output_path)
                .map_err(|e| format!("Output missing after retry encode: {e}"))?
                .len();
        }
    }

    let copied = if req.copy_to_clipboard {
        copy_file_to_clipboard(&output_path).is_ok()
    } else {
        false
    };

    let clean_out = strip_verbatim_prefix(&output_path);
    Ok(EncodeResult {
        output_path: clean_out,
        size_bytes,
        duration_ms: started.elapsed().as_millis() as u64,
        encoder_used: if plan.is_lossless {
            "Stream Copy".to_string()
        } else {
            actual_encoder.display_name().to_string()
        },
        copied_to_clipboard: copied,
        retried,
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_ffmpeg_attempt(
    app: Option<&AppHandle>,
    paths: &FfmpegPaths,
    metadata: &ClipMetadata,
    req: &EncodeRequest,
    plan: &EncodePlan,
    start_secs: f64,
    duration_secs: f64,
    output_path: &Path,
    encoder: EncoderKind,
    attempt: u32,
    cancel_flag: Arc<AtomicBool>,
) -> Result<(), String> {
    if cancel_flag.load(Ordering::Relaxed) {
        return Err("Cancelled".to_string());
    }

    let input_clean = strip_verbatim_prefix(Path::new(&req.source_path));
    let output_clean = strip_verbatim_prefix(output_path);

    let mut args: Vec<String> = vec![
        "-y".to_string(),
        "-ss".to_string(),
        format!("{start_secs:.3}"),
        "-i".to_string(),
        input_clean,
        "-t".to_string(),
        format!("{duration_secs:.3}"),
    ];

    if plan.is_lossless && req.aspect == AspectMode::Original {
        args.extend(["-map".to_string(), "0:v:0".to_string()]);
        if req.audio_indices.is_empty() || metadata.audio_tracks.is_empty() {
            args.push("-an".to_string());
        } else if req.audio_indices.len() == 1 {
            args.extend([
                "-map".to_string(),
                format!("0:a:{}", req.audio_indices[0]),
                "-c:a".to_string(),
                "copy".to_string(),
            ]);
        } else {
            let inputs: String = req
                .audio_indices
                .iter()
                .map(|i| format!("[0:a:{i}]"))
                .collect();
            let fc = format!(
                "{inputs}amix=inputs={}:duration=longest:dropout_transition=0:normalize=0[aout]",
                req.audio_indices.len()
            );
            args.extend([
                "-filter_complex".to_string(),
                fc,
                "-map".to_string(),
                "[aout]".to_string(),
                "-c:a".to_string(),
                "aac".to_string(),
                "-b:a".to_string(),
                "160k".to_string(),
            ]);
        }
        args.extend([
            "-c:v".to_string(),
            "copy".to_string(),
            "-movflags".to_string(),
            "+faststart".to_string(),
        ]);
    } else {
        // Build unified -filter_complex when combining video & audio filters
        let w = plan.target_width;
        let h = plan.target_height;

        let video_filter = match req.aspect {
            AspectMode::Original => {
                format!("[0:v:0]scale={w}:{h}:flags=lanczos,fps={}[vout]", plan.target_fps)
            }
            AspectMode::Vertical916Crop => {
                if let Some(layout) = req.vertical_layout.as_ref() {
                    let (mx, my, mw, mh) = sanitize_crop_rect(&layout.main_crop, metadata.width, metadata.height);
                    if layout.overlay_enabled {
                        let (ox, oy, ow, oh) = sanitize_crop_rect(&layout.overlay_crop, metadata.width, metadata.height);
                        let ov_h = round_even((h as f64 * layout.overlay_height_ratio.clamp(0.18, 0.45)).round() as u32);
                        let main_h = (h - ov_h).max(2);
                        let (top_lbl, bot_lbl) = match layout.overlay_position {
                            OverlayPosition::Top => ("ovout", "mainout"),
                            OverlayPosition::Bottom => ("mainout", "ovout"),
                        };
                        format!(
                            "[0:v:0]fps={fps},split=2[smain][sov];\
                             [smain]crop={mw}:{mh}:{mx}:{my},scale={w}:{main_h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{main_h},setsar=1[mainout];\
                             [sov]crop={ow}:{oh}:{ox}:{oy},scale={w}:{ov_h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{ov_h},setsar=1[ovout];\
                             [{top_lbl}][{bot_lbl}]vstack=inputs=2[vout]",
                            fps = plan.target_fps
                        )
                    } else {
                        format!(
                            "[0:v:0]fps={fps},crop={mw}:{mh}:{mx}:{my},scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h},setsar=1[vout]",
                            fps = plan.target_fps
                        )
                    }
                } else {
                    format!(
                        "[0:v:0]fps={fps},scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h},setsar=1[vout]",
                        fps = plan.target_fps
                    )
                }
            }
            AspectMode::Vertical916Blur => {
                if let Some(layout) = req.vertical_layout.as_ref().filter(|l| l.overlay_enabled) {
                    let (ox, oy, ow, oh) = sanitize_crop_rect(&layout.overlay_crop, metadata.width, metadata.height);
                    let ov_box_w = round_even((w as f64 * 0.56).round() as u32);
                    let ov_box_h = round_even((h as f64 * 0.22).round() as u32);
                    let ov_x = (w - ov_box_w) / 2;
                    let margin_y = (h as f64 * 0.045).round() as u32;
                    let ov_y = match layout.overlay_position {
                        OverlayPosition::Top => margin_y,
                        OverlayPosition::Bottom => h.saturating_sub(ov_box_h + margin_y),
                    };
                    format!(
                        "[0:v:0]fps={fps},split=3[fg][bg][ov];\
                         [bg]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=22:8[bgblur];\
                         [fg]scale={w}:-2:force_original_aspect_ratio=decrease[fgscaled];\
                         [ov]crop={ow}:{oh}:{ox}:{oy},scale={ov_box_w}:{ov_box_h}:force_original_aspect_ratio=increase:flags=lanczos,crop={ov_box_w}:{ov_box_h},setsar=1[ovscaled];\
                         [bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2[mid];\
                         [mid][ovscaled]overlay={ov_x}:{ov_y}[vout]",
                        fps = plan.target_fps
                    )
                } else {
                    format!(
                        "[0:v:0]fps={fps},split=2[fg][bg];\
                         [bg]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=22:8[bgblur];\
                         [fg]scale={w}:-2:force_original_aspect_ratio=decrease[fgscaled];\
                         [bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2[vout]",
                        fps = plan.target_fps
                    )
                }
            }
        };

        let valid_audio: Vec<usize> = req
            .audio_indices
            .iter()
            .copied()
            .filter(|&idx| idx < metadata.audio_tracks.len())
            .collect();

        if valid_audio.len() > 1 {
            let inputs: String = valid_audio.iter().map(|i| format!("[0:a:{i}]")).collect();
            let fc = format!(
                "{video_filter};{inputs}amix=inputs={}:duration=longest:dropout_transition=0:normalize=0[aout]",
                valid_audio.len()
            );
            args.extend([
                "-filter_complex".to_string(),
                fc,
                "-map".to_string(),
                "[vout]".to_string(),
                "-map".to_string(),
                "[aout]".to_string(),
            ]);
        } else if valid_audio.len() == 1 {
            args.extend([
                "-filter_complex".to_string(),
                video_filter,
                "-map".to_string(),
                "[vout]".to_string(),
                "-map".to_string(),
                format!("0:a:{}", valid_audio[0]),
            ]);
        } else {
            args.extend([
                "-filter_complex".to_string(),
                video_filter,
                "-map".to_string(),
                "[vout]".to_string(),
                "-an".to_string(),
            ]);
        }

        // Video encoder flags
        args.extend(["-c:v".to_string(), encoder.ffmpeg_codec().to_string()]);
        match encoder {
            EncoderKind::Nvenc => {
                args.extend([
                    "-preset".to_string(),
                    "p4".to_string(),
                    "-rc".to_string(),
                    "vbr".to_string(),
                ]);
            }
            EncoderKind::Amf => {
                args.extend(["-quality".to_string(), "balanced".to_string()]);
            }
            EncoderKind::Qsv => {
                args.extend(["-preset".to_string(), "medium".to_string()]);
            }
            EncoderKind::Cpu => {
                args.extend(["-preset".to_string(), "veryfast".to_string()]);
            }
        }

        args.extend([
            "-b:v".to_string(),
            format!("{}k", plan.video_kbps),
            "-maxrate".to_string(),
            format!("{}k", plan.maxrate_kbps),
            "-bufsize".to_string(),
            format!("{}k", plan.bufsize_kbps),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
        ]);

        if !valid_audio.is_empty() && plan.audio_kbps > 0 {
            args.extend([
                "-c:a".to_string(),
                "aac".to_string(),
                "-ac".to_string(),
                "2".to_string(),
                "-b:a".to_string(),
                format!("{}k", plan.audio_kbps),
            ]);
        }

        args.extend(["-movflags".to_string(), "+faststart".to_string()]);
    }

    args.extend([
        "-progress".to_string(),
        "pipe:1".to_string(),
        "-nostats".to_string(),
        output_clean,
    ]);

    let mut cmd = TokioCommand::new(&paths.ffmpeg);
    apply_no_window_tokio(&mut cmd);
    cmd.args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn ffmpeg: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    // Drain stderr in background so FFmpeg never blocks on full pipe buffer
    let stderr_handle = tokio::spawn(async move {
        let mut collected = String::new();
        if let Some(err_pipe) = stderr {
            let mut reader = BufReader::new(err_pipe).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if collected.len() < 4096 {
                    collected.push_str(&line);
                    collected.push('\n');
                }
            }
        }
        collected
    });

    if let Some(out_pipe) = stdout {
        let mut reader = BufReader::new(out_pipe).lines();
        let mut speed = String::from("1.0x");
        while let Ok(Some(line)) = reader.next_line().await {
            if cancel_flag.load(Ordering::Relaxed) {
                let _ = child.kill().await;
                let _ = fs::remove_file(output_path);
                return Err("Encoding cancelled".to_string());
            }
            if let Some((k, v)) = line.split_once('=') {
                if k == "speed" {
                    speed = v.trim().to_string();
                } else if k == "out_time_us" {
                    if let Some(sec) = parse_out_time_us(v) {
                        let pct = ((sec / duration_secs) * 100.0).clamp(0.0, 99.0) as u32;
                        if let Some(app_handle) = app {
                            let _ = app_handle.emit(
                                "encode-progress",
                                EncodeProgressEvent {
                                    percent: pct,
                                    speed: speed.clone(),
                                    attempt,
                                },
                            );
                        }
                    }
                }
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Failed waiting for ffmpeg: {e}"))?;
    let stderr_text = stderr_handle.await.unwrap_or_default();

    if cancel_flag.load(Ordering::Relaxed) {
        let _ = fs::remove_file(output_path);
        return Err("Encoding cancelled".to_string());
    }

    if !status.success() {
        let _ = fs::remove_file(output_path);
        return Err(format!("FFmpeg exited with {status}: {}", stderr_text.trim()));
    }

    if let Some(app_handle) = app {
        let _ = app_handle.emit(
            "encode-progress",
            EncodeProgressEvent {
                percent: 100,
                speed: "Done".to_string(),
                attempt,
            },
        );
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ffmpeg::{find_ffmpeg, probe_clip};

    #[test]
    fn test_preset_and_aspect_serde() {
        assert_eq!(
            serde_json::to_string(&EncodePreset::Discord10Mb).unwrap(),
            r#""discord_10mb""#
        );
        assert_eq!(
            serde_json::to_string(&EncodePreset::Discord25Mb).unwrap(),
            r#""discord_25mb""#
        );
        assert_eq!(
            serde_json::to_string(&EncodePreset::Discord50Mb).unwrap(),
            r#""discord_50mb""#
        );
        assert_eq!(
            serde_json::to_string(&EncodePreset::Discord100Mb).unwrap(),
            r#""discord_100mb""#
        );
        assert_eq!(
            serde_json::to_string(&EncodePreset::Custom).unwrap(),
            r#""custom""#
        );
        assert_eq!(
            serde_json::to_string(&EncodePreset::LosslessTrim).unwrap(),
            r#""lossless_trim""#
        );
        assert_eq!(
            serde_json::to_string(&AspectMode::Original).unwrap(),
            r#""original""#
        );
        assert_eq!(
            serde_json::to_string(&AspectMode::Vertical916Crop).unwrap(),
            r#""vertical916_crop""#
        );
        assert_eq!(
            serde_json::to_string(&AspectMode::Vertical916Blur).unwrap(),
            r#""vertical916_blur""#
        );
    }

    #[test]
    fn test_sanitize_crop_rect_bounds_and_even() {
        let (x, y, w, h) = sanitize_crop_rect(
            &NormalizedRect {
                x: 0.99,
                y: -0.2,
                w: 0.5,
                h: 0.001,
            },
            1920,
            1080,
        );
        assert_eq!(x % 2, 0);
        assert_eq!(y % 2, 0);
        assert_eq!(w % 2, 0);
        assert_eq!(h % 2, 0);
        assert!(w >= 2 && h >= 2);
        assert!(x + w <= 1920);
        assert!(y + h <= 1080);
    }

    #[test]
    fn test_calculate_encode_plan_scales_sensibly() {
        // Short 10s clip -> plenty of bitrate, stays 1080p60
        let short_plan = calculate_encode_plan(
            10.0,
            1920,
            1080,
            60.0,
            EncodePreset::Discord10Mb,
            AspectMode::Original,
            true,
            None,
        );
        assert_eq!(short_plan.target_width, 1920);
        assert_eq!(short_plan.target_height, 1080);
        assert_eq!(short_plan.target_fps, 60);
        assert!(short_plan.video_kbps > 5000);

        // Long 60s clip -> drops to 720p30 to stay sharp under 9.5 MB
        let long_plan = calculate_encode_plan(
            60.0,
            1920,
            1080,
            60.0,
            EncodePreset::Discord10Mb,
            AspectMode::Original,
            true,
            None,
        );
        assert_eq!(long_plan.target_height, 720);
        assert_eq!(long_plan.target_fps, 30);

        // 100 MB Nitro & Custom MB presets
        let nitro_plan = calculate_encode_plan(
            90.0,
            1920,
            1080,
            60.0,
            EncodePreset::Discord100Mb,
            AspectMode::Original,
            true,
            None,
        );
        assert_eq!(nitro_plan.target_height, 1080);
        assert_eq!(nitro_plan.target_fps, 60);

        let custom_plan = calculate_encode_plan(
            20.0,
            1920,
            1080,
            60.0,
            EncodePreset::Custom,
            AspectMode::Original,
            true,
            Some(15.0),
        );
        assert!(custom_plan.estimated_mb > 10.0 && custom_plan.estimated_mb < 16.0);

        // Vertical 9:16 modes -> 9:16 dimensions
        let crop_plan = calculate_encode_plan(
            15.0,
            1920,
            1080,
            60.0,
            EncodePreset::Discord10Mb,
            AspectMode::Vertical916Crop,
            true,
            None,
        );
        assert_eq!(crop_plan.target_width * 16, crop_plan.target_height * 9);

        let blur_plan = calculate_encode_plan(
            15.0,
            1920,
            1080,
            60.0,
            EncodePreset::Discord10Mb,
            AspectMode::Vertical916Blur,
            true,
            None,
        );
        assert_eq!(blur_plan.target_width * 16, blur_plan.target_height * 9);
    }

    #[tokio::test]
    async fn test_end_to_end_sub10_encode_16x9_and_9x16() {
        let Some(paths) = find_ffmpeg() else {
            eprintln!("Skipping FFmpeg e2e test because ffmpeg was not found on system");
            return;
        };

        let temp_dir = std::env::temp_dir().join(format!("sub10_e2e_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();
        let src = temp_dir.join("synthetic_obs.mp4");

        // Generate 5s 1080p60 clip with 2 separate audio tracks (simulating OBS game + mic)
        let mut cmd = Command::new(&paths.ffmpeg);
        apply_no_window(&mut cmd);
        let gen_out = cmd
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=1920x1080:rate=60:duration=5",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=5",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=880:duration=5",
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map",
                "2:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
                src.to_str().unwrap(),
            ])
            .output()
            .expect("spawn ffmpeg synthetic clip");
        assert!(
            gen_out.status.success(),
            "synthetic clip failed: {}",
            String::from_utf8_lossy(&gen_out.stderr)
        );

        let meta = probe_clip(&paths, &src).expect("probe synthetic clip");
        assert_eq!(meta.audio_tracks.len(), 2);

        let encoders = detect_encoders(&paths);
        let enc = EncoderKind::from_preference("auto", &encoders);
        println!("Detected encoders: {:?}, chosen: {:?}", encoders, enc);

        // 1. Encode 16:9 under Custom 15 MB
        let req_orig = EncodeRequest {
            source_path: meta.path.clone(),
            start_secs: 0.5,
            end_secs: 4.5,
            preset: EncodePreset::Custom,
            aspect: AspectMode::Original,
            audio_indices: vec![0, 1],
            copy_to_clipboard: false,
            custom_target_mb: Some(15.0),
            vertical_layout: None,
        };
        let res_orig = encode_clip(
            None,
            &paths,
            &meta,
            &req_orig,
            &temp_dir,
            enc,
            Arc::new(AtomicBool::new(false)),
        )
        .await
        .expect("16:9 encode");
        println!(
            "16:9 custom 15MB output: {} ({} bytes, encoder={}, retried={})",
            res_orig.output_path, res_orig.size_bytes, res_orig.encoder_used, res_orig.retried
        );
        assert!(res_orig.size_bytes > 10_000);
        assert!(res_orig.size_bytes <= (15.5 * 1024.0 * 1024.0) as u64);

        // 2. Encode 9:16 Dual-Box Center Crop (gameplay + top cam/minimap vstack) under Discord 10 MB
        let dual_layout_top = VerticalLayout {
            main_crop: NormalizedRect {
                x: 0.30,
                y: 0.0,
                w: 0.40,
                h: 1.0,
            },
            overlay_enabled: true,
            overlay_crop: NormalizedRect {
                x: 0.02,
                y: 0.02,
                w: 0.20,
                h: 0.25,
            },
            overlay_position: OverlayPosition::Top,
            overlay_height_ratio: 0.28,
        };
        let req_crop = EncodeRequest {
            source_path: meta.path.clone(),
            start_secs: 0.0,
            end_secs: 4.0,
            preset: EncodePreset::Discord10Mb,
            aspect: AspectMode::Vertical916Crop,
            audio_indices: vec![0, 1],
            copy_to_clipboard: false,
            custom_target_mb: None,
            vertical_layout: Some(dual_layout_top),
        };
        let res_crop = encode_clip(
            None,
            &paths,
            &meta,
            &req_crop,
            &temp_dir,
            enc,
            Arc::new(AtomicBool::new(false)),
        )
        .await
        .expect("9:16 dual crop encode");
        println!(
            "9:16 dual-box crop output: {} ({} bytes, encoder={})",
            res_crop.output_path, res_crop.size_bytes, res_crop.encoder_used
        );
        assert!(res_crop.size_bytes > 10_000);
        assert!(res_crop.size_bytes <= 10 * 1024 * 1024);

        let crop_meta = probe_clip(&paths, Path::new(&res_crop.output_path)).expect("probe 9:16 crop");
        assert!(crop_meta.height > crop_meta.width, "expected vertical 9:16 crop output");

        // 3. Encode 9:16 Blurred Background with bottom cam/minimap overlay under Discord 10 MB
        let dual_layout_bottom = VerticalLayout {
            main_crop: NormalizedRect {
                x: 0.34,
                y: 0.0,
                w: 0.32,
                h: 1.0,
            },
            overlay_enabled: true,
            overlay_crop: NormalizedRect {
                x: 0.02,
                y: 0.68,
                w: 0.24,
                h: 0.28,
            },
            overlay_position: OverlayPosition::Bottom,
            overlay_height_ratio: 0.28,
        };
        let req_blur = EncodeRequest {
            source_path: meta.path.clone(),
            start_secs: 0.0,
            end_secs: 4.0,
            preset: EncodePreset::Discord10Mb,
            aspect: AspectMode::Vertical916Blur,
            audio_indices: vec![0, 1],
            copy_to_clipboard: false,
            custom_target_mb: None,
            vertical_layout: Some(dual_layout_bottom),
        };
        let res_blur = encode_clip(
            None,
            &paths,
            &meta,
            &req_blur,
            &temp_dir,
            enc,
            Arc::new(AtomicBool::new(false)),
        )
        .await
        .expect("9:16 blur encode");
        println!(
            "9:16 blur output: {} ({} bytes, encoder={})",
            res_blur.output_path, res_blur.size_bytes, res_blur.encoder_used
        );
        assert!(res_blur.size_bytes > 10_000);
        assert!(res_blur.size_bytes <= 10 * 1024 * 1024);

        let blur_meta = probe_clip(&paths, Path::new(&res_blur.output_path)).expect("probe 9:16 blur");
        assert!(blur_meta.height > blur_meta.width, "expected vertical 9:16 blur output");

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
