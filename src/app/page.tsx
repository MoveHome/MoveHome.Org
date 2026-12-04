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
      <main className="flex-1 pt-32 pb-16 px-6 md:px-12 max-w-6xl mx-auto flex flex-col items-center justify-center">

        {/* Hero Section */}
        <section className="w-full mb-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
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
        <section className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 mb-16">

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

        {/* How it works — single sentence each */}
        <section className="w-full p-8 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] mb-8 text-center">
          <h2 className="text-sm font-mono text-[var(--accent)] uppercase tracking-wider mb-4">How it works</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <div className="text-2xl mb-2">🏠</div>
              <div className="text-sm font-semibold mb-1">You browse</div>
              <div className="text-xs text-[var(--text-dim)]">Search and shortlist properties the traditional way on this portal.</div>
            </div>
            <div>
              <div className="text-2xl mb-2">🤖</div>
              <div className="text-sm font-semibold mb-1">Agents transact</div>
              <div className="text-xs text-[var(--text-dim)]">Estate agent AI at estateaigents.com handles viewings, references, contracts, and rent — no human chasing.</div>
            </div>
            <div>
              <div className="text-2xl mb-2">🔑</div>
              <div className="text-sm font-semibold mb-1">You move in</div>
              <div className="text-xs text-[var(--text-dim)]">AI agents run the transaction end-to-end; the CIC charges £0 to list — no hidden fees.</div>
            </div>
          </div>
        </section>

        {/* Editorial Quote Section */}
        <section className="w-full p-8 rounded-2xl border border-[var(--border)] bg-[var(--tint-lightest)] mb-16 text-center shadow-sm">
          <blockquote className="italic text-lg md:text-xl font-serif text-[var(--text)] max-w-2xl mx-auto leading-relaxed">
            &ldquo;I skate to where the puck is going to be, not where it has been.&rdquo;
          </blockquote>
          <p className="mt-3 text-xs font-mono font-semibold uppercase tracking-widest text-[var(--accent-hover)]">
            — Wayne Gretzky
          </p>
        </section>

      </main>

      {/* Footer */}
      <footer className="w-full border-t border-[var(--border)] bg-[var(--bg-elev)]/50 py-8 px-6 md:px-12">
        {/* EstateAigents Ecosystem — the 4 public brand sites only */}
        <nav aria-label="EstateAigents Ecosystem" className="max-w-5xl mx-auto mb-6 pr-16 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-xs text-[var(--text-dim)]">
          <span className="font-mono font-semibold uppercase tracking-widest text-[var(--text-faint)]">EstateAigents Ecosystem</span>
          {[
            { label: 'EstateAigents.com', desc: 'Work AI for Estate Agencies', href: 'https://estateaigents.com' },
            { label: 'Managed.Rent', desc: 'Institutional & BTR Platform', href: 'https://www.managed.rent' },
            { label: 'MoveHome.org', desc: 'Free AI-First Property Portal', href: 'https://movehome.org' },
            { label: 'EstateAigents.org', desc: 'Open RAiA Protocol (A2A & MCP)', href: 'https://estateaigents.org' },
          ].map((site) => (
            <a key={site.href} href={site.href} target="_blank" rel="noopener noreferrer" className="hover:text-[var(--accent)] transition-colors">
              <span className="font-semibold text-[var(--text)]">{site.label}</span> — {site.desc}
            </a>
          ))}
        </nav>
        <div className="max-w-5xl mx-auto pr-16 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="text-xs font-mono text-[var(--text-dim)] text-center md:text-left leading-relaxed">
            Move Home Organisation CIC · Registered in England &amp; Wales · Co. No. 17202438<br />
            An asset-locked Community Interest Company governed by the CIC Regulator.
          </div>
          <div className="flex gap-6 text-xs font-semibold text-[var(--text-dim)]">
            <a href="https://estateaigents.com" target="_blank" rel="noopener noreferrer" className="hover:text-[var(--accent)] transition-colors">.com</a>
            <a href="https://estateaigents.org" target="_blank" rel="noopener noreferrer" className="hover:text-[var(--accent)] transition-colors">.org</a>
            <a href="https://github.com/MoveHome/MoveHome.Org" target="_blank" rel="noopener noreferrer" className="hover:text-[var(--accent)] transition-colors">GitHub</a>
            <a href="/about" className="hover:text-[var(--accent)] transition-colors">About</a>
            <a href="/charter" className="hover:text-[var(--accent)] transition-colors">Charter</a>
            <a href="/registry" className="hover:text-[var(--accent)] transition-colors">Registry</a>
            <a href="/connect" className="hover:text-[var(--accent)] transition-colors">Connect</a>
            <a href="/terms" className="hover:text-[var(--accent)] transition-colors">Terms</a>
            <a href="/privacy" className="hover:text-[var(--accent)] transition-colors">Privacy</a>
          </div>
        </div>
      </footer>

    </div>
  );
}
