'use client';

// Swipe deck shell: one hamburger, a clean top bar, and a filter-preferences
// sheet on the right. Owns the stream index, filters and localStorage saves.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import { useFocusTrap } from '@/lib/use-focus-trap';
import type { Listing } from '@/lib/types';
import PropertyCard from './PropertyCard';
import ThemeToggle from './ThemeToggle';
import { OPEN_CONCIERGE_EVENT } from '@/lib/concierge-events';
import { getEstateAgentProfile } from '@/lib/agent-directory';
import {
  availabilityOf,
  catalogCities,
  countryOf,
  feedOf,
  heroPhotoOf,
  locationsOf,
  priceGbp,
  priceMyr,
  priceThb,
  similarListings,
  ttsLocaleOf,
  type AppLang,
  type ContactChannel,
  isActivatable,
  isTextEntry,
  type Feed
} from '@/lib/property-card';

const SAVED_KEY = 'movehome.saved.v1';
const VOICE_KEY = 'movehome.voice.v1';
const LANG_KEY = 'movehome.lang.v1';
const CHANNEL_KEY = 'movehome.channel.v1';

type Tab = 'explore' | 'saved' | 'viewings' | 'agents';
type Service = 'all' | 'long_term' | 'short_term' | 'sale';
type Country = 'GB' | 'TH' | 'MY';
type AvailabilityFilter = 'all' | 'now' | 'soon' | 'unavailable';
type SwipeAction = { raia_id: string; action: 'pass' | 'save' };

const AVAILABILITY_FILTERS: [AvailabilityFilter, string][] = [
  ['all', 'Any'],
  ['now', 'Available Now'],
  ['soon', 'Available Soon'],
  ['unavailable', 'Unavailable']
];

// Pinned first in the Locations picker; selecting it clears the filter.
const ALL_LOCATIONS = 'All Locations';

const SERVICE_FILTERS: [Service, string][] = [
  ['all', 'All'],
  ['long_term', 'Lettings (Rent)'],
  ['short_term', 'Short Let'],
  ['sale', 'Sales (Buy)']
];

// Service filters belong to exactly one feed; a mismatch would empty the deck.
const SERVICE_FEED: Record<Service, Feed | null> = {
  all: null,
  sale: 'sales',
  long_term: 'rentals',
  short_term: 'stay'
};

const BUDGETS_GBP: [number, string][] = [
  [0, 'Any'],
  [1500, '≤ £1,500'],
  [2500, '≤ £2,500'],
  [4000, '≤ £4,000']
];

const BUDGETS_THB: [number, string][] = [
  [0, 'Any'],
  [20000, '≤ ฿20,000'],
  [40000, '≤ ฿40,000'],
  [80000, '≤ ฿80,000']
];

const BUDGETS_MYR: [number, string][] = [
  [0, 'Any'],
  [3000, '≤ RM 3,000'],
  [6000, '≤ RM 6,000'],
  [12000, '≤ RM 12,000']
];

const BEDROOMS: [number, string][] = [
  [-1, 'Any'],
  [0, 'Studio+'],
  [1, '1+'],
  [2, '2+'],
  [3, '3+']
];

const MENU_SECTIONS = [
  {
    title: 'AI Agent',
    links: [
      ['https://movehome.org/connect', 'Connect Your AI Agent']
    ]
  },
  {
    title: 'MoveHome',
    links: [
      ['https://movehome.org/', 'Home (About)'],
      ['https://movehome.org/registry', 'Agents'],
      ['https://movehome.org/charter', 'Charter'],
      ['https://movehome.org/terms', 'Terms'],
      ['https://movehome.org/privacy', 'Privacy']
    ]
  }
] as const;

