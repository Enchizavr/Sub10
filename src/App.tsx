import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { AboutModal } from "./components/AboutModal";
import { ClipsSidebar } from "./components/ClipsSidebar";
import { ExportControls } from "./components/ExportControls";
import { FfmpegBanner } from "./components/FfmpegBanner";
import { SettingsModal } from "./components/SettingsModal";
import { TopBar } from "./components/TopBar";
import { TrimTimeline } from "./components/TrimTimeline";
import { VideoStage } from "./components/VideoStage";
import {
  DEFAULT_VERTICAL_LAYOUT,
  type AppSettings,
  type AspectMode,
  type ClipEntry,
  type ClipMetadata,
  type DownloadProgressPayload,
  type EncodePlan,
  type EncodePreset,
  type EncodeProgressEvent,
  type EncodeResult,
  type ExportHistoryItem,
  type QueuedEncodeItem,
  type SystemStatus,
  type UpdateCheckResult,
  type VerticalLayout,
} from "./types";

export function App() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [clips, setClips] = useState<ClipEntry[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<ClipMetadata | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isProxy, setIsProxy] = useState(false);
  const [isLoadingClip, setIsLoadingClip] = useState(false);
  const [thumbnails, setThumbnails] = useState<string[]>([]);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [selectedAudio, setSelectedAudio] = useState<number[]>([0]);
  const [preset, setPreset] = useState<EncodePreset>("discord_10mb");
  const [customTargetMb, setCustomTargetMb] = useState<number>(15);
  const [aspect, setAspect] = useState<AspectMode>("original");
  const [verticalLayout, setVerticalLayout] = useState<VerticalLayout>(() => ({
    ...DEFAULT_VERTICAL_LAYOUT,
  }));
  const [encodePlan, setEncodePlan] = useState<EncodePlan | null>(null);

  const [isEncoding, setIsEncoding] = useState(false);
  const [encodeProgress, setEncodeProgress] =
    useState<EncodeProgressEvent | null>(null);
  const [encodeResult, setEncodeResult] = useState<EncodeResult | null>(null);

  const [isDownloadingFfmpeg, setIsDownloadingFfmpeg] = useState(false);
  const [ffmpegDownloadProgress, setFfmpegDownloadProgress] =
    useState<DownloadProgressPayload | null>(null);
  const [ffmpegDownloadError, setFfmpegDownloadError] = useState<string | null>(
    null
  );

  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [history, setHistory] = useState<ExportHistoryItem[]>([]);
  const [queue, setQueue] = useState<QueuedEncodeItem[]>([]);
  const [isRunningQueue, setIsRunningQueue] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const showError = useCallback((msg: string) => {
    setErrorToast(msg);
    setTimeout(() => {
      setErrorToast((curr) => (curr === msg ? null : curr));
    }, 5500);
  }, []);

  const refreshClips = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const list = await api.listClips();
      setClips(list);
      return list;
    } catch (err) {
      showError(String(err));
      return [];
    } finally {
      setIsRefreshing(false);
    }
  }, [showError]);

  const selectAndLoadClip = useCallback(
    async (path: string) => {
      setSelectedPath(path);
      setEncodeResult(null);
      setIsLoadingClip(true);
      setThumbnails([]);

      try {
        const loaded = await api.loadClip(path);
        setMetadata(loaded.metadata);
        setPreviewUrl(loaded.previewUrl);
        setIsProxy(loaded.isProxy);
        setTrimStart(0);
        setTrimEnd(loaded.metadata.durationSecs);
        setCurrentTime(0);
        setSelectedAudio(
          loaded.metadata.audioTracks.map((t) => t.audioIndex)
        );

        api
          .getClipThumbnails(path, loaded.metadata.durationSecs, 10)
          .then(setThumbnails)
          .catch(() => {});
      } catch (err) {
        showError(`Failed to load clip: ${err}`);
      } finally {
        setIsLoadingClip(false);
      }
    },
    [showError]
  );

  // Initial bootstrap
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const st = await api.getSystemStatus();
        if (!mounted) return;
        setStatus(st);
        const list = await refreshClips();
        if (mounted && st.ffmpegReady && list.length > 0) {
          selectAndLoadClip(list[0].path);
        }
        api
          .getExportHistory()
          .then((h) => {
            if (mounted) setHistory(h);
          })
          .catch(() => {});
        api
          .checkForUpdates()
          .then((info) => {
            if (mounted) setUpdateInfo(info);
          })
          .catch(() => {});
      } catch (err) {
        if (mounted) showError(String(err));
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshClips, selectAndLoadClip, showError]);

  // Event listeners: watcher, encode progress, ffmpeg download, global hotkey, drag & drop
  useEffect(() => {
    const unlisteners: Array<() => void> = [];

    listen("clips-updated", () => {
      refreshClips();
    }).then((u) => unlisteners.push(u));

    listen("history-updated", () => {
      api
        .getExportHistory()
        .then(setHistory)
        .catch(() => {});
    }).then((u) => unlisteners.push(u));

    listen("focus-latest-clip", async () => {
      const list = await refreshClips();
      if (list.length > 0) {
        selectAndLoadClip(list[0].path);
      }
    }).then((u) => unlisteners.push(u));

    listen<EncodeProgressEvent>("encode-progress", (e) => {
      setEncodeProgress(e.payload);
    }).then((u) => unlisteners.push(u));

    listen<DownloadProgressPayload>("ffmpeg-download-progress", (e) => {
      setFfmpegDownloadProgress(e.payload);
    }).then((u) => unlisteners.push(u));

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setIsDraggingFile(true);
        } else if (event.payload.type === "drop") {
          setIsDraggingFile(false);
          const dropped = event.payload.paths?.[0];
          if (dropped) {
            selectAndLoadClip(dropped);
          }
        } else {
          setIsDraggingFile(false);
        }
      })
      .then((u) => unlisteners.push(u));

    return () => {
      unlisteners.forEach((u) => u());
    };
  }, [refreshClips, selectAndLoadClip]);

  // Recompute live encode plan whenever trim, preset, aspect, or audio changes
  useEffect(() => {
    if (!metadata) {
      setEncodePlan(null);
      return;
    }
    const dur = Math.max(0.25, trimEnd - trimStart);
    api
      .previewEncodePlan({
        durationSecs: dur,
        width: metadata.width,
        height: metadata.height,
        fps: metadata.fps,
        preset,
        aspect,
        hasAudio: selectedAudio.length > 0 && metadata.audioTracks.length > 0,
        customTargetMb: preset === "custom" ? customTargetMb : undefined,
      })
      .then(setEncodePlan)
      .catch(() => {});
  }, [
    metadata,
    trimStart,
    trimEnd,
    preset,
    customTargetMb,
    aspect,
    selectedAudio,
  ]);

  const handleOpenFile = useCallback(async () => {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: "Video Clips",
          extensions: ["mp4", "mkv", "mov", "webm", "avi", "flv", "ts"],
        },
      ],
    });
    if (typeof selected === "string" && selected) {
      selectAndLoadClip(selected);
    }
  }, [selectAndLoadClip]);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
  }, []);

  const handleStartEncode = useCallback(async () => {
    if (!metadata || isEncoding) return;
    setIsEncoding(true);
    setEncodeProgress({ percent: 0, speed: "Starting...", attempt: 1 });
    setEncodeResult(null);

    try {
      const res = await api.startEncode({
        sourcePath: metadata.path,
        startSecs: trimStart,
        endSecs: trimEnd,
        preset,
        aspect,
        audioIndices: selectedAudio,
        copyToClipboard: status?.settings.autoCopyClipboard ?? true,
        customTargetMb: preset === "custom" ? customTargetMb : undefined,
        verticalLayout:
          aspect === "vertical916_crop" || aspect === "vertical916_blur"
            ? verticalLayout
            : undefined,
      });
      setEncodeResult(res);
    } catch (err) {
      const msg = String(err);
      if (!msg.toLowerCase().includes("cancelled")) {
        showError(`Encode failed: ${msg}`);
      }
    } finally {
      setIsEncoding(false);
      setEncodeProgress(null);
    }
  }, [
    metadata,
    isEncoding,
    trimStart,
    trimEnd,
    preset,
    customTargetMb,
    aspect,
    verticalLayout,
    selectedAudio,
    status?.settings.autoCopyClipboard,
    showError,
  ]);

  // Keyboard shortcuts: Space, I, O, ArrowLeft/Right, Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (!metadata) return;

      if (e.code === "Space") {
        e.preventDefault();
        const vid = videoRef.current;
        if (!vid) return;
        if (vid.paused) {
          if (vid.currentTime < trimStart || vid.currentTime >= trimEnd - 0.05) {
            vid.currentTime = trimStart;
          }
          vid.play().catch(() => {});
        } else {
          vid.pause();
        }
      } else if (e.key === "i" || e.key === "I") {
        const nextStart = Math.min(currentTime, trimEnd - 0.3);
        setTrimStart(Math.max(0, nextStart));
      } else if (e.key === "o" || e.key === "O") {
        const nextEnd = Math.max(currentTime, trimStart + 0.3);
        setTrimEnd(Math.min(metadata.durationSecs, nextEnd));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleSeek(Math.max(0, currentTime - (e.shiftKey ? 5 : 1)));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSeek(
          Math.min(metadata.durationSecs, currentTime + (e.shiftKey ? 5 : 1))
        );
      } else if (e.key === "Enter" && !isEncoding) {
        e.preventDefault();
        handleStartEncode();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    metadata,
    currentTime,
    trimStart,
    trimEnd,
    isEncoding,
    handleSeek,
    handleStartEncode,
  ]);

  const handleInstallFfmpeg = async () => {
    setIsDownloadingFfmpeg(true);
    setFfmpegDownloadError(null);
    try {
      const nextStatus = await api.installFfmpeg();
      setStatus(nextStatus);
      const list = await refreshClips();
      if (list.length > 0) {
        selectAndLoadClip(list[0].path);
      }
    } catch (err) {
      setFfmpegDownloadError(String(err));
    } finally {
      setIsDownloadingFfmpeg(false);
    }
  };

  const handleSaveSettings = async (next: AppSettings) => {
    try {
      const updated = await api.saveSettings(next);
      setStatus(updated);
      setShowSettings(false);
      refreshClips();
    } catch (err) {
      showError(`Failed to save settings: ${err}`);
    }
  };

  const handleAddToQueue = useCallback(() => {
    if (!metadata) return;
    const item: QueuedEncodeItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sourceName: metadata.fileName,
      status: "pending",
      request: {
        sourcePath: metadata.path,
        startSecs: trimStart,
        endSecs: trimEnd,
        preset,
        aspect,
        audioIndices: [...selectedAudio],
        copyToClipboard: status?.settings.autoCopyClipboard ?? true,
        customTargetMb: preset === "custom" ? customTargetMb : undefined,
        verticalLayout:
          aspect === "vertical916_crop" || aspect === "vertical916_blur"
            ? {
                ...verticalLayout,
                mainCrop: { ...verticalLayout.mainCrop },
                overlayCrop: { ...verticalLayout.overlayCrop },
              }
            : undefined,
      },
    };
    setQueue((prev) => [...prev, item]);
  }, [
    metadata,
    trimStart,
    trimEnd,
    preset,
    aspect,
    selectedAudio,
    status?.settings.autoCopyClipboard,
    customTargetMb,
    verticalLayout,
  ]);

  const handleRunQueue = useCallback(async () => {
    if (isRunningQueue || isEncoding) return;
    const snapshot = queue.filter((q) => q.status !== "done");
    if (snapshot.length === 0) return;

    setIsRunningQueue(true);
    setIsEncoding(true);
    try {
      for (const item of snapshot) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: "encoding", error: undefined } : q
          )
        );
        setEncodeProgress({ percent: 0, speed: "Starting...", attempt: 1 });
        try {
          const res = await api.startEncode(item.request);
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: "done",
                    outputSizeBytes: res.sizeBytes,
                    outputPath: res.outputPath,
                  }
                : q
            )
          );
          setEncodeResult(res);
        } catch (err) {
          const msg = String(err);
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id ? { ...q, status: "error", error: msg } : q
            )
          );
          if (msg.toLowerCase().includes("cancelled")) {
            break;
          }
        }
      }
      api
        .getExportHistory()
        .then(setHistory)
        .catch(() => {});
    } finally {
      setIsRunningQueue(false);
      setIsEncoding(false);
      setEncodeProgress(null);
    }
  }, [isRunningQueue, isEncoding, queue]);

  const handleTrashOriginal = async () => {
    if (!metadata) return;
    try {
      await api.trashFile(metadata.path);
      setMetadata(null);
      setPreviewUrl(null);
      setEncodeResult(null);
      setSelectedPath(null);
      const list = await refreshClips();
      if (list.length > 0) {
        selectAndLoadClip(list[0].path);
      }
    } catch (err) {
      showError(String(err));
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0a0c10] text-slate-100 overflow-hidden">
      <TopBar
        status={status}
        isRefreshing={isRefreshing}
        updateInfo={updateInfo}
        onRefresh={() => refreshClips()}
        onOpenSettings={() => setShowSettings(true)}
        onOpenAbout={() => setShowAbout(true)}
      />

      {errorToast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-rose-950/95 border border-rose-500/50 text-rose-100 text-xs px-4 py-2.5 rounded-xl shadow-2xl">
          {errorToast}
        </div>
      )}

      {status && !status.ffmpegReady ? (
        <FfmpegBanner
          isDownloading={isDownloadingFfmpeg}
          progress={ffmpegDownloadProgress}
          error={ffmpegDownloadError}
          onInstall={handleInstallFfmpeg}
        />
      ) : (
        <main className="flex-1 min-h-0 flex">
          <ClipsSidebar
            clips={clips}
            history={history}
            selectedPath={selectedPath}
            onSelectClip={selectAndLoadClip}
            onOpenFile={handleOpenFile}
            onCopyHistoryItem={async (p) => {
              try {
                await api.copyToClipboard(p);
              } catch (err) {
                showError(String(err));
              }
            }}
            onRevealHistoryItem={(p) => api.revealInExplorer(p)}
            onRemoveHistoryItem={async (id) => {
              try {
                const updated = await api.removeExportHistory(id);
                setHistory(updated);
              } catch (err) {
                showError(String(err));
              }
            }}
            onClearHistory={async () => {
              try {
                await api.clearExportHistory();
                setHistory([]);
              } catch (err) {
                showError(String(err));
              }
            }}
          />

          <section className="flex-1 min-w-0 p-3 flex flex-col gap-3">
            <VideoStage
              metadata={metadata}
              previewUrl={previewUrl}
              isProxy={isProxy}
              isLoading={isLoadingClip}
              trimStart={trimStart}
              trimEnd={trimEnd}
              currentTime={currentTime}
              isPlaying={isPlaying}
              aspect={aspect}
              verticalLayout={verticalLayout}
              onChangeVerticalLayout={setVerticalLayout}
              isDraggingFile={isDraggingFile}
              onTimeUpdate={setCurrentTime}
              onPlayingChange={setIsPlaying}
              onRequestProxy={async () => {
                if (!metadata) return;
                setIsLoadingClip(true);
                try {
                  const url = await api.prepareProxyPreview(metadata.path);
                  setPreviewUrl(url);
                  setIsProxy(true);
                } catch (err) {
                  showError(`Proxy preview failed: ${err}`);
                } finally {
                  setIsLoadingClip(false);
                }
              }}
              onOpenFile={handleOpenFile}
              videoRef={videoRef}
            />

            {metadata && (
              <>
                <TrimTimeline
                  duration={metadata.durationSecs}
                  trimStart={trimStart}
                  trimEnd={trimEnd}
                  currentTime={currentTime}
                  thumbnails={thumbnails}
                  onChangeTrim={(s, e) => {
                    setTrimStart(s);
                    setTrimEnd(e);
                  }}
                  onSeek={handleSeek}
                />

                <ExportControls
                  audioTracks={metadata.audioTracks}
                  selectedAudio={selectedAudio}
                  onToggleAudio={(idx) =>
                    setSelectedAudio((prev) =>
                      prev.includes(idx)
                        ? prev.filter((x) => x !== idx)
                        : [...prev, idx].sort((a, b) => a - b)
                    )
                  }
                  preset={preset}
                  onChangePreset={setPreset}
                  customTargetMb={customTargetMb}
                  onChangeCustomTargetMb={setCustomTargetMb}
                  aspect={aspect}
                  onChangeAspect={setAspect}
                  verticalLayout={verticalLayout}
                  onChangeVerticalLayout={setVerticalLayout}
                  plan={encodePlan}
                  activeEncoder={status?.activeEncoder ?? "cpu"}
                  isEncoding={isEncoding}
                  progress={encodeProgress}
                  result={encodeResult}
                  sourceSizeBytes={metadata.sizeBytes}
                  onStartEncode={handleStartEncode}
                  onCancelEncode={() => api.cancelEncode()}
                  onCopyAgain={async (p) => {
                    try {
                      await api.copyToClipboard(p);
                    } catch (err) {
                      showError(String(err));
                    }
                  }}
                  onRevealOutput={(p) => api.revealInExplorer(p)}
                  onTrashOriginal={handleTrashOriginal}
                  queue={queue}
                  isRunningQueue={isRunningQueue}
                  onAddToQueue={handleAddToQueue}
                  onRunQueue={handleRunQueue}
                  onRemoveQueueItem={(id) =>
                    setQueue((prev) => prev.filter((q) => q.id !== id))
                  }
                  onClearQueue={() => setQueue([])}
                />
              </>
            )}
          </section>
        </main>
      )}

      {showSettings && status && (
        <SettingsModal
          settings={status.settings}
          detectedEncoders={status.detectedEncoders}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}

      {showAbout && (
        <AboutModal
          status={status}
          updateInfo={updateInfo}
          onUpdateInfo={setUpdateInfo}
          onClose={() => setShowAbout(false)}
        />
      )}
    </div>
  );
}

export default App;
