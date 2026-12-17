'use client';

// Mobile-first property card: video-first media stage with tap/swipe slides,
// card deck physics & gesture model, HUD, expanded description drawer,
// viewing slot sheet, clickable Estate Agent pill, and Giraffe 360 virtual tour modal.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Listing } from '@/lib/types';
import { getEstateAgentProfile } from '@/lib/agent-directory';
import { classifyGesture } from '@/lib/gesture';
import { useFocusTrap } from '@/lib/use-focus-trap';
import DescriptionToggleButton from './DescriptionToggleButton';
import EstateAgentCardModal from './EstateAgentCardModal';
import CrmRefPill from './CrmRefPill';
import { getCrmRef } from '@/lib/agent-routing';
import {
  buildPropertyDescriptionWithCta,
  availabilityOf,
  cardFacts,
  heroPhotoOf,
  mediaSlidesOf,
  priceLabel,
  isTextEntry,
  resolvedSuburbOf,
  shortRef,
  serviceLabel,
  specGroups,
  statusLabel,
  titleOf,
  ttsLocaleOf,
  viewingSlots,
  voiceMatchesGender,
  youtubeIdOf,
  type AppLang,
  type ContactChannel,
  type MediaSlide
} from '@/lib/property-card';

// ── Component ─────────────────────────────────────────────────────────────

interface Props {
  listing: Listing;
  similar?: Listing[];
  /** False when `similar` falls back to the same city rather than the same area. */
  similarNearby?: boolean;
  saved: boolean;
  onToggleSave: (id: string) => void;
  onSave: () => void;
  onPass: () => void;
  onUndo: () => void;
  onNextProperty: () => void;
  onPrevProperty: () => void;
  onSelect: (id: string) => void;
  drawer: boolean;
  onDrawerChange: (open: boolean) => void;
  keysEnabled?: boolean;
  // Lets the deck stand its own keys/swipes down while a viewer is open.
  onViewerChange?: (open: boolean) => void;
  voiceGender?: 'female' | 'male';
  appLang?: AppLang;
  contactChannel?: ContactChannel;
  onFilterByAgent?: (agentId: string) => void;
}

type Narration = 'idle' | 'loading' | 'playing';
type Viewer = { kind: 'tour360' | 'youtube'; url: string };

// 1-sample silent WAV: playing it inside the click unlocks the same Audio
// element for iOS Safari, which rejects a later play() outside the gesture.
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA';

const heroPhoto = heroPhotoOf;

function areaOf(l: Listing): string {
  return [resolvedSuburbOf(l), l.postcode_district ?? l.postcode_full].filter(Boolean).join(', ') || 'the area';
}

