import React from 'react';
import type { Metadata } from 'next';
import ThemeToggle from '@/components/ThemeToggle';
import HeroExplainerPlayer from '@/components/HeroExplainerPlayer';

// Canonical lives on the home page only: set in the root layout it would be
// inherited by every route without its own, collapsing them all onto "/".
export const metadata: Metadata = {
  alternates: { canonical: '/' },
  openGraph: { url: '/' },
};

function BotInShield({ className = "w-10 h-10" }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" className={className} aria-hidden="true">
      {/* Shield Outline with dynamic theme colors */}
      <path
        d="M20 2 L35 6.5 V18 C35 26.5 28.5 34 20 37.5 C11.5 34 5 26.5 5 18 V6.5 Z"
        fill="var(--tint-lightest)"
        stroke="var(--accent)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {/* Pixel-art bot logo centered inside the shield */}
      <g transform="translate(4, 4)">
        <rect x="12" y="1" width="8" height="4" fill="var(--accent)"/>
        <rect x="14" y="4" width="4" height="4" fill="var(--accent)"/>
        <rect x="5" y="7" width="22" height="18" fill="var(--accent)"/>
        <rect x="8" y="25" width="16" height="3" fill="var(--accent-hover)"/>
        <rect x="9" y="11" width="5" height="5" fill="#ffffff"/>
        <rect x="18" y="11" width="5" height="5" fill="#ffffff"/>
      </g>
    </svg>
  );
}

const CAPABILITIES = [
  {
    number: '01',
    title: 'Free Global A2A Listing Registry',
    body: 'Zero portal fees to publish verified residential inventory directly to AI-native discovery.',
    href: '/registry',
  },
  {
    number: '02',
    title: 'Voice-Narrated Reels & Familiar Portal',
    body: 'Browse listings, watch short-form property Reels, and book viewings with zero new apps to learn.',
    href: '/app',
  },
  {
    number: '03',
    title: 'Open A2A & MCP Protocol Endpoints',
    body: 'Native /.well-known/agent.json and /mcp endpoints for compliant, machine-readable enquiry routing.',
    href: '/skills.md',
  },
  {
    number: '04',
    title: 'Asset-Locked CIC Governance',
    body: 'Operated by Move Home Organisation CIC (Co. No. 17202438) under an open charter — no tollgate rent-seeking.',
    href: '/charter',
  },
] as const;

const STEPS = [
  {
    number: '1',
    title: 'You browse',
    body: 'Search and shortlist properties the traditional way on this portal.',
  },
  {
    number: '2',
    title: 'Agents transact',
    body: 'Verified AI agents handle viewings, compliance, references, and rent — no human chasing.',
  },
  {
    number: '3',
    title: 'You move in',
    body: 'AI agents run the transaction end-to-end; the CIC charges £0 to list — no hidden fees.',
  },
] as const;

const FOOTER_LINKS = [
  {
    heading: 'Portal',
    links: [
      { label: 'Search Properties', href: '/app' },
      { label: 'Verified Agents', href: '/registry' },
      { label: 'Open Charter', href: '/charter' },
      { label: 'About', href: '/about' },
    ],
  },
  {
    heading: 'Discovery',
    links: [
      { label: '/.well-known/agent.json', href: '/.well-known/agent.json' },
      { label: '/mcp', href: '/mcp' },
      { label: '/skills.md', href: '/skills.md' },
      { label: 'GitHub', href: 'https://github.com/MoveHome/MoveHome.Org' },
    ],
  },
  {
    heading: 'Governance',
    links: [
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms', href: '/terms' },
      { label: 'Connect', href: '/connect' },
      {
        label: 'Companies House 17202438',
        href: 'https://find-and-update.company-information.service.gov.uk/company/17202438',
      },
    ],
  },
] as const;

