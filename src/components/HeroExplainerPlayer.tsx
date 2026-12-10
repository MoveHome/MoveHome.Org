"use client";

import { useRef, useState } from "react";

// Exact beat starts from the Neon Studio 0.90x render with ICANN narration (silence trimmed to ~90.8s).
const CHAPTERS = [
  { label: "0:00 Why Property Portals Are Broken", seconds: 0 },
  { label: "0:25 The Free, AI-First ICANN Portal (CIC)", seconds: 24.5 },
  { label: "0:53 Humans & Personal AI Assistants", seconds: 53.5 },
  { label: "1:15 Search Homes or Connect Free", seconds: 74.5 },
] as const;

export { CHAPTERS };

export function chapterIndexForTime(currentTime: number): number {
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (currentTime >= CHAPTERS[i].seconds) return i;
  }
  return 0;
}

const VIDEO_SRC = "/media/movehome-homepage-neon-jodi.mp4";
const AUDIO_SRC = "/media/movehome-homepage-neon-jodi.mp3";
const POSTER_SRC = "/media/movehome-homepage-neon-poster.jpg";

export function HeroExplainerPlayer() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [activeChapter, setActiveChapter] = useState(0);
  const [mode, setMode] = useState<"video" | "audio">("video");
  const [hasStarted, setHasStarted] = useState(false);

  const seekTo = (idx: number, seconds: number) => {
    setActiveChapter(idx);
    if (mode === "video" && videoRef.current) {
      videoRef.current.currentTime = seconds;
      videoRef.current.play().catch(() => {});
    } else if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      audioRef.current.play().catch(() => {});
    }
  };

  const handleTimeUpdate = (currentTime: number) => {
    setActiveChapter(chapterIndexForTime(currentTime));
  };

  return (
    <div className="w-full min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 shadow-sm md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-[var(--accent)]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text)]">
            1:44 Walkthrough (Audio + Video)
          </span>
        </div>
        <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg-elev)] p-0.5 font-mono text-[10px] uppercase">
          <button
            type="button"
            onClick={() => setMode("video")}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              mode === "video"
                ? "bg-[var(--accent)] font-semibold text-white dark:text-black"
                : "text-[var(--text-dim)] hover:text-[var(--text)]"
            }`}
          >
            MP4 Video
          </button>
          <button
            type="button"
            onClick={() => setMode("audio")}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              mode === "audio"
                ? "bg-[var(--accent)] font-semibold text-white dark:text-black"
                : "text-[var(--text-dim)] hover:text-[var(--text)]"
            }`}
          >
            MP3 Audio Only
          </button>
        </div>
      </div>

      {mode === "video" ? (
        <div className="group relative overflow-hidden rounded-xl border border-[var(--border)] bg-black">
          <video
            ref={videoRef}
            src={`${VIDEO_SRC}#t=0.1`}
            poster={POSTER_SRC}
            controls
            playsInline
            preload="none"
            onPlay={() => setHasStarted(true)}
            onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget.currentTime)}
            className="aspect-video w-full object-cover"
          >
            <track kind="captions" />
          </video>

          {/* Poster frame stays visible until first play */}
          {!hasStarted && (
            <button
              type="button"
              aria-label="Play the MoveHome.org 1:44 walkthrough"
              onClick={() => {
                videoRef.current?.play().catch(() => {});
              }}
              className="absolute inset-0 z-10 flex h-full w-full flex-col items-center justify-center gap-3 border-0 bg-black/40 backdrop-blur-[2px] transition-all group-hover:bg-black/20"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent)] pl-1 text-white shadow-xl transition-transform group-hover:scale-110">
                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-8 w-8 fill-current">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
              <span className="rounded-full border border-white/20 bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
                Play · 1:44
              </span>
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] p-4">
          <p className="mb-2 font-mono text-xs font-medium text-[var(--text)]">
            Spoken Audio Briefing — MoveHome.org 1:44 Walkthrough
          </p>
          <audio
            ref={audioRef}
            src={AUDIO_SRC}
            controls
            preload="metadata"
            onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget.currentTime)}
            className="w-full"
          />
        </div>
      )}

      {/* Hidden audio element when in video mode for accessible reference / DOM verification */}
      {mode === "video" && (
        <audio
          ref={audioRef}
          src={AUDIO_SRC}
          preload="none"
          className="hidden"
          aria-hidden="true"
        />
      )}

      <div className="mt-4">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-[var(--text-faint)]">
          Jump to Chapter:
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CHAPTERS.map((ch, idx) => (
            <button
              key={ch.label}
              type="button"
              onClick={() => seekTo(idx, ch.seconds)}
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left font-mono text-[11px] transition-colors ${
                activeChapter === idx
                  ? "border-[var(--accent)] bg-[var(--tint-lightest)] font-semibold text-[var(--accent-hover)]"
                  : "border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-dim)] hover:border-[var(--border-bright)] hover:text-[var(--text)]"
              }`}
            >
              <span className="truncate">{ch.label}</span>
              <span className="ml-2 shrink-0 text-[10px] opacity-75">▶</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
export default HeroExplainerPlayer;
