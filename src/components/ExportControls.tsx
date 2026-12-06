import {
  CheckCircle2,
  ClipboardCopy,
  Crop,
  FolderOpen,
  ListPlus,
  Monitor,
  PictureInPicture2,
  Play,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useState } from "react";
import { formatBytes } from "../api";
import {
  DEFAULT_VERTICAL_LAYOUT,
  type AspectMode,
  type AudioTrackInfo,
  type EncodePlan,
  type EncodePreset,
  type EncodeProgressEvent,
  type EncodeResult,
  type EncoderKind,
  type QueuedEncodeItem,
  type VerticalLayout,
} from "../types";

interface ExportControlsProps {
  audioTracks: AudioTrackInfo[];
  selectedAudio: number[];
  onToggleAudio: (audioIdx: number) => void;
  preset: EncodePreset;
  onChangePreset: (preset: EncodePreset) => void;
  customTargetMb: number;
  onChangeCustomTargetMb: (mb: number) => void;
  aspect: AspectMode;
  onChangeAspect: (aspect: AspectMode) => void;
  verticalLayout: VerticalLayout;
  onChangeVerticalLayout: (next: VerticalLayout) => void;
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
  queue: QueuedEncodeItem[];
  isRunningQueue: boolean;
  onAddToQueue: () => void;
  onRunQueue: () => void;
  onRemoveQueueItem: (id: string) => void;
  onClearQueue: () => void;
}

const PRESETS: { id: EncodePreset; label: string; sub: string }[] = [
  { id: "discord_10mb", label: "Discord <10 MB", sub: "Free" },
  { id: "discord_25mb", label: "25 MB", sub: "Basic" },
  { id: "discord_50mb", label: "50 MB", sub: "Nitro" },
  { id: "discord_100mb", label: "100 MB", sub: "Max" },
  { id: "custom", label: "Custom", sub: "MB" },
  { id: "lossless_trim", label: "Lossless", sub: "Copy" },
];

