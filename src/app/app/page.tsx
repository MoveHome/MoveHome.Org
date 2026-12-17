import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { searchListings } from '@/lib/queries';
import PropertyDeck from '@/components/PropertyDeck';
import { resolveDefaultCountry } from '@/lib/property-card';

export const dynamic = 'force-dynamic';

const APP_URL = 'https://app.movehome.org/';
const APP_TITLE = 'MoveHome — Swipe Homes to Rent & Buy, Direct from Agencies';
const APP_DESCRIPTION =
  'Swipe through homes to rent, buy or stay, listed free and direct by verified agencies. Save favourites, book viewings and message the agent. No portal fees.';

// The deck is the consumer app, not the B2B directory the root layout
// describes; it also answers at movehome.org/app, so the canonical names the
// app host to keep the two from competing in search.
export const metadata: Metadata = {
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  alternates: { canonical: APP_URL },
  openGraph: { title: APP_TITLE, description: APP_DESCRIPTION, url: APP_URL, siteName: 'MoveHome.org', type: 'website' },
  twitter: { card: 'summary_large_image', title: APP_TITLE, description: APP_DESCRIPTION }
};

// The swipe/reel webapp. Canonical home is app.movehome.org (application.
// as alias), which next.config rewrites to this route so the host root serves
// the deck.
export default async function WebappPage() {
  const reqHeaders = await headers();
  const ipCountry = reqHeaders.get('x-vercel-ip-country');
  const defaultCountry = resolveDefaultCountry(ipCountry);
  // One query per feed: a single "latest 200" query let a busy feed (rentals)
  // push every sale or short stay out of the deck. The DB allows exactly these
  // three service types (0003_external_raia_listings.sql).
  const feeds = await Promise.all(
    (['long_term', 'sale', 'short_term'] as const).map((service_type) =>
      searchListings({ service_type, limit: 200 })
    )
  );
  const results = feeds.flatMap((f) => f.results);
  return (
    <>
      <h1 className="sr-only">Homes to rent, buy or stay, direct from agencies</h1>
      <PropertyDeck listings={results} defaultCountry={defaultCountry} />
    </>
  );
}
