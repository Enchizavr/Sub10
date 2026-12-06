import { useCallback, useEffect, useRef, useState } from "react";
import { formatTimecode } from "../api";

interface TrimTimelineProps {
  duration: number;
  trimStart: number;
  trimEnd: number;
  currentTime: number;
  thumbnails: string[];
  onChangeTrim: (start: number, end: number) => void;
  onSeek: (time: number) => void;
}

type DragTarget = "start" | "end" | "playhead" | null;

export function TrimTimeline({
  duration,
  trimStart,
  trimEnd,
  currentTime,
  thumbnails,
  onChangeTrim,
  onSeek,
}: TrimTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<DragTarget>(null);

  const safeDuration = Math.max(0.25, duration);
  const startPct = Math.min(100, Math.max(0, (trimStart / safeDuration) * 100));
  const endPct = Math.min(100, Math.max(startPct, (trimEnd / safeDuration) * 100));
  const playheadPct = Math.min(
    100,
    Math.max(0, (currentTime / safeDuration) * 100)
  );

  const clientXToTime = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * safeDuration;
    },
    [safeDuration]
  );

  useEffect(() => {
    if (!dragging) return;

    const handleMove = (e: MouseEvent) => {
      const t = clientXToTime(e.clientX);
      const minSpan = Math.min(0.4, safeDuration * 0.1);
      if (dragging === "start") {
        const nextStart = Math.min(t, trimEnd - minSpan);
        onChangeTrim(Math.max(0, nextStart), trimEnd);
        onSeek(Math.max(0, nextStart));
      } else if (dragging === "end") {
        const nextEnd = Math.max(t, trimStart + minSpan);
        onChangeTrim(trimStart, Math.min(safeDuration, nextEnd));
        onSeek(Math.min(safeDuration, nextEnd));
      } else if (dragging === "playhead") {
        onSeek(t);
      }
    };

    const handleUp = () => setDragging(null);

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [dragging, clientXToTime, trimStart, trimEnd, safeDuration, onChangeTrim, onSeek]);

  const selectedDuration = Math.max(0, trimEnd - trimStart);

  return (
    <div className="shrink-0 bg-[#0e1118] border border-[#1f2636] rounded-xl p-3 space-y-2 select-none">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-3 font-mono">
          <span className="text-slate-400">
            In: <strong className="text-indigo-300">{formatTimecode(trimStart)}</strong>
          </span>
          <span className="text-slate-400">
            Out: <strong className="text-indigo-300">{formatTimecode(trimEnd)}</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-semibold">
            Selected: {selectedDuration.toFixed(1)}s
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 text-[11px] text-slate-500">
          <span>
            <kbd className="px-1 py-0.5 rounded bg-[#161b26] text-slate-300 font-mono">
              Space
            </kbd>{" "}
            Play
          </span>
          <span>
            <kbd className="px-1 py-0.5 rounded bg-[#161b26] text-slate-300 font-mono">
              I
            </kbd>{" "}
            /{" "}
            <kbd className="px-1 py-0.5 rounded bg-[#161b26] text-slate-300 font-mono">
              O
            </kbd>{" "}
            Trim
          </span>
          <span>
            <kbd className="px-1 py-0.5 rounded bg-[#161b26] text-slate-300 font-mono">
              Enter
            </kbd>{" "}
            Compress
          </span>
        </div>
      </div>

      {/* Filmstrip timeline track */}
      <div
        ref={trackRef}
        onMouseDown={(e) => {
          const t = clientXToTime(e.clientX);
          onSeek(t);
          setDragging("playhead");
        }}
        className="relative h-14 rounded-lg bg-[#090b10] border border-[#222a3b] overflow-hidden cursor-pointer"
      >
        {/* Thumbnail filmstrip */}
        <div className="absolute inset-0 flex">
          {thumbnails.length > 0 ? (
            thumbnails.map((url, idx) => (
              <img
                key={idx}
                src={url}
                alt=""
                draggable={false}
                className="h-full flex-1 object-cover opacity-75 pointer-events-none"
              />
            ))
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-[#10141e] via-[#151b29] to-[#10141e]" />
          )}
        </div>

        {/* Dimmed outside regions */}
        <div
          className="absolute inset-y-0 left-0 bg-black/70 pointer-events-none"
          style={{ width: `${startPct}%` }}
        />
        <div
          className="absolute inset-y-0 right-0 bg-black/70 pointer-events-none"
          style={{ width: `${Math.max(0, 100 - endPct)}%` }}
        />

        {/* Selected region border */}
        <div
          className="absolute inset-y-0 border-y-2 border-indigo-400 pointer-events-none"
          style={{
            left: `${startPct}%`,
            width: `${Math.max(0, endPct - startPct)}%`,
          }}
        />

        {/* Playhead needle */}
        <div
          className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)] pointer-events-none z-10"
          style={{ left: `${playheadPct}%` }}
        />

        {/* Left trim handle */}
        <div
          onMouseDown={(e) => {
            e.stopPropagation();
            setDragging("start");
          }}
          style={{ left: `calc(${startPct}% - 6px)` }}
          className="absolute inset-y-0 w-3 bg-indigo-500 hover:bg-indigo-400 rounded-l cursor-ew-resize z-20 flex items-center justify-center shadow"
          title="Drag start trim point"
        >
          <div className="w-0.5 h-5 bg-white/80 rounded-full" />
        </div>

        {/* Right trim handle */}
        <div
          onMouseDown={(e) => {
            e.stopPropagation();
            setDragging("end");
          }}
          style={{ left: `calc(${endPct}% - 6px)` }}
          className="absolute inset-y-0 w-3 bg-indigo-500 hover:bg-indigo-400 rounded-r cursor-ew-resize z-20 flex items-center justify-center shadow"
          title="Drag end trim point"
        >
          <div className="w-0.5 h-5 bg-white/80 rounded-full" />
        </div>
      </div>
    </div>
  );
}
