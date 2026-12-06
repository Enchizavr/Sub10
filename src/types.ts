export type EncoderKind = "nvenc" | "amf" | "qsv" | "cpu";

export type EncodePreset =
  | "discord_10mb"
  | "discord_25mb"
  | "discord_50mb"
  | "lossless_trim";

export type AspectMode = "original" | "vertical916_crop" | "vertical916_blur";

export interface AppSettings {
  watchDirs: string[];
  exportDir: string;
  defaultPreset: string;
  autoCopyClipboard: boolean;
  minimizeToTray: boolean;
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
