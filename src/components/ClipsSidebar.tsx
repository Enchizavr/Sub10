import { Film, FolderOpen, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { formatBytes, formatRelativeTime } from "../api";
import type { ClipEntry } from "../types";

interface ClipsSidebarProps {
  clips: ClipEntry[];
  selectedPath: string | null;
  onSelectClip: (path: string) => void;
  onOpenFile: () => void;
}

export function ClipsSidebar({
  clips,
  selectedPath,
  onSelectClip,
  onOpenFile,
}: ClipsSidebarProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clips;
    return clips.filter(
      (c) =>
        c.fileName.toLowerCase().includes(q) ||
        c.folderName.toLowerCase().includes(q)
    );
  }, [clips, query]);

  return (
    <aside className="w-72 shrink-0 border-r border-[#1f2636] bg-[#0e1118] flex flex-col min-h-0">
      <div className="p-3 border-b border-[#1f2636] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent Clips ({clips.length})
          </span>
          <button
            type="button"
            onClick={onOpenFile}
            className="text-xs px-2.5 py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 flex items-center gap-1 transition cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Open</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by clip or game..."
            className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#141923] border border-[#232b3d] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filtered.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500 space-y-2">
            <Film className="w-7 h-7 mx-auto text-slate-600" />
            <p>No clips found in watched folders.</p>
            <p className="text-[11px] text-slate-600">
              Drop any video file onto the window or click Open.
            </p>
          </div>
        ) : (
          filtered.map((clip) => {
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
                <div className="text-xs font-medium truncate" title={clip.fileName}>
                  {clip.fileName}
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="truncate max-w-[110px] px-1.5 py-0.5 rounded bg-[#181e2b] text-slate-400">
                    {clip.folderName}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={
                        isHuge ? "text-amber-400 font-medium" : "text-slate-400"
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
        )}
      </div>
    </aside>
  );
}
