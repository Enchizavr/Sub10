import { Pause, Play, Upload, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatTimecode } from "../api";
import type {
  AspectMode,
  ClipMetadata,
  NormalizedRect,
  VerticalLayout,
} from "../types";

interface VideoStageProps {
  metadata: ClipMetadata | null;
  previewUrl: string | null;
  posterUrl?: string;
  isProxy: boolean;
  isLoading: boolean;
  trimStart: number;
  trimEnd: number;
  currentTime: number;
  isPlaying: boolean;
  aspect: AspectMode;
  verticalLayout: VerticalLayout;
  onChangeVerticalLayout: (next: VerticalLayout) => void;
  isDraggingFile: boolean;
  onTimeUpdate: (time: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onRequestProxy: () => void;
  onOpenFile: () => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}

type BoxId = "mainCrop" | "overlayCrop";
type HandleKind = "move" | "nw" | "ne" | "sw" | "se";

interface DragState {
  box: BoxId;
  handle: HandleKind;
  startX: number;
  startY: number;
  initial: NormalizedRect;
}

const MIN_BOX_SIZE = 0.1;

function clampRectUpdate(
  initial: NormalizedRect,
  handle: HandleKind,
  dx: number,
  dy: number
): NormalizedRect {
  let { x, y, w, h } = initial;

  if (handle === "move") {
    x = Math.min(1 - w, Math.max(0, x + dx));
    y = Math.min(1 - h, Math.max(0, y + dy));
    return { x, y, w, h };
  }

  let left = x;
  let top = y;
  let right = x + w;
  let bottom = y + h;

  if (handle === "nw" || handle === "sw") {
    left = Math.min(right - MIN_BOX_SIZE, Math.max(0, left + dx));
  }
  if (handle === "ne" || handle === "se") {
    right = Math.max(left + MIN_BOX_SIZE, Math.min(1, right + dx));
  }
  if (handle === "nw" || handle === "ne") {
    top = Math.min(bottom - MIN_BOX_SIZE, Math.max(0, top + dy));
  }
  if (handle === "sw" || handle === "se") {
    bottom = Math.max(top + MIN_BOX_SIZE, Math.min(1, bottom + dy));
  }

  return {
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
  };
}

export function VideoStage({
  metadata,
  previewUrl,
  posterUrl,
  isProxy,
  isLoading,
  trimStart,
  trimEnd,
  currentTime,
  isPlaying,
  aspect,
  verticalLayout,
  onChangeVerticalLayout,
  isDraggingFile,
  onTimeUpdate,
  onPlayingChange,
  onRequestProxy,
  onOpenFile,
  videoRef,
}: VideoStageProps) {
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const proxyRequestedRef = useRef<string | null>(null);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const [wrapSize, setWrapSize] = useState({ w: 0, h: 0 });
  const [dragState, setDragState] = useState<DragState | null>(null);

  useEffect(() => {
    proxyRequestedRef.current = null;
  }, [metadata?.path]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.volume = volume;
    vid.muted = muted;
  }, [volume, muted, videoRef, previewUrl]);

  // Measure available video stage container so the overlay box aligns 1:1 with actual video pixels
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    const update = () => {
      setWrapSize({ w: el.clientWidth, h: el.clientHeight });
    };
    update();
    const raf = requestAnimationFrame(update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [metadata?.path, previewUrl]);

  const videoAspect =
    metadata && metadata.width > 0 && metadata.height > 0
      ? metadata.width / metadata.height
      : 16 / 9;

  let fitW = wrapSize.w;
  let fitH = wrapSize.h;
  if (wrapSize.w > 0 && wrapSize.h > 0) {
    if (wrapSize.w / wrapSize.h > videoAspect) {
      fitH = wrapSize.h;
      fitW = Math.round(fitH * videoAspect);
    } else {
      fitW = wrapSize.w;
      fitH = Math.round(fitW / videoAspect);
    }
  }

  useEffect(() => {
    if (!dragState || fitW <= 0 || fitH <= 0) return;

    const onMove = (e: MouseEvent) => {
      const dx = (e.clientX - dragState.startX) / fitW;
      const dy = (e.clientY - dragState.startY) / fitH;
      const updated = clampRectUpdate(dragState.initial, dragState.handle, dx, dy);
      onChangeVerticalLayout({
        ...verticalLayout,
        [dragState.box]: updated,
      });
    };

    const onUp = () => setDragState(null);

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragState, fitW, fitH, verticalLayout, onChangeVerticalLayout]);

