import { APPLICATION_STAGES, type ApplicationKind, type ApplicationStage } from '@/lib/application-stages';

// Read-only progress of one viewing request or offer (raia ADR-510). Shows the
// stage the letting agent has reached, nothing else: no contact details, offer
// terms or check results. The agent tells the applicant its decision directly.

const LABELS: Record<ApplicationStage, string> = {
  received: 'Sent to the agent',
  under_review: 'Agent reviewing',
  offer_agreed_in_principle: 'Offer agreed in principle',
  verification_in_progress: 'Checks in progress',
  verification_complete: 'Checks complete',
  closed: 'Closed'
};

// A viewing request never reaches the offer or check stages.
const VIEWING_STAGES: ApplicationStage[] = ['received', 'under_review', 'closed'];

export function stagesFor(kind: ApplicationKind): ApplicationStage[] {
  return kind === 'viewing' ? VIEWING_STAGES : [...APPLICATION_STAGES];
}

export default function ApplicationProgressStepper({
  kind,
  stage
}: {
  kind: ApplicationKind;
  stage: ApplicationStage;
}) {
  const steps = stagesFor(kind);
  const current = Math.max(0, steps.indexOf(stage));
  return (
    <ol className="space-y-3" aria-label={kind === 'viewing' ? 'Viewing request progress' : 'Offer progress'}>
      {steps.map((s, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={s} className="flex items-center gap-3" aria-current={state === 'current' ? 'step' : undefined}>
            <span
              aria-hidden="true"
              className={
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium ' +
                (state === 'done'
                  ? 'border-primary bg-primary text-white'
                  : state === 'current'
                    ? 'border-primary text-primary'
                    : 'border-slate-300 text-slate-400')
              }
            >
              {state === 'done' ? '✓' : i + 1}
            </span>
            <span className={state === 'todo' ? 'text-slate-500' : 'font-medium'}>
              {LABELS[s]}
              {state === 'current' && <span className="sr-only"> (current stage)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
