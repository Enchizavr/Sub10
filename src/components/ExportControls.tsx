import {
  CheckCircle2,
  ClipboardCopy,
  Crop,
  FolderOpen,
  Monitor,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useState } from "react";
import { formatBytes } from "../api";
import type {
  AspectMode,
  AudioTrackInfo,
  EncodePlan,
  EncodePreset,
  EncodeProgressEvent,
  EncodeResult,
  EncoderKind,
} from "../types";

interface ExportControlsProps {
  audioTracks: AudioTrackInfo[];
  selectedAudio: number[];
  onToggleAudio: (audioIdx: number) => void;
  preset: EncodePreset;
  onChangePreset: (preset: EncodePreset) => void;
  aspect: AspectMode;
  onChangeAspect: (aspect: AspectMode) => void;
  plan: EncodePlan | null;
  activeEncoder: EncoderKind;
  isEncoding: boolean;
  progress: EncodeProgressEvent | null;
  result: EncodeResult | null;
  sourceSizeBytes: number;
  onStartEncode: () => void;
  onCancelEncode: () => void;
  onCopyAgain: (path: string) => void;
  onRevealOutput: (path: string) => void;
  onTrashOriginal: () => void;
}

const PRESETS: { id: EncodePreset; label: string; sub: string }[] = [
  { id: "discord_10mb", label: "Discord <10 MB", sub: "No Nitro" },
  { id: "discord_25mb", label: "25 MB", sub: "Nitro Basic" },
  { id: "discord_50mb", label: "50 MB", sub: "Nitro" },
  { id: "lossless_trim", label: "Lossless", sub: "Stream Copy" },
];

