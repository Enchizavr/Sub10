import { invoke } from "@tauri-apps/api/core";
import type {
  AspectMode,
  AppSettings,
  ClipEntry,
  EncodePlan,
  EncodePreset,
  EncodeRequest,
  EncodeResult,
  ExportHistoryItem,
  LoadedClip,
  SystemStatus,
  UpdateCheckResult,
} from "./types";

export const api = {
  getSystemStatus: () => invoke<SystemStatus>("get_system_status"),
  installFfmpeg: () => invoke<SystemStatus>("install_ffmpeg"),
  listClips: () => invoke<ClipEntry[]>("list_clips"),
  loadClip: (path: string) => invoke<LoadedClip>("load_clip", { path }),
  prepareProxyPreview: (path: string) =>
    invoke<string>("prepare_proxy_preview", { path }),
  getClipThumbnails: (path: string, durationSecs: number, count = 10) =>
    invoke<string[]>("get_clip_thumbnails", { path, durationSecs, count }),
  previewEncodePlan: (params: {
    durationSecs: number;
    width: number;
    height: number;
    fps: number;
    preset: EncodePreset;
    aspect: AspectMode;
    hasAudio: boolean;
    customTargetMb?: number;
  }) => invoke<EncodePlan>("preview_encode_plan", params),
  startEncode: (request: EncodeRequest) =>
    invoke<EncodeResult>("start_encode", { request }),
  cancelEncode: () => invoke<void>("cancel_encode"),
  copyToClipboard: (path: string) =>
    invoke<void>("copy_to_clipboard", { path }),
  revealInExplorer: (path: string) =>
    invoke<void>("reveal_in_explorer", { path }),
  trashFile: (path: string) => invoke<void>("trash_file", { path }),
  saveSettings: (newSettings: AppSettings) =>
    invoke<SystemStatus>("save_settings", { newSettings }),
  checkForUpdates: () => invoke<UpdateCheckResult>("check_for_updates"),
  installUpdate: (url: string) => invoke<void>("install_update", { url }),
  getExportHistory: () => invoke<ExportHistoryItem[]>("get_export_history"),
  removeExportHistory: (id: string) =>
    invoke<ExportHistoryItem[]>("remove_export_history", { id }),
  clearExportHistory: () => invoke<void>("clear_export_history"),
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

export function formatTimecode(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00.0";
  const mins = Math.floor(secs / 60);
  const rem = secs - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${mins}:${whole.toString().padStart(2, "0")}.${tenths}`;
}

export function formatRelativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}
