export type EncoderKind = "nvenc" | "amf" | "qsv" | "cpu";

export type EncodePreset =
  | "discord_10mb"
  | "discord_25mb"
  | "discord_50mb"
  | "discord_100mb"
  | "custom"
  | "lossless_trim";

export type AspectMode = "original" | "vertical916_crop" | "vertical916_blur";

export type OverlayPosition = "top" | "bottom";

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VerticalLayout {
  mainCrop: NormalizedRect;
  overlayEnabled: boolean;
  overlayCrop: NormalizedRect;
  overlayPosition: OverlayPosition;
  overlayHeightRatio: number;
}

export const DEFAULT_VERTICAL_LAYOUT: VerticalLayout = {
  mainCrop: { x: 0.34, y: 0.0, w: 0.32, h: 1.0 },
  overlayEnabled: false,
  overlayCrop: { x: 0.02, y: 0.68, w: 0.24, h: 0.28 },
  overlayPosition: "top",
  overlayHeightRatio: 0.28,
};

export interface AppSettings {
  watchDirs: string[];
  exportDir: string;
  defaultPreset: string;
  autoCopyClipboard: boolean;
  minimizeToTray: boolean;
  startWithWindows: boolean;
  preferredEncoder: string;
  globalHotkey: string;
}

export interface SystemStatus {
  ffmpegReady: boolean;
  ffmpegPath: string | null;
  detectedEncoders: EncoderKind[];
  activeEncoder: EncoderKind;
  settings: AppSettings;
}

export interface ClipEntry {
  path: string;
  fileName: string;
  folderName: string;
  sizeBytes: number;
  modifiedMs: number;
}

export interface AudioTrackInfo {
  streamIndex: number;
  audioIndex: number;
  codec: string;
  channels: number;
  title: string | null;
  language: string | null;
}

export interface ClipMetadata {
  path: string;
  fileName: string;
  durationSecs: number;
  sizeBytes: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  container: string;
  audioTracks: AudioTrackInfo[];
  needsRemux: boolean;
  needsProxy: boolean;
}

export interface LoadedClip {
  metadata: ClipMetadata;
  previewUrl: string;
  isProxy: boolean;
}

export interface EncodePlan {
  videoKbps: number;
  maxrateKbps: number;
  bufsizeKbps: number;
  audioKbps: number;
  targetWidth: number;
  targetHeight: number;
  targetFps: number;
  qualityLabel: string;
  estimatedMb: number;
  isLossless: boolean;
}

export interface EncodeRequest {
  sourcePath: string;
  startSecs: number;
  endSecs: number;
  preset: EncodePreset;
  aspect: AspectMode;
  audioIndices: number[];
  copyToClipboard: boolean;
  customTargetMb?: number;
  verticalLayout?: VerticalLayout;
}

export interface EncodeProgressEvent {
  percent: number;
  speed: string;
  attempt: number;
}

export interface EncodeResult {
  outputPath: string;
  sizeBytes: number;
  durationMs: number;
  encoderUsed: string;
  copiedToClipboard: boolean;
  retried: boolean;
}

export interface DownloadProgressPayload {
  percent: number;
  downloadedMb: number;
  totalMb: number;
  status: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  installerUrl: string | null;
  notes: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  status: string;
}

export interface ExportHistoryItem {
  id: string;
  sourceName: string;
  outputPath: string;
  sizeBytes: number;
  durationSecs: number;
  preset: string;
  aspect: string;
  encoderUsed: string;
  createdMs: number;
  exists: boolean;
}

export type QueueStatus = "pending" | "encoding" | "done" | "error";

export interface QueuedEncodeItem {
  id: string;
  sourceName: string;
  request: EncodeRequest;
  status: QueueStatus;
  outputSizeBytes?: number;
  outputPath?: string;
  error?: string;
}
