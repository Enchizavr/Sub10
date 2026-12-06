import { Download, Loader2 } from "lucide-react";
import type { DownloadProgressPayload } from "../types";

interface FfmpegBannerProps {
  isDownloading: boolean;
  progress: DownloadProgressPayload | null;
  error: string | null;
  onInstall: () => void;
}

export function FfmpegBanner({
  isDownloading,
  progress,
  error,
  onInstall,
}: FfmpegBannerProps) {
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-[#11151f] border border-[#262f42] rounded-2xl p-6 text-center space-y-4 shadow-xl">
        <div className="w-12 h-12 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mx-auto">
          {isDownloading ? (
            <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
          ) : (
            <Download className="w-6 h-6 text-indigo-400" />
          )}
        </div>

        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-100">
            FFmpeg Engine Required
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Sub10 uses FFmpeg with GPU hardware acceleration (NVENC/AMF/QSV) to
            trim and shrink clips under 10 MB locally. Click below to download it
            once (~85 MB) into AppData.
          </p>
        </div>

        {isDownloading && (
          <div className="space-y-1.5 text-left">
            <div className="flex justify-between text-[11px] text-slate-300">
              <span>{progress?.status || "Downloading FFmpeg..."}</span>
              <span className="font-mono">{progress?.percent ?? 0}%</span>
            </div>
            <div className="h-2 bg-[#1a2030] rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all duration-150"
                style={{ width: `${progress?.percent ?? 5}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={onInstall}
          disabled={isDownloading}
          className="w-full h-10 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{isDownloading ? "Installing FFmpeg..." : "Download FFmpeg Now"}</span>
        </button>
      </div>
    </div>
  );
}
