import { useId, useMemo, useState } from 'react';
import type { FC } from 'react';
import {
  InvalidRequestError,
  PlanTooLongError,
  PlanTooShortError,
  explain,
  generatePlan,
} from '@openrun/engine';
import type { Plan } from '@openrun/engine';
import { PlanTimeline } from '../../../components/PlanTimeline';
import { planRange, raceSession } from '../../../lib/dates';
import { formatDate, formatKm } from '../../../lib/format';
import type { Loaded } from '../../../lib/planSource';
import { setupHash } from '../../../lib/route';
import { builtFrom } from '../../../lib/setup/builtFrom';
import { draftToRequest } from '../../../lib/setup/draft';
import type { SetupDraft } from '../../../lib/setup/draft';
import { invalidMessage } from '../../../lib/setup/errors';
import { stepForField } from '../../../lib/setup/steps';
import type { AnswerStep } from '../../../lib/setup/steps';
import { KIND_NAMES, raceTitle } from '../../../lib/session';
import { SetupFrame } from '../SetupFrame';
import type { FrameProps } from '../SetupFrame';

type Preview = ({ ok: true } & Loaded) | { ok: false; message: string; step: AnswerStep };

const FIX_NAMES: Record<AnswerStep, string> = {
  race: 'the race',
  base: 'the base plan',
  recovery: 'the race you ran',
  you: 'your level',
  week: 'your week',
  fitness: 'your fitness',
  runWalk: 'your fitness',
  start: 'the start date',
  strength: 'strength',
  style: 'the training style',
};

function generate(draft: SetupDraft): Preview {
  const request = draftToRequest(draft);
  try {
    return { ok: true, request, plan: generatePlan(request) };
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      return { ok: false, message: invalidMessage(e), step: stepForField(e.field, request.kind) };
    }
    if (e instanceof PlanTooShortError) {
      const message = `This race needs at least ${e.minimumWeeks} weeks of training, and only ${e.weeksAvailable} fit before it.`;
      return { ok: false, message, step: 'start' };
    }
    if (e instanceof PlanTooLongError) {
      const start = formatDate(e.suggestedStartDate, 'long');
      const message = `The race is too far away: the earliest sensible start is ${start}.`;
      return { ok: false, message, step: 'start' };
    }
    throw e;
  }
}

function planName(plan: Plan): string {
  const race = raceSession(plan);
  if (plan.request.kind !== 'race') return KIND_NAMES[plan.request.kind];
  if (!race) throw new Error('Race plan has no race session');
  return raceTitle(plan, `${formatKm(race.distanceM)} race`);
}

function summary(plan: Plan): string {
  const { start, end } = planRange(plan);
  const last = raceSession(plan)?.date ?? end;
  const length = plan.openEnded ? 'open-ended' : `${plan.weeks.length} weeks`;
  const byDistance = plan.weeks.every((w) => w.plannedDistanceM !== undefined);
  const metres = plan.weeks.reduce((sum, w) => sum + (w.plannedDistanceM ?? 0), 0);
  const total = byDistance ? [formatKm(Math.round(metres / 1000) * 1000)] : [];
  return [`${formatDate(start, 'short')} – ${formatDate(last, 'short')}`, length, ...total].join(
    ' · ',
  );
}

export const PreviewStep: FC<{
  frame: FrameProps;
  draft: SetupDraft;
  hasPlan: boolean;
  onCreate: (loaded: Loaded) => void;
}> = ({ frame, draft, hasPlan, onCreate }) => {
  const preview = useMemo(() => generate(draft), [draft]);
  const facts = useMemo(() => builtFrom(draft), [draft]);
  const [confirming, setConfirming] = useState(false);
  const confirmId = useId();

  const create = () => {
    if (preview.ok) onCreate({ request: preview.request, plan: preview.plan });
  };

  const footer = (
    <div className="setup-create">
      <button
        type="button"
        className={confirming ? 'setup-continue setup-continue-quiet' : 'setup-continue'}
        disabled={!preview.ok}
        aria-expanded={hasPlan ? confirming : undefined}
        onClick={() => (hasPlan ? setConfirming(true) : create())}
      >
        Create plan
      </button>
      {confirming && (
        <div role="alertdialog" aria-labelledby={confirmId} className="setup-confirm">
          <p id={confirmId}>Replace your current plan?</p>
          <div className="setup-pair">
            <button type="button" className="setup-secondary" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button type="button" className="setup-continue" onClick={create}>
              Replace
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <SetupFrame
      {...frame}
      title={preview.ok ? planName(preview.plan) : frame.title}
      footer={footer}
    >
      {preview.ok ? (
        <>
          <p className="setup-summary">{summary(preview.plan)}</p>
          <PlanTimeline plan={preview.plan} current={undefined} onWeek={() => undefined} />
          {preview.plan.warnings.length > 0 && (
            <ul className="setup-warnings" aria-label="Warnings">
              {preview.plan.warnings.map((w, i) => (
                <li key={i}>{explain(w)}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div role="alert" className="setup-error">
          <p className="setup-notice">{preview.message}</p>
          <a className="setup-hint" href={setupHash(preview.step)}>
            Change {FIX_NAMES[preview.step]}
          </a>
        </div>
      )}
      <section className="setup-built">
        <p className="setup-label">Built from · tap to change</p>
        <ul aria-label="Built from">
          {facts.map(({ step, text }) => (
            <li key={step}>
              <a href={setupHash(step)}>{text}</a>
            </li>
          ))}
        </ul>
      </section>
    </SetupFrame>
  );
};
