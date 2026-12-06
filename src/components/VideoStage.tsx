import { Pause, Play, Upload, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatTimecode } from "../api";
import type { AspectMode, ClipMetadata } from "../types";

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
  isDraggingFile: boolean;
  onTimeUpdate: (time: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onRequestProxy: () => void;
  onOpenFile: () => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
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

  useEffect(() => {
    proxyRequestedRef.current = null;
  }, [metadata?.path]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.volume = volume;
    vid.muted = muted;
  }, [volume, muted, videoRef, previewUrl]);

  const togglePlay = () => {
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
            {isLoading ? "Preparing clip preview..." : "Pick a clip from the left or drop a video"}
          </h2>
          <p className="text-xs text-slate-400 mt-1.5 max-w-sm">
            Supports MP4, MKV, MOV, WebM from OBS Replay Buffer, NVIDIA ShadowPlay, AMD ReLive, and Steam.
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
            className="relative flex-1 min-h-0 flex items-center justify-center bg-black cursor-pointer group"
            onClick={togglePlay}
          >
            <video
              ref={videoRef}
              key={previewUrl}
              src={previewUrl}
              poster={posterUrl}
              className="max-w-full max-h-full object-contain"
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

            {/* 9:16 crop / blur preview indicators */}
            {aspect === "vertical916_crop" && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden">
                <div className="h-[88%] aspect-[9/16] border-2 border-indigo-400/90 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.6)] flex items-end justify-center pb-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-600/90 text-white">
                    9:16 Center Crop
                  </span>
                </div>
              </div>
            )}

            {aspect === "vertical916_blur" && (
              <div className="absolute top-3 right-3 pointer-events-none">
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-600/90 border border-indigo-400/40 text-white shadow">
                  9:16 Blurred Background
                </span>
              </div>
            )}

            {/* Center play/pause badge on hover or when paused */}
            <div
              className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity ${
                isPlaying ? "opacity-0 group-hover:opacity-100" : "opacity-100"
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
              <div className="absolute inset-0 bg-black/70 flex items-center justify-center text-xs text-slate-200">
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
