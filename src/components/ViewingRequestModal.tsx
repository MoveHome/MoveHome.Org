'use client';

import { useRef, useState } from 'react';

// Viewing request form for one listing (raia ADR-510). Sends to
// POST /api/applications, which records it and passes it to the letting agent.
// Rendered only where applicationsOpenFor() holds (closed pilot). A native
// <dialog> gives focus trapping and Escape-to-close without extra code.

const todayIso = () => new Date().toISOString().slice(0, 10);

export default function ViewingRequestModal({ raiaId }: { raiaId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dates, setDates] = useState<string[]>(['', '', '']);
  const [partySize, setPartySize] = useState('');
  const [message, setMessage] = useState('');
  const [company, setCompany] = useState(''); // honeypot — stays empty for real users
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [statusUrl, setStatusUrl] = useState<string | null>(null);

  function open() {
    setStatus('idle');
    setError(null);
    dialog.current?.showModal();
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const preferred = dates.filter(Boolean);
    if (preferred.length === 0) {
      setStatus('error');
      setError('Choose at least one date.');
      return;
    }
    setStatus('sending');
    setError(null);
    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raia_id: raiaId,
          applicant: { name, email, ...(phone ? { phone } : {}) },
          preferred_dates: preferred,
          ...(partySize ? { party_size: Number(partySize) } : {}),
          ...(message ? { message } : {}),
          company
        })
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; status_url?: string | null };
      if (!res.ok) {
        setStatus('error');
        setError(body.error ?? 'Something went wrong. Please try again.');
        return;
      }
      setStatusUrl(body.status_url ?? null);
      setStatus('sent');
    } catch {
      setStatus('error');
      setError('Could not send. Check your connection and try again.');
    }
  }

  const input = 'mt-1 w-full rounded border border-slate-300 px-3 py-2';

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="mt-2 block w-full text-center border border-primary text-primary rounded py-2 hover:bg-primary hover:text-white transition-colors"
      >
        Request a viewing
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="viewing-request-title"
        className="w-full max-w-md rounded-lg p-0 backdrop:bg-black/40"
      >
        <div className="p-6">
          <div className="flex items-start justify-between mb-4">
            <h2 id="viewing-request-title" className="text-lg font-semibold">Request a viewing</h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="text-slate-500 hover:text-slate-800">
              ✕
            </button>
          </div>

          {status === 'sent' ? (
            <div role="status">
              <p className="mb-3">Your request has been sent to the letting agent. They will contact you to confirm a time.</p>
              {statusUrl && (
                <a href={statusUrl} className="text-primary underline">
                  Track its progress
                </a>
              )}
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-3">
              <label className="block text-sm">
                Name
                <input required maxLength={200} autoComplete="name" className={input} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="block text-sm">
                Email
                <input required type="email" maxLength={254} autoComplete="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className="block text-sm">
                Phone (optional)
                <input type="tel" maxLength={40} autoComplete="tel" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <fieldset className="text-sm">
                <legend>Preferred dates (up to three)</legend>
                <div className="grid grid-cols-3 gap-2">
                  {dates.map((d, i) => (
                    <input
                      key={i}
                      type="date"
                      min={todayIso()}
                      aria-label={`Preferred date ${i + 1}`}
                      required={i === 0}
                      className={input}
                      value={d}
                      onChange={(e) => setDates(dates.map((x, j) => (j === i ? e.target.value : x)))}
                    />
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm">
                People attending (optional)
                <input type="number" min={1} max={20} className={input} value={partySize} onChange={(e) => setPartySize(e.target.value)} />
              </label>
              <label className="block text-sm">
                Message (optional)
                <textarea maxLength={2000} rows={3} className={input} value={message} onChange={(e) => setMessage(e.target.value)} />
              </label>
              {/* Honeypot: hidden from people and screen readers; bots fill it. */}
              <input
                type="text"
                name="company"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={status === 'sending'}
                className="w-full bg-primary text-white rounded py-2 hover:bg-primary-dark disabled:opacity-60"
              >
                {status === 'sending' ? 'Sending…' : 'Send request'}
              </button>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
