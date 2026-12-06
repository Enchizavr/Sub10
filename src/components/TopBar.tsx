import { ArrowUpCircle, Heart, RefreshCw, Settings, Zap } from "lucide-react";
import type { EncoderKind, SystemStatus, UpdateCheckResult } from "../types";

interface TopBarProps {
  status: SystemStatus | null;
  isRefreshing: boolean;
  updateInfo: UpdateCheckResult | null;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
}

const ENCODER_LABELS: Record<EncoderKind, string> = {
  nvenc: "NVENC GPU",
  amf: "AMF GPU",
  qsv: "QSV GPU",
  cpu: "CPU x264",
};

export function TopBar({
  status,
  isRefreshing,
  updateInfo,
  onRefresh,
  onOpenSettings,
  onOpenAbout,
}: TopBarProps) {
  const encoder = status?.activeEncoder ?? "cpu";
  const isHw = encoder !== "cpu";

  return (
    <header className="h-12 shrink-0 border-b border-[#1f2636] bg-[#0e1118] px-4 flex items-center justify-between select-none">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-sm shadow-indigo-500/30">
            <Zap className="w-4 h-4 text-white fill-white" />
          </div>
          <span className="font-bold tracking-tight text-slate-100 text-base">
            Sub<span className="text-indigo-400">10</span>
          </span>
        </div>

        <span className="text-xs px-2 py-0.5 rounded-full bg-[#181d29] border border-[#262f42] text-slate-400">
          v0.3
        </span>

        {status?.ffmpegReady && (
          <div
            className="flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full bg-[#121926] border border-[#222c40] text-slate-300"
            title={`Active hardware encoder: ${ENCODER_LABELS[encoder]}`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isHw ? "bg-emerald-400 shadow-sm shadow-emerald-400/60" : "bg-amber-400"
              }`}
            />
            <span className="font-medium">{ENCODER_LABELS[encoder]}</span>
          </div>
        )}

        {updateInfo?.hasUpdate && (
          <button
            type="button"
            onClick={onOpenAbout}
            className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 transition cursor-pointer"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
            <span>Update v{updateInfo.latestVersion}</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        {status?.settings.globalHotkey && (
          <span className="hidden md:inline-flex items-center text-[11px] text-slate-400 bg-[#141923] border border-[#1f2636] rounded-md px-2 py-1">
            Hotkey: <kbd className="ml-1 text-slate-200 font-mono">{status.settings.globalHotkey}</kbd>
          </span>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="h-8 px-2.5 rounded-lg bg-[#151a25] hover:bg-[#1c2333] border border-[#232b3d] text-slate-300 text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          title="Scan watched folders for new clips"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="h-8 px-2.5 rounded-lg bg-[#151a25] hover:bg-[#1c2333] border border-[#232b3d] text-slate-300 text-xs flex items-center gap-1.5 transition cursor-pointer"
          title="Settings"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          onClick={onOpenAbout}
          className="h-8 px-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-1.5 transition cursor-pointer"
          title="About & Support Sub10"
        >
          <Heart className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Support</span>
        </button>
      </div>
    </header>
  );
}