export default function PropertyCard({
  listing,
  similar = [],
  similarNearby = true,
  saved,
  onToggleSave,
  onSave,
  onPass,
  onUndo,
  onNextProperty,
  onPrevProperty,
  onSelect,
  drawer,
  onDrawerChange,
  keysEnabled = true,
  onViewerChange,
  voiceGender = 'female',
  appLang = 'en',
  contactChannel = 'Personal AI Agent',
  onFilterByAgent
}: Props) {
  const slides = useMemo(() => mediaSlidesOf(listing), [listing]);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const setMediaSlideIndex = setActiveSlideIndex;
  const slide = activeSlideIndex;
  const [narration, setNarration] = useState<Narration>('idle');
  const [sheet, setSheet] = useState(false);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  function openViewer(next: Viewer | null) {
    setViewer(next);
    onViewerChange?.(next !== null);
  }

  // Live pointer drag state
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [animatingExit, setAnimatingExit] = useState<'pass' | 'save' | 'up' | 'down' | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const narrationRef = useRef<{ audio: HTMLAudioElement; abort: AbortController; url: string | null } | null>(
    null
  );
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  // Last pointer sample + speed, so a release can tell a flick from a slow drag.
  const pointerTrackRef = useRef<{ x: number; y: number; t: number; vx: number; vy: number } | null>(
    null
  );

  const agentProfile = getEstateAgentProfile(listing.agent_id);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (slides[slide]?.kind === 'video') v.play().catch(() => {});
    else v.pause();
  }, [slide, slides]);

  const next = () => setMediaSlideIndex((s) => Math.min(slides.length - 1, s + 1));
  const prev = () => setMediaSlideIndex((s) => Math.max(0, s - 1));

  // Photo arrows only — property up/down live on the deck so they survive the card.
  useEffect(() => {
    if (drawer || !keysEnabled || agentModalOpen || viewer) return;
    function onKey(e: KeyboardEvent) {
      if (isTextEntry(e.target)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prev();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, keysEnabled, slides.length, agentModalOpen, viewer]);

  // Escape closes the top layer only: viewer, then agent card, then the
  // viewing sheet, then the details drawer. The deck's menu and filter sheet
  // sit above the card, so while they are open (keysEnabled false) the deck
  // owns Escape; the viewer reports itself through onViewerChange.
  useEffect(() => {
    if (!viewer && !(keysEnabled && (agentModalOpen || sheet || drawer))) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (viewer) openViewer(null);
      else if (agentModalOpen) setAgentModalOpen(false);
      else if (sheet) setSheet(false);
      else if (drawer) onDrawerChange(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer, keysEnabled, agentModalOpen, sheet, drawer, onDrawerChange]);

  // Nothing keeps talking after the card leaves: abort the fetch, kill the audio and drop browser voice.
  const stopNarration = useCallback(() => {
    const cur = narrationRef.current;
    narrationRef.current = null;
    if (cur) {
      cur.abort.abort();
      cur.audio.pause();
      try {
        cur.audio.currentTime = 0;
      } catch {}
      cur.audio.removeAttribute('src');
      if (cur.url) URL.revokeObjectURL(cur.url);
    }
    window.speechSynthesis?.cancel();
    setNarration('idle');
  }, []);

  useEffect(() => stopNarration, [stopNarration]);
  useEffect(() => {
    stopNarration();
  }, [listing.raia_id, drawer, stopNarration]);

  const localeMap: Record<AppLang, import('@/lib/property-card').TtsLocale> = {
    en: 'en-GB',
    th: 'th-TH',
    ja: 'ja-JP',
    ms: 'ms-MY',
    zh: 'zh-CN'
  };
  const locale = localeMap[appLang] || ttsLocaleOf(listing);

  function speakLocal() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(
      buildPropertyDescriptionWithCta(listing, agentProfile?.name, appLang, contactChannel)
    );
    u.lang = locale;
    const voices = window.speechSynthesis
      .getVoices()
      .filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(locale.toLowerCase()));
    u.voice = voices.find((v) => voiceMatchesGender(v.name, voiceGender)) ?? voices[0] ?? null;
    u.rate = 1;
    u.onend = () => setNarration('idle');
    u.onerror = () => setNarration('idle');
    window.speechSynthesis.speak(u);
    setNarration('playing');
  }

  function toggleNarration() {
    if (narration !== 'idle') {
      stopNarration();
      return;
    }
    const audio = new Audio();
    const abort = new AbortController();
    narrationRef.current = { audio, abort, url: null };
    setNarration('loading');
    audio.src = SILENT_WAV;
    audio.play().catch(() => {});

    (async () => {
      try {
        const res = await fetch(
          `/api/tts?raia_id=${encodeURIComponent(listing.raia_id)}&lang=${locale}&gender=${voiceGender}`,
          { signal: abort.signal }
        );
        if (!res.ok) throw new Error(`tts ${res.status}`);
        const url = URL.createObjectURL(await res.blob());
        const cur = narrationRef.current;
        if (!cur || cur.abort !== abort) {
          URL.revokeObjectURL(url);
          return;
        }
        cur.url = url;
        audio.onended = stopNarration;
        audio.src = url;
        await audio.play();
        setNarration('playing');
      } catch {
        if (abort.signal.aborted) return;
        narrationRef.current = null;
        speakLocal();
      }
    })();
  }

  // Pointer drag event handlers (active only when drawer/sheets are closed)
  const canDrag = !drawer && !sheet && !agentModalOpen && !viewer;

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!canDrag) return;
    if (e.pointerType === 'touch') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
    }
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    pointerTrackRef.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0 };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    const track = pointerTrackRef.current;
    if (track) {
      const dt = e.timeStamp - track.t;
      if (dt > 0) {
        track.vx = (e.clientX - track.x) / dt;
        track.vy = (e.clientY - track.y) / dt;
      }
      track.x = e.clientX;
      track.y = e.clientY;
      track.t = e.timeStamp;
    }
    setDragOffset({ x: dx, y: dy });
  };

  const releasePointer = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
  };

  const handlePassAction = () => {
    stopNarration();
    setAnimatingExit('pass');
    setTimeout(() => {
      onPass();
      setAnimatingExit(null);
      setDragOffset({ x: 0, y: 0 });
    }, 240);
  };

  const handleSaveAction = () => {
    stopNarration();
    setAnimatingExit('save');
    setTimeout(() => {
      if (!saved) onToggleSave(listing.raia_id);
      onSave();
      setAnimatingExit(null);
      setDragOffset({ x: 0, y: 0 });
    }, 240);
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    if (!isDragging) return;
    releasePointer(e);
    pointerStartRef.current = null;
    pointerTrackRef.current = null;
    setIsDragging(false);
    // A cancelled gesture was never a decision — spring back untouched.
    setDragOffset({ x: 0, y: 0 });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging || !pointerStartRef.current) return;
    releasePointer(e);

    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    const track = pointerTrackRef.current;
    // Only a sample this recent is still the release speed; older means the drag paused.
    const flick = track && e.timeStamp - track.t < 100 ? track : null;
    pointerStartRef.current = null;
    pointerTrackRef.current = null;
    setIsDragging(false);

    const intent = classifyGesture({ dx, dy, vx: flick?.vx, vy: flick?.vy });

    if (intent === 'tap') {
      setDragOffset({ x: 0, y: 0 });
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = (e.clientX - rect.left) / rect.width;
      const s = slides[slide];
      // A poster slide's middle opens its tour; its edges still page like any photo.
      if ((s?.kind === 'tour360' || s?.kind === 'youtube') && ratio > 0.3 && ratio < 0.7) {
        openViewer({ kind: s.kind, url: s.url });
        return;
      }
      // Edge tap: left half -> prev photo, right half -> next photo
      if (ratio < 0.5) {
        prev();
      } else {
        next();
      }
      return;
    }

    if (intent === 'pass') {
      handlePassAction();
    } else if (intent === 'save') {
      handleSaveAction();
    } else if (intent === 'next_property') {
      setAnimatingExit('up');
      stopNarration();
      setTimeout(() => {
        onNextProperty();
        setAnimatingExit(null);
        setDragOffset({ x: 0, y: 0 });
      }, 220);
    } else if (intent === 'prev_property') {
      setAnimatingExit('down');
      stopNarration();
      setTimeout(() => {
        onPrevProperty();
        setAnimatingExit(null);
        setDragOffset({ x: 0, y: 0 });
      }, 220);
    } else {
      // Spring back if threshold not reached
      setDragOffset({ x: 0, y: 0 });
    }
  };

  // Card transform styling based on live drag & exit animation
  let cardTransform = '';
  let cardTransition = isDragging ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';

  if (animatingExit === 'pass') {
    cardTransform = 'translateX(-460px) rotate(-15deg)';
  } else if (animatingExit === 'save') {
    cardTransform = 'translateX(460px) rotate(15deg)';
  } else if (animatingExit === 'up') {
    cardTransform = 'translateY(-600px) scale(0.95)';
    cardTransition = 'transform 220ms ease-in';
  } else if (animatingExit === 'down') {
    cardTransform = 'translateY(600px) scale(0.95)';
    cardTransition = 'transform 220ms ease-in';
  } else if (isDragging) {
    const absX = Math.abs(dragOffset.x);
    const absY = Math.abs(dragOffset.y);
    if (absX >= absY) {
      cardTransform = `translateX(${dragOffset.x}px) rotate(${dragOffset.x * 0.04}deg)`;
    } else {
      cardTransform = `translateY(${dragOffset.y * 0.85}px) scale(0.98)`;
    }
  }

  // Stamp badge calculations
  const showPassBadge = (isDragging && dragOffset.x < -35 && Math.abs(dragOffset.x) >= Math.abs(dragOffset.y)) || animatingExit === 'pass';
  const showSaveBadge = (isDragging && dragOffset.x > 35 && Math.abs(dragOffset.x) >= Math.abs(dragOffset.y)) || animatingExit === 'save';

  const availability = availabilityOf(listing);
  const availabilityTone = {
    now: 'bg-[#067647] text-white',
    soon: 'bg-[#FACC15] text-[#111827]',
    unavailable: 'bg-[#DC2626] text-white'
  }[availability];

  // Address obfuscation: display obfuscated public area strings (e.g. Fitzrovia, London E3). Never expose flat/door numbers.
  // Parts are de-duplicated case-insensitively: suburb and area both resolve
  // to the same outward code, which used to print "Bow, E3, E3".
  const publicAreaLocation =
    [listing.suburb, ...(listing.un_locode ? areaOf(listing).split(', ') : []), listing.postcode_district]
      .map((part) => part?.trim())
      .filter((part, i, all): part is string =>
        Boolean(part) && all.findIndex((p) => p?.toLowerCase() === part!.toLowerCase()) === i
      )
      .join(', ') || areaOf(listing);

  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    listing.latitude != null && listing.longitude != null
      ? `${listing.latitude},${listing.longitude}`
      : publicAreaLocation || titleOf(listing)
  )}`;

  return (
    <article
      style={{ transform: cardTransform, transition: cardTransition }}
      className={`relative h-full w-full select-none overflow-hidden rounded-[26px] bg-[var(--bg-card)] text-[var(--text)] shadow-2xl ring-1 ring-[var(--border)] ${
        keysEnabled ? 'mh-card-in' : ''
      } ${
        showSaveBadge ? 'ring-4 ring-emerald-500/80 shadow-emerald-500/20' : ''
      } ${showPassBadge ? 'ring-4 ring-rose-500/80 shadow-rose-500/20' : ''}`}
    >
      {/* ── SAVE / PASS Overlay Stamp ────────────────────────────────── */}
      {showSaveBadge && (
        <div className="pointer-events-none absolute left-6 top-16 z-30 rotate-[-12deg] rounded-xl border-4 border-emerald-500 bg-emerald-950/80 px-4 py-1.5 text-2xl font-black tracking-wider text-emerald-400 backdrop-blur">
          ♥ SAVE
        </div>
      )}
      {showPassBadge && (
        <div className="pointer-events-none absolute right-6 top-16 z-30 rotate-[12deg] rounded-xl border-4 border-rose-500 bg-rose-950/80 px-4 py-1.5 text-2xl font-black tracking-wider text-rose-400 backdrop-blur">
          ✕ PASS
        </div>
      )}

      {/* ── Media stage with Pointer Drag & Tap ────────────────────── */}
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        {slides.length === 0 && (
          <div className="flex h-full items-center justify-center text-sm text-white/60">No media</div>
        )}
        {slides.map((s, i) => {
          const hidden = i === slide ? '' : 'hidden';
          if (s.kind === 'video') {
            return (
              <video
                key={s.url}
                ref={videoRef}
                src={s.url}
                poster={s.poster}
                muted
                autoPlay
                loop
                playsInline
                className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${hidden}`}
              />
            );
          }
          if (s.kind === 'tour360' || s.kind === 'youtube') {
            // Poster only: the iframe is mounted after a tap, so a swipe never
            // lands inside a live 360 viewer or a playing YouTube embed.
            return (
              <div
                key={`${s.kind}-${s.url}`}
                className={`absolute inset-0 h-full w-full ${hidden}`}
                data-testid={s.kind === 'tour360' ? 'tour-360-slide' : 'youtube-slide'}
              >
                {s.poster && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={s.poster}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/25">
                  <span className="rounded-full border border-white/40 bg-black/70 px-4 py-2 text-sm font-bold text-white shadow-lg backdrop-blur">
                    {s.kind === 'tour360' ? '360°' : '▶ Video'}
                  </span>
                  <span className="rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white/90">
                    {s.kind === 'tour360' ? '360° Giraffe Tour' : 'YouTube Tour'} · tap to open
                  </span>
                </div>
              </div>
            );
          }
          const isFloorplanOrEpc = s.kind === 'floorplan' || /floorplan|floor_plan|epc/i.test(s.url);
          return (
            <div key={`${s.url}-${i}`} className={`absolute inset-0 h-full w-full ${hidden}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={s.url}
                alt={`${titleOf(listing)} — ${s.kind === 'floorplan' ? 'floorplan' : `photo ${i + 1}`}`}
                className={`h-full w-full ${isFloorplanOrEpc ? 'object-contain bg-zinc-950/80' : 'object-cover'}`}
              />
              {isFloorplanOrEpc && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openViewer({ kind: 'tour360', url: s.url });
                  }}
                  className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-white/30 bg-black/75 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur shadow-lg hover:bg-black/90 transition"
                >
                  🔍 Tap to Expand
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Story pagination bars */}
      {slides.length > 1 && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex gap-1.5">
          {slides.map((s, i) => (
            <span
              key={`${s.url}-bar-${i}`}
              className={`h-1 flex-1 rounded-full ${
                i < slide
                  ? 'bg-white'
                  : i > slide
                    ? 'bg-white/30'
                    : s.kind === 'video'
                      ? 'bg-emerald-400'
                      : 'bg-white'
              }`}
            />
          ))}
        </div>
      )}

      {/* ── Top Header: Availability Pill (left) & Details Pill (right) ── */}
      <div className="pointer-events-none absolute inset-x-3 top-6 z-20 flex items-center justify-between gap-2">
        <span
          data-testid="availability-pill"
          className={`pointer-events-auto inline-flex items-center whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-bold shadow-lg ${availabilityTone}`}
          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
        >
          {statusLabel(listing)}
        </span>

        <div
          className="pointer-events-auto min-w-0 overflow-hidden text-ellipsis"
          style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
        >
          <DescriptionToggleButton open={false} onClick={() => onDrawerChange(true)} />
        </div>
      </div>

      {/* Floating Media Badges on Top-Center */}
      <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex items-center justify-center gap-2">
        {listing.video_url && (
          <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/40 bg-purple-950/85 px-2.5 py-0.5 text-[10px] font-bold text-purple-300 backdrop-blur shadow-md">
            🎥 Video Tour
          </span>
        )}
        {slides.some((s) => s.kind === 'tour360') && (
          <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-950/85 px-2.5 py-0.5 text-[10px] font-bold text-cyan-300 backdrop-blur shadow-md">
            🔄 360° Virtual Tour
          </span>
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black via-black/75 to-transparent px-4 pb-4 pt-28">
        <div className="mt-2 text-[28px] font-extrabold leading-none tracking-tight tabular-nums text-white [text-shadow:0_2px_16px_rgba(0,0,0,0.45)]">
          {priceLabel(listing)}
        </div>
        <div className="mt-1.5 text-sm font-semibold text-zinc-100 [text-wrap:balance]">{titleOf(listing)}</div>
        <CardFactRow listing={listing} agency={agentProfile?.name ?? null} />

        {/* 5 standard action circles */}
        <div className="pointer-events-auto mt-4 flex items-center justify-center gap-3">
          <Action label="Undo" onClick={onUndo} size={44}>
            <UndoIcon />
          </Action>
          <Action label="Pass" onClick={handlePassAction} size={56} tone="pass">
            <PassIcon />
          </Action>
          <Action
            label={narration === 'idle' ? 'Read description aloud' : 'Stop narration'}
            onClick={toggleNarration}
            size={44}
          >
            <span className={narration === 'loading' ? 'animate-pulse' : ''}>
              <SpeakerIcon
                size={22}
                color={narration === 'playing' ? '#22c55e' : '#38bdf8'}
              />
            </span>
          </Action>
          <Action
            label={saved ? 'Remove from saved' : 'Save'}
            onClick={handleSaveAction}
            size={56}
            active={saved}
            tone="save"
          >
            {/* Keyed so the pop replays each time the heart fills. */}
            <span key={saved ? 'on' : 'off'} className={saved ? 'mh-pop' : 'inline-flex'}>
              <HeartIcon filled={saved} />
            </span>
          </Action>
          <Action label="Book Viewing" onClick={() => setSheet(true)} size={44}>
            <PlaneIcon />
          </Action>
        </div>
      </div>

      {/* Details button → drawer (anchored at top-right below story bars) */}

      {/* ── State 2: expanded description drawer ─────────────────────── */}
      {drawer && (
        <div className="absolute inset-0 z-30 flex flex-col overflow-y-auto bg-[var(--bg)] text-[var(--text)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-sm">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">
                {priceLabel(listing)} · {titleOf(listing)}
              </p>
              {(() => {
                const titleStr = titleOf(listing);
                const areaStr = areaOf(listing);
                const showArea = !titleStr.toLowerCase().endsWith(`in ${areaStr.toLowerCase()}`);
                return showArea ? (
                  <p className="truncate text-[11px] text-[var(--text-dim)]">{areaStr}</p>
                ) : null;
              })()}
            </div>
            <DescriptionToggleButton open onClick={() => onDrawerChange(false)} />
          </header>

          <div className="relative h-40 shrink-0">
            {heroPhoto(listing) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={heroPhoto(listing) as string}
                alt={titleOf(listing)}
                className="h-full w-full object-cover"
              />
            )}
            <button
              type="button"
              onClick={() => setSheet(true)}
              className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black shadow-lg"
            >
              <PlaneIcon size={14} color="#09090b" />
              Book Viewing
            </button>
          </div>

          <div className="space-y-3 p-3">
            {/* Estate Agent Section with Prominent CTAs */}
            <Card title="Estate Agent &amp; Action Center">
              <div className="space-y-3">
                {agentProfile ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        {(listing.agent_logo_url || agentProfile.logo_url) ? (
                          <span className="flex h-7 items-center rounded bg-white/90 px-1.5 shadow-sm">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={listing.agent_logo_url || agentProfile.logo_url!}
                              alt={agentProfile.name}
                              className="h-5 w-auto object-contain max-w-[110px]"
                            />
                          </span>
                        ) : (
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                            {agentProfile.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div>
                          <h4 className="text-xs font-bold text-[var(--text)]">{agentProfile.name}</h4>
                          {agentProfile.business_address && (
                            <p className="text-[11px] text-[var(--text-dim)]">{agentProfile.business_address}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAgentModalOpen(true)}
                        className="rounded-lg border border-[var(--border-bright)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-card-hover)] transition"
                      >
                        Profile ↗
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                        ✓ Signed A2A Card
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--info-text)]">
                        ✓ Domain Verified
                      </span>
                    </div>
                  </div>
                ) : null}

                {/* Prominent CTAs */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSheet(true)}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 transition"
                  >
                    📅 Book Viewing
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheet(true)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 py-2.5 text-xs font-bold text-zinc-100 hover:bg-zinc-700 transition"
                  >
                    💬 Make Enquiry
                  </button>
                </div>
              </div>
            </Card>

            <Card title="Lease &amp; Availability">
              <div className="flex flex-wrap gap-1.5">
                <Chip>{serviceLabel(listing)}</Chip>
                <Chip>{statusLabel(listing)}</Chip>
                {specGroups(listing).map((s) => (
                  <Chip key={s}>{s}</Chip>
                ))}
                {listing.furnishing && <Chip>{listing.furnishing.replace(/_/g, ' ')}</Chip>}
              </div>
            </Card>

            <Card title="About this property">
              <p className="text-xs leading-relaxed text-[var(--text-dim)]">
                {buildPropertyDescriptionWithCta(listing, agentProfile?.name, appLang, contactChannel)}
              </p>
            </Card>

            <Card title="Location &amp; Google Maps">
              <p className="text-xs leading-relaxed text-[var(--text-dim)]">
                {publicAreaLocation}
              </p>
              <a
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-xs font-semibold text-[var(--accent-text)] underline"
              >
                Open in Google Maps ↗
              </a>
            </Card>

            {/* Ref pill positioned immediately BEFORE Similar Properties */}
            <ListingRef id={listing.external_id ?? getCrmRef(listing)} />

            {similar.length > 0 && (
              <Card title={similarNearby ? 'Similar Properties Nearby' : 'Similar Properties'}>
                {similar.slice(0, 3).map((s) => (
                  <button
                    key={s.raia_id}
                    type="button"
                    onClick={() => {
                      onSelect(s.raia_id);
                      onDrawerChange(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left hover:bg-white/5"
                  >
                    <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-white/10">
                      {heroPhoto(s) && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={heroPhoto(s) as string}
                          alt={titleOf(s)}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold">{titleOf(s)}</span>
                      <span className="block text-[11px] font-bold text-amber-400">
                        {priceLabel(s)}
                      </span>
                    </span>
                  </button>
                ))}
              </Card>
            )}
          </div>
        </div>
      )}

      {/* ── Viewing Slots Sheet ───────────────────────────────────────── */}
      {sheet && (
        <ViewingSheet
          listing={listing}
          contactChannel={contactChannel}
          onClose={() => setSheet(false)}
        />
      )}

      {/* Estate Agent Profile Modal */}
      <EstateAgentCardModal
        agentId={listing.agent_id}
        open={agentModalOpen}
        onClose={() => setAgentModalOpen(false)}
        onFilterByAgent={onFilterByAgent}
      />

      {/* ── Immersive 360 / YouTube viewer ───────────────────────────── */}
      {viewer && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black p-2 md:p-4"
          onClick={() => openViewer(null)}
        >
          <div
            className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/90 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-sm font-bold text-cyan-300">
                  {viewer.kind === 'tour360' ? '360° Giraffe Virtual Tour' : 'YouTube Tour'}
                </span>
                <span className="truncate text-xs text-zinc-400">{titleOf(listing)}</span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <a
                  href={viewer.kind === 'youtube' ? `https://www.youtube.com/watch?v=${youtubeIdOf(viewer.url)}` : viewer.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-cyan-400 hover:underline"
                >
                  Open in new tab ↗
                </a>
                <button
                  type="button"
                  data-testid="viewer-done"
                  onClick={() => openViewer(null)}
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black"
                >
                  Done
                </button>
              </div>
            </div>
            <div className="h-full w-full flex-1 bg-black">
              {/* touch-action none: the deck must not steal the 360 drag. */}
              <iframe
                src={
                  viewer.kind === 'youtube'
                    ? `https://www.youtube.com/embed/${youtubeIdOf(viewer.url)}?autoplay=1&rel=0`
                    : viewer.url
                }
                title={viewer.kind === 'tour360' ? 'Giraffe 360 virtual tour' : 'YouTube property tour'}
                className="h-full w-full border-0"
                style={{ touchAction: 'none' }}
                allow="fullscreen; accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; xr-spatial-tracking"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

// ── Small subcomponents ────────────────────────────────────────────────────

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-3">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
        {title}
      </h2>
      {children}
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border border-[var(--border)] bg-[var(--bg-elev)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-dim)]">
      {children}
    </span>
  );
}