  const togglePlay = () => {
    if (dragState) return;
    const vid = videoRef.current;
    if (!vid || !previewUrl) return;
    if (vid.paused) {
      if (vid.currentTime < trimStart || vid.currentTime >= trimEnd - 0.05) {
        vid.currentTime = trimStart;
      }
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const startDrag = (
    e: React.MouseEvent,
    box: BoxId,
    handle: HandleKind
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setDragState({
      box,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initial: verticalLayout[box],
    });
  };

  const renderInteractiveBox = (
    box: BoxId,
    rect: NormalizedRect,
    label: string,
    accent: "indigo" | "emerald"
  ) => {
    const borderCls =
      accent === "indigo"
        ? "border-indigo-400 bg-indigo-500/10"
        : "border-emerald-400 bg-emerald-500/15";
    const badgeCls =
      accent === "indigo" ? "bg-indigo-600" : "bg-emerald-600";
    const handleCls =
      accent === "indigo"
        ? "bg-indigo-400 border-slate-950"
        : "bg-emerald-400 border-slate-950";

    const corners: { kind: HandleKind; pos: string; cursor: string }[] = [
      { kind: "nw", pos: "-top-1.5 -left-1.5", cursor: "cursor-nwse-resize" },
      { kind: "ne", pos: "-top-1.5 -right-1.5", cursor: "cursor-nesw-resize" },
      { kind: "sw", pos: "-bottom-1.5 -left-1.5", cursor: "cursor-nesw-resize" },
      { kind: "se", pos: "-bottom-1.5 -right-1.5", cursor: "cursor-nwse-resize" },
    ];

    return (
      <div
        onMouseDown={(e) => startDrag(e, box, "move")}
        onClick={(e) => e.stopPropagation()}
        style={{
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.w * 100}%`,
          height: `${rect.h * 100}%`,
        }}
        className={`absolute border-2 rounded-md cursor-move select-none z-20 transition-colors ${borderCls}`}
        title="Drag to move or pull corners to resize"
      >
        <div
          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider text-white shadow pointer-events-none ${badgeCls}`}
        >
          {label}
        </div>

        {corners.map((c) => (
          <div
            key={c.kind}
            onMouseDown={(e) => startDrag(e, box, c.kind)}
            className={`absolute w-3 h-3 rounded-full border-2 shadow ${c.pos} ${c.cursor} ${handleCls}`}
          />
        ))}
      </div>
    );
  };

  const mainCrop = verticalLayout.mainCrop;

  return (
    <div className="relative flex-1 min-h-0 bg-[#07090d] rounded-xl border border-[#1f2636] overflow-hidden flex flex-col">
      {isDraggingFile && (
        <div className="absolute inset-0 z-30 bg-indigo-950/80 backdrop-blur-sm border-2 border-dashed border-indigo-400 rounded-xl flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-10 h-10 text-indigo-300" />
          <p className="text-sm font-semibold text-indigo-100">
            Drop clip here to trim &amp; compress
          </p>
        </div>
      )}

      {!metadata || !previewUrl ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center select-none">
          <div className="w-14 h-14 rounded-2xl bg-[#131824] border border-[#232b3d] flex items-center justify-center mb-4">
            <Upload className="w-6 h-6 text-indigo-400" />
          </div>
          <h2 className="text-base font-semibold text-slate-200">
            {isLoading
              ? "Preparing clip preview..."
              : "Pick a clip from the left or drop a video"}
          </h2>
          <p className="text-xs text-slate-400 mt-1.5 max-w-sm">
            Supports MP4, MKV, MOV, WebM from OBS Replay Buffer, NVIDIA
            ShadowPlay, AMD ReLive, and Steam.
          </p>
          {!isLoading && (
            <button
              type="button"
              onClick={onOpenFile}
              className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
            >
              Browse Video File
            </button>
          )}
        </div>
      ) : (
        <>
          <div
            ref={stageWrapRef}
            className="relative flex-1 min-h-0 flex items-center justify-center bg-black cursor-pointer group overflow-hidden"
            onClick={togglePlay}
          >
            <div
              className="relative flex items-center justify-center"
              style={
                fitW > 0 && fitH > 0
                  ? { width: `${fitW}px`, height: `${fitH}px` }
                  : { width: "100%", height: "100%" }
              }
            >
              <video
                ref={videoRef}
                key={previewUrl}
                src={previewUrl}
                poster={posterUrl}
                className="w-full h-full object-contain"
                playsInline
                onPlay={() => onPlayingChange(true)}
                onPause={() => onPlayingChange(false)}
                onTimeUpdate={(e) => {
                  const vid = e.currentTarget;
                  if (vid.currentTime >= trimEnd && !vid.paused) {
                    vid.currentTime = trimStart;
                  }
                  onTimeUpdate(vid.currentTime);
                }}
                onError={() => {
                  if (
                    metadata &&
                    !isProxy &&
                    proxyRequestedRef.current !== metadata.path
                  ) {
                    proxyRequestedRef.current = metadata.path;
                    onRequestProxy();
                  }
                }}
              />

              {/* Subtle darkened scrim outside Box 1 when 9:16 Crop is active */}
              {aspect === "vertical916_crop" && (
                <div className="absolute inset-0 pointer-events-none z-10">
                  <div
                    className="absolute inset-y-0 left-0 bg-black/55"
                    style={{ width: `${mainCrop.x * 100}%` }}
                  />
                  <div
                    className="absolute inset-y-0 right-0 bg-black/55"
                    style={{
                      width: `${Math.max(0, (1 - mainCrop.x - mainCrop.w) * 100)}%`,
                    }}
                  />
                  <div
                    className="absolute top-0 bg-black/55"
                    style={{
                      left: `${mainCrop.x * 100}%`,
                      width: `${mainCrop.w * 100}%`,
                      height: `${mainCrop.y * 100}%`,
                    }}
                  />
                  <div
                    className="absolute bottom-0 bg-black/55"
                    style={{
                      left: `${mainCrop.x * 100}%`,
                      width: `${mainCrop.w * 100}%`,
                      height: `${Math.max(0, (1 - mainCrop.y - mainCrop.h) * 100)}%`,
                    }}
                  />
                </div>
              )}

              {/* Box 1: Gameplay Crop */}
              {aspect === "vertical916_crop" &&
                renderInteractiveBox("mainCrop", mainCrop, "Gameplay", "indigo")}

              {/* Box 2: Cam / Minimap Overlay (in both Crop & Blur 9:16 modes) */}
              {(aspect === "vertical916_crop" ||
                aspect === "vertical916_blur") &&
                verticalLayout.overlayEnabled &&
                renderInteractiveBox(
                  "overlayCrop",
                  verticalLayout.overlayCrop,
                  `Cam / Minimap · ${
                    verticalLayout.overlayPosition === "top" ? "Top" : "Bottom"
                  }`,
                  "emerald"
                )}

              {aspect === "vertical916_blur" && (
                <div className="absolute top-3 right-3 pointer-events-none z-20">
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-600/90 border border-indigo-400/40 text-white shadow">
                    9:16 Blurred Background
                  </span>
                </div>
              )}
            </div>

            {/* Center play/pause badge on hover or when paused */}
            <div
              className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity z-10 ${
                aspect !== "original"
                  ? "opacity-0"
                  : isPlaying
                  ? "opacity-0 group-hover:opacity-100"
                  : "opacity-100"
              }`}
            >
              <div className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white">
                {isPlaying ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 translate-x-0.5" />
                )}
              </div>
            </div>

            {isLoading && (
              <div className="absolute inset-0 z-30 bg-black/70 flex items-center justify-center text-xs text-slate-200">
                Preparing preview...
              </div>
            )}
          </div>

          {/* Mini playback bar */}
          <div className="h-10 shrink-0 px-3 border-t border-[#1f2636] bg-[#0e1118] flex items-center justify-between text-xs select-none">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={togglePlay}
                className="w-7 h-7 rounded-md bg-[#171c28] hover:bg-[#202738] flex items-center justify-center text-slate-200 cursor-pointer"
                title="Play / Pause (Space)"
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5 translate-x-0.5" />
                )}
              </button>

              <span className="font-mono text-slate-200">
                {formatTimecode(currentTime)}{" "}
                <span className="text-slate-500">
                  / {formatTimecode(metadata.durationSecs)}
                </span>
              </span>

              <span className="hidden sm:inline-block text-[11px] text-slate-400">
                {metadata.width}×{metadata.height} · {Math.round(metadata.fps)}fps ·{" "}
                {metadata.videoCodec.toUpperCase()}
                {isProxy ? " (Proxy)" : ""}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setVolume(val);
                  if (val > 0 && muted) setMuted(false);
                }}
                className="sub10-range w-20"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