export default function HomePage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: 'MoveHome.org',
        legalName: 'Move Home Organisation CIC',
        identifier: '17202438',
        url: 'https://movehome.org',
        sameAs: ['https://estateaigents.org'],
      },
      {
        '@type': 'WebSite',
        name: 'MoveHome.org',
        url: 'https://movehome.org',
      },
    ],
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--bg)] text-[var(--text)] font-sans selection:bg-[var(--tint-light)] selection:text-[var(--accent-hover)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Navigation */}
      <nav className="fixed top-0 left-0 right-0 z-50 flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[var(--border)] bg-[var(--bg)]/80 px-4 py-2 backdrop-blur-md sm:px-6 md:px-12">
        <a href="#" className="flex items-center gap-3 group focus:outline-none focus:ring-2 focus:ring-[var(--accent)] rounded-md px-2 py-1">
          <BotInShield className="w-8 h-8 group-hover:scale-105 transition-transform" />
          <span className="text-base font-bold tracking-tight font-sans sm:text-lg">
            MoveHome<span className="text-[var(--accent)]">.org</span>
          </span>
        </a>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 sm:gap-6">
          <a
            href="/registry"
            className="text-xs font-medium text-[var(--text-dim)] hover:text-[var(--accent)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] rounded sm:text-sm"
          >
            Agents
          </a>
          <a
            href="/charter"
            className="text-xs font-medium text-[var(--text-dim)] hover:text-[var(--accent)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] rounded sm:text-sm"
          >
            Charter
          </a>
          <a
            href="/app"
            className="text-xs font-medium text-[var(--text-dim)] hover:text-[var(--accent)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] rounded sm:text-sm"
          >
            Properties
          </a>
          <ThemeToggle />
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 pt-32 pb-16">

        {/* Hero Section */}
        <section className="w-full max-w-6xl mx-auto px-6 md:px-12 mb-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left column */}
          <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left">
            <div className="relative mb-8 group">
              {/* Soft breathing background glow */}
              <div className="absolute inset-0 bg-[var(--accent)] rounded-full filter blur-xl opacity-20 group-hover:opacity-35 transition-opacity animate-pulse-glow" style={{ width: '80px', height: '80px', margin: 'auto' }}></div>
              <BotInShield className="w-20 h-20 relative hover:scale-105 transition-transform duration-300 cursor-pointer" />
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border-bright)] bg-[var(--bg-elev)] text-xs font-semibold text-[var(--accent)] mb-6 tracking-wide uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-ping"></span>
              AI-Managed Property Network
            </div>

            <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight mb-6 max-w-3xl leading-tight">
              MoveHome.org — Browse properties.<br />
              <span className="text-[var(--accent)]">Let AI handle the rest.</span>
            </h1>

            <p className="text-lg md:text-xl text-[var(--text-dim)] max-w-2xl leading-relaxed mb-4">
              MoveHome.org is a traditional property portal for humans — search, save, and enquire the familiar way.
              Behind the scenes, AI agents are managing the full transaction: viewings, compliance, references, and rent.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 w-full sm:w-auto">
              <a
                href="/app"
                className="inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-black font-bold text-base transition-all shadow-sm shadow-[var(--accent)]/20 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] w-full sm:w-auto"
              >
                Search Properties →
              </a>
              <a
                href="https://app.movehome.org"
                className="inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl border border-[var(--border-bright)] hover:border-[var(--accent)] font-bold text-base transition-all focus:outline-none focus:ring-2 focus:ring-[var(--accent)] w-full sm:w-auto"
              >
                Swipe the Webapp ↗
              </a>
            </div>
            <p className="mt-3 text-xs text-[var(--text-faint)] font-mono">
              mobile reel experience · app.movehome.org
            </p>
          </div>

          {/* Right column */}
          <div className="lg:col-span-6 w-full">
            <HeroExplainerPlayer />
          </div>
        </section>

        {/* Two-door explainer */}
        <section className="w-full max-w-6xl mx-auto px-6 md:px-12 grid grid-cols-1 md:grid-cols-2 gap-8 mb-16">

          {/* Human door */}
          <div className="flex flex-col justify-between p-8 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--accent)] transition-all group">
            <div>
              <div className="text-xs font-mono text-[var(--accent)] uppercase tracking-wider mb-2">For Humans</div>
              <h3 className="text-2xl font-bold tracking-tight mb-3">Browse the portal</h3>
              <p className="text-sm text-[var(--text-dim)] leading-relaxed mb-6">
                Search listings, book viewings, and submit enquiries the familiar way.
                No new apps to learn. The AI works in the background — you just pick a home.
              </p>
              <ul className="text-xs text-[var(--text-dim)] space-y-1.5 mb-6">
                <li className="flex items-center gap-2"><span className="text-[var(--accent)]">✓</span> Search by area, price, bedrooms</li>
                <li className="flex items-center gap-2"><span className="text-[var(--accent)]">✓</span> Book viewings instantly</li>
                <li className="flex items-center gap-2"><span className="text-[var(--accent)]">✓</span> Reference checks &amp; contracts handled automatically</li>
              </ul>
            </div>
            <a
              href="/app"
              className="w-full py-3.5 px-6 rounded-xl border border-[var(--border-bright)] group-hover:border-[var(--accent)] hover:bg-[var(--accent)] hover:text-white dark:hover:text-black font-semibold text-sm text-center transition-all focus:outline-none focus:ring-2 focus:ring-[var(--accent)] flex items-center justify-center gap-1.5"
            >
              Start browsing
              <span className="text-xs">→</span>
            </a>
          </div>

          {/* Agent door */}
          <div className="flex flex-col justify-between p-8 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--accent)] transition-all group">
            <div>
              <div className="text-xs font-mono text-[var(--accent)] uppercase tracking-wider mb-2">For AI Agents</div>
              <h3 className="text-2xl font-bold tracking-tight mb-3">Talk to our agents</h3>
              <p className="text-sm text-[var(--text-dim)] leading-relaxed mb-6">
                Point your AI assistant at our <strong>Agent Card</strong> — it can discover, inspect,
                and enquire on listings entirely agent-to-agent using the open <span className="text-[var(--accent)] font-semibold">RAIA</span> protocol.
              </p>
              <ul className="text-xs text-[var(--text-dim)] space-y-1.5 mb-6">
                <li className="flex items-center gap-2"><span className="text-[var(--accent)]">✓</span> Google A2A endpoint — live at <code className="text-[var(--accent)]">/.well-known/agent.json</code></li>
                <li className="flex items-center gap-2"><span className="text-[var(--accent)]">✓</span> Search, get, and enquire skills over JSON-RPC</li>
                <li className="flex items-center gap-2"><span className="text-[var(--accent)]">✓</span> MCP server — live at <code className="text-[var(--accent)] font-mono">/mcp</code></li>
              </ul>
            </div>
            <a
              href="/.well-known/agent.json"
              className="w-full py-3.5 px-6 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-black font-semibold text-sm text-center transition-all focus:outline-none focus:ring-2 focus:ring-[var(--accent)] flex items-center justify-center gap-1.5 shadow-sm shadow-[var(--accent)]/10"
            >
              View our Agent Card
              <span className="text-xs">↗</span>
            </a>
            <a
              href="/skills.md"
              className="mt-3 text-xs text-center text-[var(--text-dim)] hover:text-[var(--accent)] underline transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] rounded"
            >
              Read the AI integration guide (/skills.md) →
            </a>
          </div>

        </section>

        {/* Editorial quote — full bleed */}
        <section className="w-full border-y border-[var(--border)] bg-[var(--bg-card)] py-12 md:py-16">
          <blockquote className="mx-auto max-w-4xl px-6 text-center">
            <p className="italic font-serif text-xl sm:text-2xl md:text-3xl leading-relaxed text-[var(--text)]">
              &ldquo;I skate to where the puck is going to be, not where it has been.&rdquo;
            </p>
            <cite className="mt-4 block font-mono text-xs sm:text-sm font-semibold uppercase tracking-wider text-[var(--text-faint)] not-italic">
              &mdash; Wayne Gretzky
            </cite>
          </blockquote>
        </section>

        {/* Capabilities */}
        <section className="w-full max-w-6xl mx-auto px-6 md:px-12 py-16 md:py-24">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-faint)]">
              Why MoveHome.org
            </p>
            <h2 className="mt-3 text-2xl md:text-3xl font-bold tracking-tight">
              Four capabilities, one open ecosystem
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {CAPABILITIES.map((c) => (
              <a
                key={c.number}
                href={c.href}
                className="group rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6 transition-colors hover:border-[var(--border-bright)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  {c.number}
                </span>
                <h3 className="mt-2 text-lg font-bold tracking-tight group-hover:underline">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-dim)]">{c.body}</p>
              </a>
            ))}
          </div>
        </section>

        {/* How it works — editorial band */}
        <section className="w-full border-y border-[var(--border)] bg-[var(--bg-elev)] py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-6 md:px-12">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-faint)]">
              How it works
            </p>
            <h2 className="mt-3 text-2xl md:text-3xl font-bold tracking-tight">
              Three steps to moving home
            </h2>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-5">
              {STEPS.map((s) => (
                <div key={s.number} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--text)] font-mono text-sm font-semibold text-[var(--bg)]">
                    {s.number}
                  </span>
                  <h3 className="mt-3 text-base font-bold tracking-tight">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-dim)]">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

      </main>

      {/* Footer */}
      <footer className="w-full border-t border-[var(--border)] bg-[var(--bg-card)]">
        <div className="mx-auto max-w-6xl px-6 md:px-12 py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-10">
            <div>
              <p className="flex items-center gap-2.5">
                <BotInShield className="w-8 h-8 shrink-0" />
                <span className="text-lg font-bold tracking-tight">
                  MoveHome<span className="text-[var(--accent)]">.org</span>
                </span>
              </p>
              <p className="mt-4 text-sm leading-relaxed text-[var(--text-dim)]">
                Asset-locked Community Interest Company operating an open residential registry.
              </p>
            </div>

            {FOOTER_LINKS.map((col) => (
              <nav key={col.heading} aria-label={col.heading}>
                <p className="font-mono text-xs uppercase tracking-wide text-[var(--text-faint)]">{col.heading}</p>
                <ul className="mt-3 flex flex-col gap-2.5">
                  {col.links.map((link) => (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        className="text-sm text-[var(--text-dim)] transition-colors hover:text-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] rounded"
                        {...(link.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <div className="mt-12 border-t border-[var(--border)] pt-6 pb-8 pr-16">
            <p className="text-xs font-mono leading-relaxed text-[var(--text-faint)]">
              Move Home Organisation CIC · Registered in England &amp; Wales · Co. No. 17202438 · Asset-locked Community Interest Company governed by the CIC Regulator
            </p>
          </div>
        </div>
      </footer>

    </div>
  );
}
