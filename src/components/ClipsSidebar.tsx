import {
  ClipboardCopy,
  Clock,
  Film,
  FolderOpen,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { formatBytes, formatRelativeTime } from "../api";
import type { ClipEntry, ExportHistoryItem } from "../types";

interface ClipsSidebarProps {
  clips: ClipEntry[];
  history: ExportHistoryItem[];
  selectedPath: string | null;
  onSelectClip: (path: string) => void;
  onOpenFile: () => void;
  onCopyHistoryItem: (path: string) => void;
  onRevealHistoryItem: (path: string) => void;
  onRemoveHistoryItem: (id: string) => void;
  onClearHistory: () => void;
}

const ASPECT_BADGE: Record<string, string> = {
  original: "16:9",
  vertical916_crop: "9:16 Crop",
  vertical916_blur: "9:16 Blur",
};

export function ClipsSidebar({
  clips,
  history,
  selectedPath,
  onSelectClip,
  onOpenFile,
  onCopyHistoryItem,
  onRevealHistoryItem,
  onRemoveHistoryItem,
  onClearHistory,
}: ClipsSidebarProps) {
  const [tab, setTab] = useState<"clips" | "history">("clips");
  const [query, setQuery] = useState("");

  const filteredClips = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clips;
    return clips.filter(
      (c) =>
        c.fileName.toLowerCase().includes(q) ||
        c.folderName.toLowerCase().includes(q)
    );
  }, [clips, query]);

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        h.sourceName.toLowerCase().includes(q) ||
        h.encoderUsed.toLowerCase().includes(q) ||
        h.aspect.toLowerCase().includes(q)
    );
  }, [history, query]);

  return (
    <aside className="w-72 shrink-0 border-r border-[#1f2636] bg-[#0e1118] flex flex-col min-h-0">
      <div className="p-3 border-b border-[#1f2636] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center bg-[#141923] p-0.5 rounded-lg border border-[#232b3d] text-[11px]">
            <button
              type="button"
              onClick={() => setTab("clips")}
              className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                tab === "clips"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Clips ({clips.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("history")}
              className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer flex items-center gap-1 ${
                tab === "history"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>History ({history.length})</span>
            </button>
          </div>

          {tab === "clips" ? (
            <button
              type="button"
              onClick={onOpenFile}
              className="text-xs px-2 py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 flex items-center gap-1 transition cursor-pointer shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Open</span>
            </button>
          ) : (
            history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-[11px] px-2 py-1 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1 transition cursor-pointer shrink-0"
                title="Clear export history"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )
          )}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              tab === "clips" ? "Filter by clip or game..." : "Filter exports..."
            }
            className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#141923] border border-[#232b3d] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {tab === "clips" ? (
          filteredClips.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500 space-y-2">
              <Film className="w-7 h-7 mx-auto text-slate-600" />
              <p>No clips found in watched folders.</p>
              <p className="text-[11px] text-slate-600">
                Drop any video file onto the window or click Open.
              </p>
            </div>
          ) : (
            filteredClips.map((clip) => {
              const active = clip.path === selectedPath;
              const isHuge = clip.sizeBytes > 150 * 1024 * 1024;
              return (
                <button
                  key={clip.path}
                  type="button"
                  onClick={() => onSelectClip(clip.path)}
                  className={`w-full text-left p-2.5 rounded-lg border transition cursor-pointer ${
                    active
                      ? "bg-indigo-500/15 border-indigo-500/50 text-slate-100"
                      : "bg-[#12161f]/60 hover:bg-[#171c28] border-transparent hover:border-[#252e42] text-slate-300"
                  }`}
                >
                  <div
                    className="text-xs font-medium truncate"
                    title={clip.fileName}
                  >
                    {clip.fileName}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate max-w-[110px] px-1.5 py-0.5 rounded bg-[#181e2b] text-slate-400">
                      {clip.folderName}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={
                          isHuge
                            ? "text-amber-400 font-medium"
                            : "text-slate-400"
                        }
                      >
                        {formatBytes(clip.sizeBytes)}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span>{formatRelativeTime(clip.modifiedMs)}</span>
                    </div>
                  </div>
                </button>
              );
            })
          )
        ) : filteredHistory.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500 space-y-2">
            <Clock className="w-7 h-7 mx-auto text-slate-600" />
            <p>No exports yet.</p>
            <p className="text-[11px] text-slate-600">
              Compressed clips will appear here for quick re-copying.
            </p>
          </div>
        ) : (
          filteredHistory.map((item) => {
            const aspectLabel = ASPECT_BADGE[item.aspect] ?? item.aspect;
            return (
              <div
                key={item.id}
                className={`p-2.5 rounded-lg border bg-[#12161f]/80 border-[#1e2536] space-y-1.5 ${
                  item.exists ? "" : "opacity-55"
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div
                    className="text-xs font-medium text-slate-200 truncate"
                    title={item.outputPath}
                  >
                    {item.sourceName}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveHistoryItem(item.id)}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    title="Remove from history"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="text-emerald-400 font-semibold">
                    {formatBytes(item.sizeBytes)}
                  </span>
                  <span>
                    {item.encoderUsed} · {aspectLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-0.5 text-[11px]">
                  <span className="text-slate-500">
                    {item.exists
                      ? `${item.durationSecs.toFixed(1)}s · ${formatRelativeTime(
                          item.createdMs
                        )}`
                      : "Moved / Deleted"}
                  </span>

                  {item.exists && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onCopyHistoryItem(item.outputPath)}
                        className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 flex items-center gap-1 cursor-pointer"
                        title="Copy file to clipboard (Ctrl+V)"
                      >
                        <ClipboardCopy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRevealHistoryItem(item.outputPath)}
                        className="p-1 rounded bg-[#181e2c] hover:bg-[#222b40] border border-[#28324a] text-slate-300 cursor-pointer"
                        title="Show in Explorer"
                      >
                        <FolderOpen className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
