import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Heart,
  RefreshCw,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import type {
  SystemStatus,
  UpdateCheckResult,
  UpdateDownloadProgress,
} from "../types";

interface AboutModalProps {
  status: SystemStatus | null;
  updateInfo: UpdateCheckResult | null;
  onUpdateInfo: (info: UpdateCheckResult) => void;
  onClose: () => void;
}

const GITHUB_URL = "https://github.com/Enchizavr/Sub10";
const DONATION_URL = "https://www.donationalerts.com/r/enchizavr";

export function AboutModal({
  status,
  updateInfo,
  onUpdateInfo,
  onClose,
}: AboutModalProps) {
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] =
    useState<UpdateDownloadProgress | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<UpdateDownloadProgress>("update-download-progress", (e) => {
      setInstallProgress(e.payload);
    }).then((u) => {
      unlisten = u;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleCheckUpdates = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const res = await api.checkForUpdates();
      onUpdateInfo(res);
    } catch (err) {
      setCheckError(String(err));
    } finally {
      setChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.installerUrl || installing) return;
    setInstalling(true);
    setCheckError(null);
    try {
      await api.installUpdate(updateInfo.installerUrl);
    } catch (err) {
      setCheckError(String(err));
      setInstalling(false);
    }
  };

  const openExternal = (url: string) => {
    openUrl(url).catch(() => {
      window.open(url, "_blank", "noopener,noreferrer");
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#11151f] border border-[#252e42] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-3.5 border-b border-[#1f2636] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center">
              <Zap className="w-3.5 h-3.5 text-white fill-white" />
            </div>
            <h2 className="text-sm font-semibold text-slate-100">
              About Sub10 v0.3.0
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-300 leading-relaxed">
            Open-source gaming clip trimmer &amp; sub-10 MB Discord compressor.
            No login, no watermarks, GPU-accelerated with FFmpeg, and copies
            finished clips directly to your clipboard for{" "}
            <kbd className="px-1.5 py-0.5 rounded bg-[#181e2b] text-slate-200 font-mono">
              Ctrl+V
            </kbd>
            .
          </p>

          {/* System info summary */}
          <div className="rounded-xl bg-[#151a26] border border-[#222a3d] p-3 space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">Detected Encoders</span>
              <span className="text-slate-200 font-mono">
                {status?.detectedEncoders.join(", ").toUpperCase() || "CPU"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">FFmpeg Status</span>
              <span
                className={
                  status?.ffmpegReady ? "text-emerald-400" : "text-amber-400"
                }
              >
                {status?.ffmpegReady ? "Ready" : "Not Installed"}
              </span>
            </div>
          </div>

          {/* Update checker & 1-click installer */}
          <div className="rounded-xl bg-[#151a26] border border-[#222a3d] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Updates</span>
              <button
                type="button"
                onClick={handleCheckUpdates}
                disabled={checking || installing}
                className="px-2.5 py-1 rounded-md bg-[#1d2436] hover:bg-[#252e45] border border-[#2d3752] text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${checking ? "animate-spin" : ""}`}
                />
                <span>{checking ? "Checking..." : "Check for Updates"}</span>
              </button>
            </div>

            {checkError && (
              <div className="text-[11px] text-rose-300">{checkError}</div>
            )}

            {updateInfo && !checkError && (
              <div className="space-y-2 text-[11px]">
                {updateInfo.hasUpdate ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-300 font-medium">
                        New version v{updateInfo.latestVersion} is available!
                      </span>
                      <button
                        type="button"
                        onClick={() => openExternal(updateInfo.releaseUrl)}
                        className="text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
                      >
                        Release Notes <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    {installing ? (
                      <div className="space-y-1">
                        <div className="flex justify-between text-emerald-200">
                          <span>
                            {installProgress?.status || "Downloading..."}
                          </span>
                          <span className="font-mono">
                            {installProgress?.percent ?? 0}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-[#1e2638] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 transition-all duration-150"
                            style={{ width: `${installProgress?.percent ?? 5}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      updateInfo.installerUrl && (
                        <button
                          type="button"
                          onClick={handleInstallUpdate}
                          className="w-full h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            Download &amp; Install v{updateInfo.latestVersion}
                          </span>
                        </button>
                      )
                    )}
                  </>
                ) : (
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    You are on the latest version (v{updateInfo.currentVersion})
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Links & Donation */}
          <div className="grid grid-cols-1 gap-2 pt-1">
            <button
              type="button"
              onClick={() => openExternal(DONATION_URL)}
              className="h-9 px-4 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-semibold flex items-center justify-center gap-2 shadow-md shadow-orange-500/20 transition cursor-pointer"
            >
              <Heart className="w-4 h-4 fill-slate-950" />
              <span>Support on DonationAlerts</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => openExternal(GITHUB_URL)}
              className="h-9 px-4 rounded-lg bg-[#181e2c] hover:bg-[#20283a] border border-[#28324a] text-slate-200 font-medium flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <span>Star Sub10 on GitHub</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
