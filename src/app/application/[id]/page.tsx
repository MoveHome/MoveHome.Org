import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ApplicationProgressStepper from '@/components/ApplicationProgressStepper';
import { getApplicationStatus } from '@/lib/applications';

// Read-only progress page for one viewing request or offer (raia ADR-509).
// The application id is the only key, and the page shows the stage only, so a
// shared link reveals nothing about the applicant.

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Application progress · MoveHome',
  robots: { index: false, follow: false }
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const result = await getApplicationStatus(id);
  if (!result.ok) notFound();
  const app = result.value;
  const updated = app.stage_updated_at ?? app.submitted_at;

  return (
    <main className="max-w-xl mx-auto px-4 py-10">
      <h1 className="text-2xl font-semibold mb-1">
        {app.kind === 'viewing' ? 'Viewing request' : 'Offer'} progress
      </h1>
      <p className="text-sm text-slate-500 mb-6">
        Last updated {new Date(updated).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      <ApplicationProgressStepper kind={app.kind} stage={app.stage} />
      {!app.forwarded && (
        <p className="mt-6 text-sm text-amber-700" role="status">
          We could not reach the letting agent yet. We will try again the next time this page is opened.
        </p>
      )}
      <p className="mt-6 text-sm text-slate-600">
        The letting agent will contact you directly about times, decisions and any checks.{' '}
        <a className="text-primary underline" href={`/property/${encodeURIComponent(app.raia_id)}`}>
          Back to the property
        </a>
      </p>
    </main>
  );
}