export function ExportControls({
  audioTracks,
  selectedAudio,
  onToggleAudio,
  preset,
  onChangePreset,
  customTargetMb,
  onChangeCustomTargetMb,
  aspect,
  onChangeAspect,
  verticalLayout,
  onChangeVerticalLayout,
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
  queue,
  isRunningQueue,
  onAddToQueue,
  onRunQueue,
  onRemoveQueueItem,
  onClearQueue,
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

  const isVertical = aspect === "vertical916_crop" || aspect === "vertical916_blur";

  return (
    <div className="shrink-0 bg-[#0e1118] border border-[#1f2636] rounded-xl p-3.5 space-y-2.5">
      {/* Row 1: Audio Mixer + Aspect Ratio */}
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

      {/* Optional 9:16 Dual-Box Layout Toolbar */}
      {isVertical && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#121722] border border-[#212a3d] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onChangeVerticalLayout({
                  ...verticalLayout,
                  overlayEnabled: !verticalLayout.overlayEnabled,
                })
              }
              className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 transition cursor-pointer ${
                verticalLayout.overlayEnabled
                  ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-200 font-medium"
                  : "bg-[#171d2b] border-[#263046] text-slate-300 hover:text-white"
              }`}
              title="Add a second draggable crop box for facecam or minimap"
            >
              <PictureInPicture2 className="w-3.5 h-3.5" />
              <span>
                {verticalLayout.overlayEnabled ? "Cam / Minimap: ON" : "+ Cam / Minimap"}
              </span>
            </button>

            {verticalLayout.overlayEnabled && (
              <>
                <div className="flex items-center bg-[#0d111a] p-0.5 rounded-md border border-[#232b3d]">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeVerticalLayout({
                        ...verticalLayout,
                        overlayPosition: "top",
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      verticalLayout.overlayPosition === "top"
                        ? "bg-emerald-600 text-white font-medium"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Top
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeVerticalLayout({
                        ...verticalLayout,
                        overlayPosition: "bottom",
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      verticalLayout.overlayPosition === "bottom"
                        ? "bg-emerald-600 text-white font-medium"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Bottom
                  </button>
                </div>

                <span className="text-[11px] text-slate-500 hidden sm:inline">
                  Snap:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeVerticalLayout({
                      ...verticalLayout,
                      overlayCrop: { x: 0.02, y: 0.68, w: 0.24, h: 0.28 },
                    })
                  }
                  className="px-2 py-0.5 rounded bg-[#181f2e] hover:bg-[#222b40] border border-[#28324a] text-[11px] text-slate-300 cursor-pointer"
                >
                  Facecam BL
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeVerticalLayout({
                      ...verticalLayout,
                      overlayCrop: { x: 0.02, y: 0.03, w: 0.22, h: 0.28 },
                    })
                  }
                  className="px-2 py-0.5 rounded bg-[#181f2e] hover:bg-[#222b40] border border-[#28324a] text-[11px] text-slate-300 cursor-pointer"
                >
                  Minimap TL
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeVerticalLayout({
                      ...verticalLayout,
                      overlayCrop: { x: 0.76, y: 0.68, w: 0.22, h: 0.28 },
                    })
                  }
                  className="px-2 py-0.5 rounded bg-[#181f2e] hover:bg-[#222b40] border border-[#28324a] text-[11px] text-slate-300 cursor-pointer"
                >
                  Minimap BR
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onChangeVerticalLayout({ ...DEFAULT_VERTICAL_LAYOUT })}
            className="px-2 py-1 rounded bg-[#171d2b] hover:bg-[#20283b] border border-[#263046] text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
            title="Reset crop boxes"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      )}

      {/* Row 2: Preset selector + Live Plan + Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChangePreset(p.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer flex items-center gap-1.5 ${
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

          {preset === "custom" && (
            <div className="flex items-center gap-1 bg-[#141923] border border-indigo-500/40 rounded-lg px-2 h-8">
              <input
                type="number"
                min={1}
                max={500}
                value={customTargetMb}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value);
                  if (Number.isFinite(val)) {
                    onChangeCustomTargetMb(Math.min(500, Math.max(1, val)));
                  }
                }}
                className="w-12 bg-transparent text-xs text-slate-100 font-mono focus:outline-none text-right"
              />
              <span className="text-[11px] text-slate-400">MB</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 ml-auto">
          {plan && (
            <div className="hidden xl:flex items-center gap-2 text-xs text-slate-300 bg-[#141923] border border-[#232b3d] px-3 py-1.5 rounded-lg">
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
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAddToQueue}
                disabled={isRunningQueue}
                className="h-9 px-3 rounded-lg bg-[#161c28] hover:bg-[#1e2638] border border-[#2a344b] text-slate-200 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                title="Add trimmed clip to batch export queue"
              >
                <ListPlus className="w-4 h-4 text-indigo-400" />
                <span>+ Queue</span>
              </button>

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
            </div>
          )}
        </div>
      </div>

      {/* Batch Queue Strip */}
      {queue.length > 0 && (
        <div className="rounded-lg bg-[#121722] border border-[#242e45] p-2.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-200">
              Batch Export Queue ({queue.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClearQueue}
                disabled={isRunningQueue}
                className="px-2 py-0.5 rounded bg-[#181f2e] hover:bg-[#212a3e] text-slate-400 hover:text-slate-200 text-[11px] cursor-pointer disabled:opacity-50"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={onRunQueue}
                disabled={
                  isRunningQueue ||
                  isEncoding ||
                  queue.every((q) => q.status === "done")
                }
                className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-white" />
                <span>
                  {isRunningQueue
                    ? "Running Queue..."
                    : `Run Queue (${
                        queue.filter((q) => q.status !== "done").length
                      })`}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-1 max-h-24 overflow-y-auto">
            {queue.map((item) => {
              const span = (
                item.request.endSecs - item.request.startSecs
              ).toFixed(1);
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#0d111a] border border-[#1d2538] text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-slate-200 truncate max-w-[180px]">
                      {item.sourceName}
                    </span>
                    <span className="text-slate-500 font-mono">{span}s</span>
                    <span className="text-slate-400">
                      {item.request.aspect === "original"
                        ? "16:9"
                        : item.request.aspect === "vertical916_crop"
                        ? "9:16 Crop"
                        : "9:16 Blur"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === "pending" && (
                      <span className="text-slate-400">Pending</span>
                    )}
                    {item.status === "encoding" && (
                      <span className="text-indigo-300 font-medium">
                        Encoding...
                      </span>
                    )}
                    {item.status === "done" && (
                      <span className="text-emerald-400 font-semibold">
                        Done ({formatBytes(item.outputSizeBytes ?? 0)})
                      </span>
                    )}
                    {item.status === "error" && (
                      <span className="text-rose-400" title={item.error}>
                        Failed
                      </span>
                    )}

                    {!isRunningQueue && (
                      <button
                        type="button"
                        onClick={() => onRemoveQueueItem(item.id)}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
