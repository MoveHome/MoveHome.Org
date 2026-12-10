// Stage vocabulary for tenancy applications (raia ADR-510). Kept free of
// server imports so client components can use it.

export const APPLICATION_STAGES = [
  'received',
  'under_review',
  'offer_agreed_in_principle',
  'verification_in_progress',
  'verification_complete',
  'closed'
] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];
export type ApplicationKind = 'viewing' | 'offer';

export function isApplicationStage(v: unknown): v is ApplicationStage {
  return typeof v === 'string' && (APPLICATION_STAGES as readonly string[]).includes(v);
}