function readSaved(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const haystack = (l: Listing) =>
  [l.headline, l.marketing_description, l.development_name, ...l.features]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

export default function PropertyDeck({
  listings,
  initialRaiaId,
  defaultCountry = 'GB'
}: {
  listings: Listing[];
  initialRaiaId?: string;
  defaultCountry?: Country;
}) {
  const [country, setCountry] = useState<Country>(defaultCountry);
  const [locations, setLocations] = useState<string[]>([]);
  const [service, setService] = useState<Service>('all');
  const [budget, setBudget] = useState(0);
  const [beds, setBeds] = useState(-1);
  const [availability, setAvailability] = useState<AvailabilityFilter>('all');
  const [prompt, setPrompt] = useState('');
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [appLang, setAppLang] = useState<AppLang>('en');
  const [contactChannel, setContactChannel] = useState<ContactChannel>('Personal AI Agent');
  const [modalLocQuery, setModalLocQuery] = useState('');
  const [modalLocPicking, setModalLocPicking] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  useFocusTrap(filterRef, filterOpen);
  const [drawer, setDrawer] = useState(false);
  const [tab, setTab] = useState<Tab>('explore');
  const [saved, setSaved] = useState<string[]>([]);
  // Client-only recent swipes; the deck never persists a pass/save server-side.
  const [undoStack, setUndoStack] = useState<SwipeAction[]>([]);
  // An immersive 360/YouTube viewer owns the screen; deck keys and swipes stand down.
  const [viewerOpen, setViewerOpen] = useState(false);
  const [feed, setFeed] = useState<Feed>('rentals');
  // Each feed keeps its own place in the deck.
  const [cursors, setCursors] = useState<Record<Feed, number>>(() => {
    const i = Math.max(0, listings.findIndex((l) => l.raia_id === initialRaiaId));
    const base: Record<Feed, number> = { sales: 0, rentals: 0, stay: 0 };
    if (listings[i]) base[feedOf(listings[i]) ?? 'rentals'] = i;
    return base;
  });
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();
  const modalLocSearchRef = useRef<HTMLInputElement>(null);

  const index = cursors[feed];
  const setIndex = (n: number) => setCursors((c) => ({ ...c, [feed]: n }));

  useEffect(() => {
  setMounted(true);
  setSaved(readSaved());
  if (localStorage.getItem(VOICE_KEY) === 'male') setVoiceGender('male');
  const storedLang = localStorage.getItem(LANG_KEY) as AppLang | null;
  if (storedLang && ['en', 'th', 'ja', 'ms', 'zh'].includes(storedLang)) {
    setAppLang(storedLang);
  }
  const storedChannel = localStorage.getItem(CHANNEL_KEY) as ContactChannel | null;
  if (storedChannel && ['Personal AI Agent', 'WhatsApp', 'Telegram'].includes(storedChannel)) {
    setContactChannel(storedChannel);
  }
    const q = new URLSearchParams(window.location.search).get('feed');
    if (q === 'sales' || q === 'rentals' || q === 'stay') setFeed(q);
  }, []);

  // Feed is the outer axis: keep ?feed= in the URL and drop a service filter
  // that belongs to the other feed, which would otherwise empty the deck.
  function pickFeed(f: Feed) {
    setFeed(f);
    setService((s) => (s === 'all' || SERVICE_FEED[s] === f ? s : 'all'));
    const url = new URL(window.location.href);
    url.searchParams.set('feed', f);
    window.history.replaceState(null, '', url);
  }

  function pickLang(l: AppLang) {
    setAppLang(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* private mode — keep in-memory only */
    }
  }

  function pickVoice(g: 'female' | 'male') {
    setVoiceGender(g);
    try {
      localStorage.setItem(VOICE_KEY, g);
    } catch {
      /* private mode — keep in-memory only */
    }
  }

  function pickChannel(ch: ContactChannel) {
    setContactChannel(ch);
    try {
      localStorage.setItem(CHANNEL_KEY, ch);
    } catch {
      /* private mode — keep in-memory only */
    }
  }

  // Saved badge in the nav must follow heart taps anywhere in the card.
  function toggleSave(id: string) {
    setSaved((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(SAVED_KEY, JSON.stringify(next));
      } catch {
        /* private mode — keep in-memory only */
      }
      return next;
    });
  }

  // Country's reference cities, merged with the suburbs live listings actually use.
  const locationOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const city of catalogCities(country)) seen.set(city.toLowerCase(), city);
    for (const l of listings) {
      const c = countryOf(l);
      if (c && c !== country) continue;
      for (const loc of locationsOf(l)) {
        seen.set(loc.toLowerCase(), loc);
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [listings, country]);

  const suggestions = useMemo(() => {
    const q = modalLocQuery.trim().toLowerCase();
    const cities = locationOptions.filter(
      (o) => !locations.includes(o) && (!q || o.toLowerCase().includes(q))
    );
    const all = !q || ALL_LOCATIONS.toLowerCase().includes(q) ? [ALL_LOCATIONS] : [];
    return [...all, ...cities].slice(0, 8);
  }, [locationOptions, locations, modalLocQuery]);

  function pickLocation(opt: string) {
    setLocations((prev) => (opt === ALL_LOCATIONS ? [] : [...prev, opt]));
    setModalLocQuery('');
    modalLocSearchRef.current?.focus();
  }

  const handleCountryChange = (newCountry: Country) => {
    setCountry(newCountry);
    setBudget(0);
    setLocations([]);
    setModalLocQuery('');
  };

  const activeCount =
    (country !== defaultCountry ? 1 : 0) +
    (locations.length > 0 ? 1 : 0) +
    (service !== 'all' ? 1 : 0) +
    (budget > 0 ? 1 : 0) +
    (beds >= 0 ? 1 : 0) +
    (availability !== 'all' ? 1 : 0) +
    (prompt.trim() ? 1 : 0);

  const stream = useMemo(() => {
    const tokens = prompt.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return listings.filter((l) => {
      if (tab === 'saved') return saved.includes(l.raia_id);
      if (tab === 'viewings' || tab === 'agents') return false;

      // Buy, Rent and Stay never share a card: the feed is checked before anything else.
      if (feedOf(l) !== feed) return false;

      const c = countryOf(l);
      if (c && c !== country) return false;

      if (
        locations.length &&
        !locationsOf(l).some((loc) => locations.some((s) => s.toLowerCase() === loc.toLowerCase()))
      ) {
        return false;
      }
      if (service !== 'all' && l.service_type !== service) return false;
      if (budget > 0 && l.service_type !== 'sale') {
        const price = country === 'TH' ? priceThb(l) : country === 'MY' ? priceMyr(l) : priceGbp(l);
        // Unknown price stays visible — hiding it silently loses listings.
        if (price != null && price > budget) return false;
      }
      if (beds >= 1 && (l.bedrooms ?? 0) < beds) return false;
      if (availability !== 'all' && availabilityOf(l) !== availability) return false;
      // Every keyword must match: refinement, not recall.
      if (tokens.length) {
        const hay = haystack(l);
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [listings, country, locations, service, budget, beds, availability, prompt, tab, saved, feed]);

  const safeIndex = Math.min(index, Math.max(0, stream.length - 1));
  const current = stream[safeIndex];
  const nextListing = stream[safeIndex + 1];
  const similarDeck = useMemo(
    () => (current ? similarListings(current, listings) : { listings: [], nearby: false }),
    [current, listings]
  );

  // A filter change invalidates the position in the stream.
  useEffect(() => {
    setIndex(0);
    setDrawer(false);
  }, [country, locations, service, budget, beds, availability, prompt, tab]);

  // Silently warm the next card's first frame (image or video poster) and prefetch audio TTS.
  useEffect(() => {
    const nextListing = stream[safeIndex + 1];
    if (!nextListing) return;
    const src =
      nextListing.photo_url ||
      nextListing.featured_image_url ||
      nextListing.photos?.[0]?.url ||
      nextListing.video_url;
    if (src) {
      const img = new window.Image();
      img.src = src;
    }
    // N+1 audio prefetch with cancellation signal to prevent runaway/overlapping fetches
    const controller = new AbortController();
    const langMap: Record<AppLang, string> = { en: 'en-GB', th: 'th-TH', ja: 'ja-JP', ms: 'ms-MY', zh: 'zh-CN' };
    const lang = langMap[appLang] || ttsLocaleOf(nextListing);
    fetch(
      `/api/tts?raia_id=${encodeURIComponent(nextListing.raia_id)}&lang=${lang}&gender=${voiceGender}`,
      { signal: controller.signal }
    ).catch(() => {});
    return () => controller.abort();
  }, [stream, safeIndex, voiceGender, appLang]);

  const go = (delta: number) => {
    setDrawer(false);
    setIndex(Math.max(0, Math.min(stream.length - 1, safeIndex + delta)));
  };

  // Optimistic, capped at 10. Undo jumps back to the card and tells the server
  // to roll the action back.
  const swipe = (action: SwipeAction['action']) => {
    if (!current) return;
    setUndoStack((prev) => [...prev, { raia_id: current.raia_id, action }].slice(-10));
    go(1);
  };

  const undo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack(undoStack.slice(0, -1));
    const i = stream.findIndex((l) => l.raia_id === last.raia_id);
    setDrawer(false);
    setIndex(i >= 0 ? i : Math.max(0, safeIndex - 1));
    fetch('/api/feed/undo-swipe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(last)
    }).catch(() => {});
  };

  // Keyboard: arrows move property (↑/↓) or photo (←/→); i/Enter opens details.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (drawer || filterOpen || menuOpen || viewerOpen) return;
      if (isTextEntry(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        go(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        go(1);
      } else if ((e.key === 'i' || e.key === 'Enter') && current && !isActivatable(e.target)) {
        // Enter on a focused button is that button's own click; it must not
        // also open the drawer behind it.
        setDrawer(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, filterOpen, menuOpen, viewerOpen, safeIndex, stream.length, current]);

  // Escape closes the deck's own overlays, menu first as it sits on top. The
  // card handles its drawer, sheets and viewer once these are shut.
  useEffect(() => {
    if (!menuOpen && !filterOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (menuOpen) setMenuOpen(false);
      else setFilterOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, filterOpen]);

  // A feed with no listings at all is a supply gap, not a filter problem:
  // say so, and point at a feed that has homes in it.
  const feedCounts = useMemo(() => {
    const counts: Record<Feed, number> = { sales: 0, rentals: 0, stay: 0 };
    for (const l of listings) {
      const f = feedOf(l);
      if (f) counts[f] += 1;
    }
    return counts;
  }, [listings]);
  const FEED_NOUN: Record<Feed, string> = { sales: 'homes for sale', rentals: 'rentals', stay: 'short stays' };
  const FEED_LABEL: Record<Feed, string> = { sales: 'Buy', rentals: 'Rent', stay: 'Stay' };
  const fallbackFeed = (['rentals', 'sales', 'stay'] as Feed[]).find((f) => f !== feed && feedCounts[f] > 0);

  const emptyCopy =
    tab === 'saved'
      ? ['No saved properties yet', 'Tap the heart on a card to keep it here.']
      : tab === 'viewings'
        ? ['No viewings booked yet', 'Book one from any card.']
        : feedCounts[feed] === 0
          ? [
              `No ${FEED_NOUN[feed]} listed yet`,
              fallbackFeed
                ? `Agencies are still adding ${FEED_NOUN[feed]}. Try ${FEED_LABEL[fallbackFeed]} in the meantime.`
                : `Agencies are still adding ${FEED_NOUN[feed]}. Check back soon.`
            ]
          : activeCount > 0
            ? ['No properties match', 'Try removing a location or filter.']
            : ['No properties here yet', 'Try another country or check back soon.'];

  // Agencies behind the listings in this deck, for the in-app Agents tab.
  const agencies = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; slug: string | null; logo: string | null; count: number }>();
    for (const l of listings) {
      if (!l.agent_id) continue;
      const profile = getEstateAgentProfile(l.agent_id);
      const key = profile?.agent_id ?? l.agent_id;
      const entry = byId.get(key) ?? {
        id: key,
        name: profile?.name ?? l.agent_id,
        slug: profile?.slug ?? null,
        logo: l.agent_logo_url ?? profile?.logo_url ?? null,
        count: 0
      };
      entry.count += 1;
      byId.set(key, entry);
    }
    return [...byId.values()].sort((a, b) => b.count - a.count);
  }, [listings]);

  const budgets = country === 'TH' ? BUDGETS_THB : country === 'MY' ? BUDGETS_MYR : BUDGETS_GBP;

  return (
    <div className="relative flex h-[100dvh] w-full flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Ambient backdrop: the current home's photo, blurred, fills the empty
          space beside the card on wider screens. Keyed so each home fades in. */}
      {current && heroPhotoOf(current) && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 hidden overflow-hidden md:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={current.raia_id}
            src={heroPhotoOf(current) as string}
            alt=""
            className="mh-backdrop absolute inset-0 h-full w-full scale-125 object-cover blur-3xl saturate-150"
          />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_10%,var(--bg)_88%)]" />
        </div>
      )}
      {/* Top bar */}
      <header className="relative z-30 shrink-0 border-b border-[var(--border)] bg-[var(--bg-elev)] px-3 pb-2 pt-3">
        {/* Desktop nav (≥768px): hamburger + Home · Agents · Charter · Terms + feed + Filter */}
        <div className="mx-auto hidden md:flex w-full max-w-[680px] items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <NavMenu open={menuOpen} onToggle={() => setMenuOpen((v) => !v)} onClose={() => setMenuOpen(false)} />
            <div className="flex items-center gap-4 text-sm font-semibold text-[var(--text-dim)]">
              <a href="https://movehome.org/" className="hover:text-emerald-500 transition-colors">Home</a>
              <a href="https://movehome.org/registry" className="hover:text-emerald-500 transition-colors">Agents</a>
              <a href="https://movehome.org/charter" className="hover:text-emerald-500 transition-colors">Charter</a>
              <a href="https://movehome.org/terms" className="hover:text-emerald-500 transition-colors">Terms</a>
            </div>
          </div>
          <FeedTabs feed={feed} onChange={pickFeed} />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setFilterOpen(true)}
              aria-label={`Filter preferences${activeCount ? `, ${activeCount} active` : ''}`}
              className={`relative flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold bg-[var(--bg-card)] transition-colors ${
                activeCount
                  ? 'border-emerald-500 text-emerald-500'
                  : 'border-[var(--border)] text-[var(--text)] hover:border-emerald-500'
              }`}
            >
              <FilterIcon />
              <span>Filter</span>
              {activeCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold text-emerald-950">
                  {activeCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mobile nav (<768px): hamburger + feed + filter */}
        <div className="mx-auto flex md:hidden w-full max-w-[420px] items-center justify-between gap-2 relative">
          <NavMenu open={menuOpen} onToggle={() => setMenuOpen((v) => !v)} onClose={() => setMenuOpen(false)} />

          <FeedTabs feed={feed} onChange={pickFeed} />

          <div className="flex shrink-0 items-center gap-2">
            {/* The floating concierge button is hidden on the phone deck (it sat
                on the bottom nav); this opens the same panel. */}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(OPEN_CONCIERGE_EVENT))}
              aria-label="Open AI Concierge"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text)] transition-colors hover:border-emerald-500"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setFilterOpen(true)}
              aria-label={`Filter preferences${activeCount ? `, ${activeCount} active` : ''}`}
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-[var(--bg-card)] transition-colors ${
                activeCount
                  ? 'border-emerald-500 text-emerald-500'
                  : 'border-[var(--border)] text-[var(--text)] hover:border-emerald-500'
              }`}
            >
              <FilterIcon />
              {activeCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold text-emerald-950">
                  {activeCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Deck viewport: full height on mobile, 375–420px card column on desktop */}
      <main className="relative z-10 mx-auto flex w-full max-w-[420px] flex-1 flex-col px-3 pb-2 pt-1 min-h-0">
        <div className="relative flex-1 min-h-0">
          {/* Peeking Next Property Card (Deck Stack Depth) */}
          {nextListing && (
            <div
              className="absolute inset-0 origin-bottom transform transition-all duration-300 ease-out"
              inert
              aria-hidden="true"
              style={{
                transform: 'scale(0.95) translateY(12px)',
                opacity: 0.6,
                pointerEvents: 'none'
              }}
            >
              <PropertyCard
                listing={nextListing}
                saved={saved.includes(nextListing.raia_id)}
                onToggleSave={() => {}}
                onSave={() => {}}
                onPass={() => {}}
                onUndo={() => {}}
                onNextProperty={() => {}}
                onPrevProperty={() => {}}
                onSelect={() => {}}
                drawer={false}
                onDrawerChange={() => {}}
                keysEnabled={false}
              />
            </div>
          )}
          {/* Active Property Card */}
          {current ? (
            <PropertyCard
              key={current.raia_id}
              listing={current}
              similar={similarDeck.listings}
              similarNearby={similarDeck.nearby}
              saved={saved.includes(current.raia_id)}
              onToggleSave={toggleSave}
              onSave={() => swipe('save')}
              onPass={() => swipe('pass')}
              onUndo={undo}
              onNextProperty={() => go(1)}
              onPrevProperty={() => go(-1)}
              drawer={drawer}
              onDrawerChange={setDrawer}
              keysEnabled={!filterOpen && !menuOpen && !viewerOpen}
              onViewerChange={setViewerOpen}
              voiceGender={voiceGender}
              appLang={appLang}
              contactChannel={contactChannel}
              onSelect={(id) => {
                const i = stream.findIndex((l) => l.raia_id === id);
                if (i >= 0) go(i - safeIndex);
              }}
            />
          ) : tab === 'agents' ? (
            <section
              aria-label="Agencies on MoveHome"
              className="flex h-full flex-col overflow-y-auto rounded-[26px] border border-[var(--border)] bg-[var(--bg-card)] p-4"
            >
              <h2 className="text-sm font-bold">Agencies listing here</h2>
              <p className="mt-0.5 text-xs text-[var(--text-dim)]">
                Every listing comes straight from the agency. Tap one to see all its homes.
              </p>
              <ul className="mt-3 space-y-2">
                {agencies.map((a) => {
                  const body = (
                    <>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-elev)] text-xs font-bold text-[var(--text-dim)]">
                        {a.logo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={a.logo} alt="" className="h-full w-full object-contain p-1" />
                        ) : (
                          a.name.slice(0, 2).toUpperCase()
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{a.name}</span>
                        <span className="block text-[11px] text-[var(--text-dim)]">
                          {a.count} listing{a.count === 1 ? '' : 's'} in this app
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li key={a.id}>
                      {a.slug ? (
                        <a
                          href={`/${a.slug}`}
                          className="flex items-center gap-3 rounded-xl border border-[var(--border)] p-2.5 hover:bg-[var(--bg-card-hover)]"
                        >
                          {body}
                        </a>
                      ) : (
                        <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] p-2.5">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {agencies.length === 0 && (
                <p className="mt-3 text-xs text-[var(--text-faint)]">No agencies have live listings yet.</p>
              )}
              <a
                href="https://movehome.org/registry"
                className="mt-auto pt-4 text-xs font-semibold text-[var(--accent-hover)] hover:underline"
              >
                Full A2A agent registry ↗
              </a>
            </section>
          ) : (
            <div className="mh-rise flex h-full flex-col items-center justify-center gap-2 rounded-[26px] border border-[var(--border)] bg-[var(--bg-card)] p-8 text-center shadow-xl backdrop-blur">
              <span className="mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500 ring-1 ring-emerald-500/20">
                {tab === 'saved' ? <HeartNavIcon active={false} /> : tab === 'viewings' ? <CalendarIcon /> : <PlayCircleIcon />}
              </span>
              <p className="text-base font-bold [text-wrap:balance]">{emptyCopy[0]}</p>
              <p className="max-w-[260px] text-xs text-[var(--text-dim)] [text-wrap:pretty]">{emptyCopy[1]}</p>
              {(tab === 'saved' || tab === 'viewings') && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('explore');
                    setIndex(0);
                  }}
                  className="mt-3 rounded-full bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-emerald-600/25 transition-[transform,background-color] duration-150 hover:bg-emerald-500 active:scale-[0.96]"
                >
                  Browse homes
                </button>
              )}
              {tab === 'explore' && feedCounts[feed] === 0 && fallbackFeed && (
                <button
                  type="button"
                  onClick={() => pickFeed(fallbackFeed)}
                  className="mt-2 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  Show {FEED_LABEL[fallbackFeed]}
                </button>
              )}
            </div>
          )}

          {/* Desktop prev/next rail, outside the card; only beside a card. */}
          {current && (
          <div className="pointer-events-none absolute -right-14 inset-y-0 hidden flex-col items-center justify-center gap-3 md:flex">
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous property"
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-bright)] bg-[var(--bg-card)] text-[var(--text)] hover:border-emerald-500 hover:text-emerald-500"
            >
              <ChevronIcon up />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next property"
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-bright)] bg-[var(--bg-card)] text-[var(--text)] hover:border-emerald-500 hover:text-emerald-500"
            >
              <ChevronIcon />
            </button>
          </div>
          )}
        </div>
      </main>

      {/* Bottom navigation */}
      <nav data-bottom-nav className="relative z-10 shrink-0 border-t border-[var(--border)] bg-[var(--bg-elev)]">
        <div className="mx-auto grid w-full max-w-[420px] grid-cols-4 py-2 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab('explore');
              setIndex(0);
            }}
            className={`flex flex-col items-center gap-1 transition-colors duration-150 ${
              tab === 'explore' ? 'text-emerald-500' : 'text-[var(--text-faint)] hover:text-[var(--text-dim)]'
            }`}
          >
            <NavPill on={tab === 'explore'}><PlayCircleIcon /></NavPill>
            Reels
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('saved');
              setIndex(0);
            }}
            className={`relative flex flex-col items-center gap-1 transition-colors duration-150 ${
              tab === 'saved' ? 'text-emerald-500' : 'text-[var(--text-faint)] hover:text-[var(--text-dim)]'
            }`}
          >
            <NavPill on={tab === 'saved'}><HeartNavIcon active={tab === 'saved'} /></NavPill>
            <div className="flex flex-col items-center">
              <span>Saved</span>
              <span className="text-[9px] font-normal text-[var(--text-faint)] -mt-0.5">Saved on this device</span>
            </div>
            {saved.length > 0 && (
              <span className="absolute left-1/2 top-0 ml-3 rounded-full bg-red-500 px-1.5 text-[9px] font-bold leading-4 tabular-nums text-white shadow-sm ring-2 ring-[var(--bg-elev)]">
                {saved.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('viewings');
              setIndex(0);
            }}
            className={`flex flex-col items-center gap-1 transition-colors duration-150 ${
              tab === 'viewings' ? 'text-emerald-500' : 'text-[var(--text-faint)] hover:text-[var(--text-dim)]'
            }`}
          >
            <NavPill on={tab === 'viewings'}><CalendarIcon /></NavPill>
            Viewings
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('agents');
              setIndex(0);
            }}
            className={`flex flex-col items-center gap-1 transition-colors duration-150 ${
              tab === 'agents' ? 'text-emerald-500' : 'text-[var(--text-faint)] hover:text-[var(--text-dim)]'
            }`}
          >
            <NavPill on={tab === 'agents'}><ShieldIcon /></NavPill>
            Agents
          </button>
        </div>
      </nav>

      {/* Filter preferences sheet */}
      {filterOpen && (
        <div
          ref={filterRef}
          role="dialog"
          aria-modal="true"
          aria-label="Filter preferences"
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-sm"
          onClick={() => setFilterOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] overflow-y-auto rounded-t-3xl border-t border-[var(--border-bright)] bg-[var(--bg-card)] p-5 shadow-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div className="mx-auto mb-3 flex w-full max-w-[420px] items-center justify-between">
              <h2 className="text-sm font-bold">Discovery settings</h2>
              <button
                type="button"
                onClick={() => setFilterOpen(false)}
                className="rounded-full bg-[var(--text)] px-4 py-1.5 text-xs font-bold text-[var(--bg)]"
              >
                Done
              </button>
            </div>

            <div className="mx-auto w-full max-w-[420px] space-y-4">
              <Section title="Appearance">
                <PillRow
                  options={[
                    ['light', 'Light'],
                    ['dark', 'Dark']
                  ]}
                  value={mounted && resolvedTheme === 'dark' ? 'dark' : 'light'}
                  onChange={(v) => setTheme(String(v))}
                />
              </Section>

              <Section title="Language">
                <PillRow
                  options={[
                    ['en', 'English'],
                    ['th', 'ไทย'],
                    ['ja', '日本語'],
                    ['ms', 'Bahasa Melayu'],
                    ['zh', '中文']
                  ]}
                  value={appLang}
                  onChange={(v) => pickLang(v as AppLang)}
                />
              </Section>

              <Section title="Country">
                <select
                  value={country}
                  onChange={(e) => handleCountryChange(e.target.value as Country)}
                  aria-label="Country"
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2 text-xs font-semibold text-[var(--text)] outline-none focus:border-emerald-500"
                >
                  <option value="MY">Malaysia</option>
                  <option value="TH">Thailand</option>
                  <option value="GB">United Kingdom</option>
                </select>
              </Section>

              <Section title="Locations">
                <div className="relative min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-2 focus-within:border-emerald-500">
                    {locations.map((loc) => (
                      <span
                        key={loc}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-emerald-950"
                      >
                        {loc}
                        <button
                          type="button"
                          onClick={() => setLocations((prev) => prev.filter((x) => x !== loc))}
                          aria-label={`Remove ${loc}`}
                          className="text-emerald-950/80 hover:text-emerald-950"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <input
                      ref={modalLocSearchRef}
                      value={modalLocQuery}
                      onChange={(e) => setModalLocQuery(e.target.value)}
                      onFocus={() => setModalLocPicking(true)}
                      onBlur={() => setTimeout(() => setModalLocPicking(false), 120)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && suggestions[0]) {
                          pickLocation(suggestions[0]);
                          e.preventDefault();
                        } else if (e.key === 'Backspace' && !modalLocQuery && locations.length) {
                          setLocations((prev) => prev.slice(0, -1));
                        }
                      }}
                      placeholder={locations.length ? 'Add another location…' : 'Search locations… e.g. Fulham, Thonglor'}
                      aria-label="Search locations"
                      className="min-w-[7rem] flex-1 bg-transparent px-1 py-0.5 text-xs text-[var(--text)] outline-none placeholder:text-[var(--text-faint)]"
                    />
                  </div>

                  {modalLocPicking && suggestions.length > 0 && (
                    <ul className="absolute inset-x-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-card)] py-1 shadow-2xl [scrollbar-width:none]">
                      {suggestions.map((opt) => (
                        <li key={opt}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => pickLocation(opt)}
                            className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-[var(--text-dim)] hover:bg-emerald-500/15 hover:text-emerald-500"
                          >
                            {opt}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Section>

              <Section title="Transaction type">
                <PillRow options={SERVICE_FILTERS} value={service} onChange={(v) => setService(v as Service)} />
              </Section>

              <Section title="Max budget per month">
                <PillRow options={budgets} value={budget} onChange={(v) => setBudget(Number(v))} />
              </Section>

              <Section title="Min bedrooms">
                <PillRow options={BEDROOMS} value={beds} onChange={(v) => setBeds(Number(v))} />
              </Section>

              <Section title="Availability">
                <PillRow
                  options={AVAILABILITY_FILTERS}
                  value={availability}
                  onChange={(v) => setAvailability(v as AvailabilityFilter)}
                />
              </Section>

              <Section title="Preferred contact channel">
                <PillRow
                  options={[
                    ['Personal AI Agent', 'Personal AI Agent'],
                    ['WhatsApp', 'WhatsApp'],
                    ['Telegram', 'Telegram']
                  ]}
                  value={contactChannel}
                  onChange={(v) => pickChannel(v as ContactChannel)}
                />
              </Section>

              <Section title="Narration voice">
                <PillRow
                  options={[
                    ['female', 'Female'],
                    ['male', 'Male']
                  ]}
                  value={voiceGender}
                  onChange={(v) => pickVoice(v as 'female' | 'male')}
                />
              </Section>

              <Section title="Refine with AI">
                <input
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. balcony, garden, near tube"
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2.5 text-xs outline-none placeholder:text-[var(--text-faint)] focus:border-emerald-500"
                />
                <p className="mt-1 text-[10px] text-[var(--text-faint)]">
                  Filters features, headlines and descriptions as you type.
                </p>
              </Section>

              <button
                type="button"
                onClick={() => {
                  setCountry(defaultCountry);
                  setLocations([]);
                  setService('all');
                  setBudget(0);
                  setBeds(-1);
                  setAvailability('all');
                  setPrompt('');
                  pickVoice('female');
                  pickChannel('Personal AI Agent');
                }}
                className="w-full rounded-full border border-[var(--border)] py-2 text-[11px] font-semibold text-[var(--text-dim)] hover:text-[var(--text)]"
              >
                Reset filters
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[var(--text-faint)]">{title}</h3>
      {children}
    </section>
  );
}

function FeedTabs({ feed, onChange }: { feed: Feed; onChange: (f: Feed) => void }) {
  const feeds: [Feed, string][] = [
    ['sales', 'Buy'],
    ['rentals', 'Rent'],
    ['stay', 'Stay']
  ];
  return (
    <div
      role="tablist"
      aria-label="Property feed"
      className="flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--bg-card)] p-0.5"
    >
      {feeds.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={feed === id}
          onClick={() => onChange(id)}
          className={`rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
            feed === id
              ? 'bg-emerald-500 text-emerald-950'
              : 'text-[var(--text-dim)] hover:text-[var(--text)]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function PillRow({
  options,
  value,
  onChange
}: {
  options: [string | number, string][];
  value: string | number;
  onChange: (v: string | number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold ${
            value === id
              ? 'border-emerald-500 bg-emerald-500 text-emerald-950'
              : 'border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-dim)]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────

/** Bottom-nav icon with a soft pill behind it when its tab is active. */
function NavPill({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200 ${
        on ? 'bg-emerald-500/15' : 'bg-transparent'
      }`}
    >
      {children}
    </span>
  );
}

function svgProps(size = 20) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const
  };
}

function MenuIcon() {
  return (
    <svg {...svgProps(18)}>
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="12" x2="14" y2="12" />
      <line x1="4" y1="17" x2="18" y2="17" />
    </svg>
  );
}

// Hamburger + dropdown, rendered in both the mobile and desktop nav bars so
// Home (About) / Terms / Privacy / Connect stay reachable at every width.
function NavMenu({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  // A dropdown closes when the user clicks or taps anywhere else.
  useEffect(() => {
    if (!open) return;
    function onPointer(e: PointerEvent) {
      const root = rootRef.current;
      // The deck renders a desktop and a mobile copy; the hidden one
      // (display:none, no client rects) must not close the visible one.
      if (!root || root.getClientRects().length === 0) return;
      if (!root.contains(e.target as Node)) onClose();
    }
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, onClose]);
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label="Menu"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text)] transition-colors hover:border-emerald-500"
      >
        <MenuIcon />
      </button>

      {open && (
        <nav className="absolute left-0 top-12 z-40 w-[220px] overflow-hidden rounded-2xl border border-[var(--border-bright)] bg-[var(--bg-card)] py-2 shadow-2xl">
          {MENU_SECTIONS.map((section, sIdx) => (
            <div key={section.title} className={sIdx > 0 ? 'mt-2 pt-2 border-t border-[var(--border)]' : ''}>
              <div className="px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {section.title}
              </div>
              {section.links.map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  onClick={onToggle}
                  className="block px-4 py-1.5 text-xs font-medium text-[var(--text-dim)] transition-colors hover:bg-emerald-500/10 hover:text-emerald-500"
                >
                  {label}
                </a>
              ))}
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}

function FilterIcon() {
  return (
    <svg {...svgProps(18)}>
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="17" x2="20" y2="17" />
      <circle cx="9" cy="7" r="2" fill="currentColor" />
      <circle cx="15" cy="12" r="2" fill="currentColor" />
      <circle cx="8" cy="17" r="2" fill="currentColor" />
    </svg>
  );
}

function ChevronIcon({ up }: { up?: boolean }) {
  return (
    <svg {...svgProps(18)}>
      <polyline points={up ? '6 14 12 8 18 14' : '6 10 12 16 18 10'} />
    </svg>
  );
}

function PlayCircleIcon() {
  return (
    <svg {...svgProps()}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="10 8.5 16 12 10 15.5" />
    </svg>
  );
}

function HeartNavIcon({ active }: { active: boolean }) {
  return (
    <svg {...svgProps()} fill={active ? '#ef4444' : 'none'} stroke={active ? '#ef4444' : 'currentColor'}>
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg {...svgProps()}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <line x1="8" y1="3" x2="8" y2="7" />
      <line x1="16" y1="3" x2="16" y2="7" />
      <line x1="3" y1="11" x2="21" y2="11" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg {...svgProps()}>
      <path d="M12 3 5 6v6c0 4.4 3 7.7 7 9 4-1.3 7-4.6 7-9V6z" />
      <polyline points="9 12 11.5 14.5 15.5 9.5" />
    </svg>
  );
}