/**
 * The agency's own reference for the listing. Long CRM ids (UUIDs) are shown
 * shortened; the button copies the full value to quote to the agency.
 */
function ListingRef({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const short = shortRef(id);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the full id stays readable in the title.
    }
  }
  return (
    <div className="flex items-center gap-2 py-1">
      <button
        type="button"
        onClick={copy}
        title={`Agency reference ${id}. Click to copy.`}
        aria-label={`Copy agency reference ${id}`}
        className="rounded-md text-xs font-mono text-[var(--text-dim)] hover:text-[var(--text)]"
      >
        Ref: {short}
        <span className="ml-1.5 font-sans font-semibold text-[var(--accent-text)]">
          {copied ? '✓ Copied' : 'Copy'}
        </span>
      </button>
    </div>
  );
}

function RefPill({ id }: { id: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-emerald-400">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
      RAIA #{id}
    </span>
  );
}

function Action({
  label,
  onClick,
  size,
  active = false,
  tone,
  children
}: {
  label: string;
  onClick: () => void;
  size: number;
  active?: boolean;
  tone?: 'save' | 'pass';
  children: React.ReactNode;
}) {
  const toneClass =
    tone === 'save'
      ? 'hover:border-emerald-400/60 hover:shadow-emerald-500/30'
      : tone === 'pass'
        ? 'hover:border-rose-400/60 hover:shadow-rose-500/30'
        : 'hover:border-white/40';
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full border border-white/20 bg-zinc-900/80 text-white shadow-lg backdrop-blur-md transition-[transform,background-color,border-color,box-shadow] duration-150 ease-out hover:-translate-y-0.5 hover:bg-zinc-800/90 active:translate-y-0 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${toneClass} ${
        active ? 'border-red-500/50 bg-red-950/50 shadow-red-500/30' : ''
      }`}
    >
      {children}
    </button>
  );
}

function FactIcon({ kind }: { kind: 'bed' | 'bath' | 'type' | 'agency' }) {
  const p = {
    width: 12,
    height: 12,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  };
  if (kind === 'bed')
    return (
      <svg {...p}>
        <path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M7 9V6h4v3M3 18v2M21 18v2" />
      </svg>
    );
  if (kind === 'bath')
    return (
      <svg {...p}>
        <path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-3ZM6 12V5a2 2 0 0 1 3.5-1.3M7 19l-1 2M17 19l1 2" />
      </svg>
    );
  if (kind === 'agency')
    return (
      <svg {...p}>
        <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  return (
    <svg {...p}>
      <path d="M3 11 12 4l9 7M5 10v10h14V10" />
    </svg>
  );
}

/** Glass chips under the title: what the home is and who lists it, at a glance. */
function CardFactRow({ listing, agency }: { listing: Listing; agency: string | null }) {
  const facts = cardFacts(listing);
  if (facts.length === 0 && !agency) return null;
  const chip =
    'inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white/95 ring-1 ring-inset ring-white/15 backdrop-blur-sm';
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {facts.map((f) => (
        <span key={f.kind} className={chip}>
          <FactIcon kind={f.kind} />
          {f.label}
        </span>
      ))}
      {agency && (
        <span className={`${chip} max-w-[180px] bg-emerald-500/20 text-emerald-100 ring-emerald-300/25`}>
          <FactIcon kind="agency" />
          <span className="truncate">{agency}</span>
        </span>
      )}
    </div>
  );
}

function UndoIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#facc15" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

function PassIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.5">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill={filled ? '#ef4444' : 'none'}
      stroke={filled ? '#ef4444' : '#22c55e'}
      strokeWidth="2.5"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

function SpeakerIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
    </svg>
  );
}

function ViewingSheet({
  listing,
  contactChannel = 'Personal AI Agent',
  onClose
}: {
  listing: Listing;
  contactChannel?: ContactChannel;
  onClose: () => void;
}) {
  const [selectedSlot, setSelectedSlot] = useState<{ iso: string; label: string } | null>(null);
  const [channel, setChannel] = useState<ContactChannel>(contactChannel);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const sheetRef = useRef<HTMLDivElement>(null);
  useFocusTrap(sheetRef, true);

  const slots = viewingSlots();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      setError('Name and email are required.');
      return;
    }
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/enquire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raia_id: listing.raia_id,
          enquirer: { name, email, phone: phone || null, preferred_contact: channel === 'WhatsApp' ? 'whatsapp' : channel === 'Telegram' ? 'phone' : 'email' },
          message: selectedSlot
            ? `Requested viewing slot via ${channel}: ${selectedSlot.label}`
            : `Requested property viewing via ${channel}`,
          viewing_request: selectedSlot
            ? { preferred_dates: [selectedSlot.iso], party_size: 1 }
            : null
        })
      });

      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to send viewing request');
      }

      setSent(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to send request');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="absolute inset-0 z-40 flex items-end bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="Book a viewing"
        className="w-full rounded-t-3xl border-t border-[var(--border-bright)] bg-[var(--bg-card)] p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--text)]">Book a viewing</h3>
            <p className="text-xs text-[var(--text-dim)]">{titleOf(listing)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1 text-[var(--text-dim)] hover:text-[var(--text)]"
          >
            ✕
          </button>
        </div>

        {sent ? (
          <div className="py-6 text-center space-y-2">
            <span className="text-3xl">✅</span>
            <h4 className="text-sm font-bold text-emerald-400">Viewing Request Sent!</h4>
            <p className="text-xs text-[var(--text-dim)]">
              The agent for {titleOf(listing)} has received your request and will confirm shortly.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {error && <div className="rounded-lg bg-red-500/10 border border-red-500/20 p-2 text-red-400">{error}</div>}

            <div className="space-y-2">
              <label className="block font-semibold text-[var(--text-dim)]">Select a Slot</label>
              <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto">
                {slots.map((slot) => {
                  const isSelected = selectedSlot?.iso === slot.iso;
                  return (
                    <button
                      key={slot.iso}
                      type="button"
                      onClick={() => setSelectedSlot(slot)}
                      className={`flex items-center justify-between rounded-xl border p-2.5 transition ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-950/40 text-emerald-300'
                          : 'border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-dim)] hover:border-[var(--border-bright)]'
                      }`}
                    >
                      <span>📅 {slot.label}</span>
                      <span className="font-semibold text-emerald-400">
                        {isSelected ? 'Selected ✓' : 'Select'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block font-semibold text-[var(--text-dim)]">Preferred Contact Channel</label>
              <div className="flex gap-1.5">
                {(['Personal AI Agent', 'WhatsApp', 'Telegram'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={`flex-1 rounded-xl border py-2 text-[11px] font-semibold transition ${
                      channel === ch
                        ? 'border-emerald-500 bg-emerald-500 text-emerald-950'
                        : 'border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-dim)]'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block font-semibold text-[var(--text-dim)]">Your Details</label>
              <input
                type="text"
                placeholder="Full Name *"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2 text-[var(--text)] focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="email"
                placeholder="Email Address *"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2 text-[var(--text)] focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="tel"
                placeholder="Phone Number (optional)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2 text-[var(--text)] focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-600 py-2.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-50 transition"
            >
              {loading ? 'Sending Request...' : 'Confirm Viewing Request'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function PlaneIcon({ size = 20, color = '#e4e4e7' }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}