export function ExportControls({
  audioTracks,
  selectedAudio,
  onToggleAudio,
  preset,
  onChangePreset,
  aspect,
  onChangeAspect,
  plan,
  activeEncoder,
  isEncoding,
  progress,
  result,
  sourceSizeBytes,
  onStartEncode,
  onCancelEncode,
  onCopyAgain,
  onRevealOutput,
  onTrashOriginal,
}: ExportControlsProps) {
  const [confirmTrash, setConfirmTrash] = useState(false);

  const encLabel =
    activeEncoder === "nvenc"
      ? "NVENC"
      : activeEncoder === "amf"
      ? "AMF"
      : activeEncoder === "qsv"
      ? "QSV"
      : "x264";

  return (
    <div className="shrink-0 bg-[#0e1118] border border-[#1f2636] rounded-xl p-3.5 space-y-3">
      {/* Row 1: Audio Mixer + Presets + Aspect */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Multi-track OBS audio mixer */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mr-1 flex items-center gap-1">
            <Volume2 className="w-3.5 h-3.5" />
            Audio
          </span>
          {audioTracks.length === 0 ? (
            <span className="text-xs text-slate-500">No audio stream</span>
          ) : (
            audioTracks.map((track) => {
              const checked = selectedAudio.includes(track.audioIndex);
              const label =
                track.title ||
                (track.audioIndex === 0
                  ? "Track 1 (Game)"
                  : track.audioIndex === 1
                  ? "Track 2 (Mic)"
                  : `Track ${track.audioIndex + 1}`);
              return (
                <button
                  key={track.audioIndex}
                  type="button"
                  onClick={() => onToggleAudio(track.audioIndex)}
                  className={`px-2.5 py-1 rounded-md text-xs border transition cursor-pointer ${
                    checked
                      ? "bg-indigo-500/20 border-indigo-500/50 text-indigo-200 font-medium"
                      : "bg-[#141923] border-[#232b3d] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              );
            })
          )}
        </div>

        {/* Aspect ratio switcher */}
        <div className="flex items-center gap-1 bg-[#141923] p-0.5 rounded-lg border border-[#232b3d]">
          <button
            type="button"
            onClick={() => onChangeAspect("original")}
            className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1.5 transition cursor-pointer ${
              aspect === "original"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>16:9</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeAspect("vertical916_crop")}
            title="Crop left/right edges to full-screen 9:16"
            className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1.5 transition cursor-pointer ${
              aspect === "vertical916_crop"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>9:16 Crop</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeAspect("vertical916_blur")}
            title="Full 16:9 frame over blurred 9:16 background"
            className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1.5 transition cursor-pointer ${
              aspect === "vertical916_blur"
                ? "bg-indigo-600 text-white font-medium"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>9:16 Blur</span>
          </button>
        </div>
      </div>

      {/* Row 2: Preset selector + Live Plan + Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChangePreset(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs border transition cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? "bg-indigo-500/20 border-indigo-400 text-slate-100 font-semibold"
                    : "bg-[#141923] border-[#232b3d] text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>{p.label}</span>
                <span className="text-[10px] text-slate-500">{p.sub}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 ml-auto">
          {plan && (
            <div className="hidden lg:flex items-center gap-2 text-xs text-slate-300 bg-[#141923] border border-[#232b3d] px-3 py-1.5 rounded-lg">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              {plan.isLossless && aspect === "original" ? (
                <span>Direct Stream Copy · Original Quality</span>
              ) : (
                <span>
                  {plan.targetWidth}×{plan.targetHeight} · {plan.targetFps}fps ·{" "}
                  {(plan.videoKbps / 1000).toFixed(1)} Mbps · {encLabel} ·{" "}
                  <strong className="text-emerald-400">{plan.qualityLabel}</strong>
                </span>
              )}
            </div>
          )}

          {isEncoding ? (
            <div className="flex items-center gap-2">
              <div className="w-48 h-9 rounded-lg bg-[#141923] border border-indigo-500/40 px-3 flex flex-col justify-center">
                <div className="flex items-center justify-between text-[11px] text-indigo-200 mb-1">
                  <span>
                    {progress?.attempt === 2 ? "Size-guard pass..." : "Encoding..."}{" "}
                    {progress?.percent ?? 0}%
                  </span>
                  <span className="font-mono text-slate-400">
                    {progress?.speed || ""}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#1f2636] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 transition-all duration-150"
                    style={{ width: `${progress?.percent ?? 5}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={onCancelEncode}
                className="h-9 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmTrash(false);
                onStartEncode();
              }}
              className="h-9 px-4 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-semibold shadow-md shadow-indigo-600/25 flex items-center gap-2 transition cursor-pointer"
            >
              <ClipboardCopy className="w-4 h-4" />
              <span>
                {preset === "discord_10mb"
                  ? "Compress & Copy for Discord"
                  : preset === "lossless_trim"
                  ? "Trim & Copy Clip"
                  : "Compress & Copy Clip"}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Post-encode Success Banner */}
      {result && !isEncoding && (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <span className="font-semibold">
                {formatBytes(result.sizeBytes)}
              </span>{" "}
              ready in {(result.durationMs / 1000).toFixed(1)}s ({result.encoderUsed}
              {result.retried ? ", size-adjusted" : ""})
              {result.copiedToClipboard && (
                <span className="ml-2 text-emerald-300 font-medium">
                  — Copied to clipboard! Press Ctrl+V in Discord
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onCopyAgain(result.outputPath)}
              className="px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 flex items-center gap-1 cursor-pointer"
            >
              <ClipboardCopy className="w-3 h-3" />
              Copy Again
            </button>
            <button
              type="button"
              onClick={() => onRevealOutput(result.outputPath)}
              className="px-2.5 py-1 rounded-md bg-[#161c28] hover:bg-[#1e2636] text-slate-200 border border-[#2a3347] flex items-center gap-1 cursor-pointer"
            >
              <FolderOpen className="w-3 h-3" />
              Show File
            </button>
            {!confirmTrash ? (
              <button
                type="button"
                onClick={() => setConfirmTrash(true)}
                className="px-2.5 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 flex items-center gap-1 cursor-pointer"
                title="Move bloated source recording to Recycle Bin"
              >
                <Trash2 className="w-3 h-3" />
                Trash Original ({formatBytes(sourceSizeBytes)})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConfirmTrash(false);
                  onTrashOriginal();
                }}
                className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1 cursor-pointer"
              >
                Confirm Recycle Bin?
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
