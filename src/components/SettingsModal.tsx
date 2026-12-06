import { open } from "@tauri-apps/plugin-dialog";
import { FolderPlus, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { AppSettings, EncoderKind } from "../types";

interface SettingsModalProps {
  settings: AppSettings;
  detectedEncoders: EncoderKind[];
  onClose: () => void;
  onSave: (settings: AppSettings) => void;
}

export function SettingsModal({
  settings,
  detectedEncoders,
  onClose,
  onSave,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AppSettings>(() => ({
    ...settings,
    watchDirs: [...settings.watchDirs],
  }));

  const addWatchFolder = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string" && selected.trim()) {
      if (!draft.watchDirs.includes(selected)) {
        setDraft((d) => ({ ...d, watchDirs: [...d.watchDirs, selected] }));
      }
    }
  };

  const pickExportFolder = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string" && selected.trim()) {
      setDraft((d) => ({ ...d, exportDir: selected }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#11151f] border border-[#252e42] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-[#1f2636] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Sub10 Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* Watched folders */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-200">
                Watched Replay Folders
              </label>
              <button
                type="button"
                onClick={addWatchFolder}
                className="px-2.5 py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-300 flex items-center gap-1 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Add Folder
              </button>
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {draft.watchDirs.length === 0 ? (
                <div className="text-slate-500 italic py-2">
                  No folders watched yet. Add your OBS or ShadowPlay folder.
                </div>
              ) : (
                draft.watchDirs.map((dir) => (
                  <div
                    key={dir}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#161b28] border border-[#232b3d]"
                  >
                    <span className="truncate text-slate-300 font-mono text-[11px]">
                      {dir}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          watchDirs: d.watchDirs.filter((x) => x !== dir),
                        }))
                      }
                      className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Export folder */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-200 block">
              Export Output Folder
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft.exportDir}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, exportDir: e.target.value }))
                }
                className="flex-1 h-8 px-2.5 rounded-lg bg-[#161b28] border border-[#232b3d] text-slate-200 font-mono text-[11px] focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={pickExportFolder}
                className="h-8 px-3 rounded-lg bg-[#1a2030] hover:bg-[#232b40] border border-[#2a3347] text-slate-200 cursor-pointer"
              >
                Browse
              </button>
            </div>
          </div>

          {/* Hardware Encoder */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-200 block">
              Hardware Video Encoder
            </label>
            <select
              value={draft.preferredEncoder}
              onChange={(e) =>
                setDraft((d) => ({ ...d, preferredEncoder: e.target.value }))
              }
              className="w-full h-8 px-2.5 rounded-lg bg-[#161b28] border border-[#232b3d] text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="auto">Auto (Prefer GPU: NVENC / AMF / QSV)</option>
              {detectedEncoders.includes("nvenc") && (
                <option value="nvenc">NVIDIA NVENC (h264_nvenc)</option>
              )}
              {detectedEncoders.includes("amf") && (
                <option value="amf">AMD AMF (h264_amf)</option>
              )}
              {detectedEncoders.includes("qsv") && (
                <option value="qsv">Intel QuickSync (h264_qsv)</option>
              )}
              <option value="cpu">CPU Software (libx264)</option>
            </select>
          </div>

          {/* Global Hotkey */}
          <div className="space-y-1.5">
            <label className="font-semibold text-slate-200 block">
              Global Summon Hotkey
            </label>
            <input
              type="text"
              value={draft.globalHotkey}
              onChange={(e) =>
                setDraft((d) => ({ ...d, globalHotkey: e.target.value }))
              }
              placeholder="Ctrl+Shift+S"
              className="w-full h-8 px-2.5 rounded-lg bg-[#161b28] border border-[#232b3d] text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 pt-1">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">
                Auto-copy compressed file to clipboard (Ctrl+V in Discord)
              </span>
              <input
                type="checkbox"
                checked={draft.autoCopyClipboard}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    autoCopyClipboard: e.target.checked,
                  }))
                }
                className="accent-indigo-500 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">
                Minimize to system tray on window close
              </span>
              <input
                type="checkbox"
                checked={draft.minimizeToTray}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, minimizeToTray: e.target.checked }))
                }
                className="accent-indigo-500 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">
                Launch minimized to tray on Windows startup
              </span>
              <input
                type="checkbox"
                checked={draft.startWithWindows}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    startWithWindows: e.target.checked,
                  }))
                }
                className="accent-indigo-500 w-4 h-4"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#1f2636] bg-[#0d1018] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg bg-[#171c28] hover:bg-[#202738] text-slate-300 text-xs cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
