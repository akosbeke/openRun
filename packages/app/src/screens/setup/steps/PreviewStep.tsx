import { useMemo, useState } from 'react';
import type { FC } from 'react';
import {
  InvalidRequestError,
  PlanTooLongError,
  PlanTooShortError,
  explain,
  generatePlan,
  metresPer,
} from '@openrun/engine';
import type { DistanceUnit, Plan } from '@openrun/engine';
import { PlanTimeline } from '../../../components/PlanTimeline';
import { ReplaceSheet } from '../../../components/ReplaceSheet';
import { planRange, raceSession } from '../../../lib/dates';
import { formatDate, formatDistance, formatRaceDistance } from '../../../lib/format';
import type { Loaded } from '../../../lib/planSource';
import { setupHash } from '../../../lib/route';
import { builtFrom } from '../../../lib/setup/builtFrom';
import { draftToRequest } from '../../../lib/setup/draft';
import type { SetupDraft } from '../../../lib/setup/draft';
import { goalPaceMessage, invalidMessage } from '../../../lib/setup/errors';
import { stepForField } from '../../../lib/setup/steps';
import type { AnswerStep } from '../../../lib/setup/steps';
import { KIND_NAMES, raceTitle } from '../../../lib/session';
import { useUnit } from '../../../lib/unit';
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

// fixedStart: the plan starts after the current one, so only the race date can make it fit
function generate(draft: SetupDraft, fixedStart: boolean, unit: DistanceUnit): Preview {
  const request = draftToRequest(draft);
  try {
    return { ok: true, request, plan: generatePlan(request) };
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      const message = e.field === 'race.goalTimeS' ? goalPaceMessage(unit) : invalidMessage(e);
      return { ok: false, message, step: stepForField(e.field, request.kind) };
    }
    if (fixedStart && e instanceof PlanTooShortError) {
      const message = 'This race is too soon to fit after your current plan. Pick a later race.';
      return { ok: false, message, step: 'race' };
    }
    if (fixedStart && e instanceof PlanTooLongError) {
      const message =
        "This race is too far off to start right after your current plan. Pick a closer race, or set it up later once you're on easy running.";
      return { ok: false, message, step: 'race' };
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

function planName(plan: Plan, unit: DistanceUnit): string {
  const race = raceSession(plan);
  if (plan.request.kind !== 'race') return KIND_NAMES[plan.request.kind];
  if (!race) throw new Error('Race plan has no race session');
  return raceTitle(plan, `${formatRaceDistance(race.distanceM, unit)} race`);
}

function summary(plan: Plan, unit: DistanceUnit): string {
  const { start, end } = planRange(plan);
  const last = raceSession(plan)?.date ?? end;
  const length = plan.openEnded ? 'open-ended' : `${plan.weeks.length} weeks`;
  const byDistance = plan.weeks.every((w) => w.plannedDistanceM !== undefined);
  const metres = plan.weeks.reduce((sum, w) => sum + (w.plannedDistanceM ?? 0), 0);
  const unitM = metresPer(unit);
  const total = byDistance ? [formatDistance(Math.round(metres / unitM) * unitM, unit)] : [];
  return [`${formatDate(start, 'short')} – ${formatDate(last, 'short')}`, length, ...total].join(
    ' · ',
  );
}

// confirmReplace: creating the plan abandons the stored one, so the runner is asked first
export const PreviewStep: FC<{
  frame: FrameProps;
  draft: SetupDraft;
  confirmReplace: boolean;
  fixedStart: boolean;
  onCreate: (loaded: Loaded) => void;
}> = ({ frame, draft, confirmReplace, fixedStart, onCreate }) => {
  const unit = useUnit();
  const preview = useMemo(() => generate(draft, fixedStart, unit), [draft, fixedStart, unit]);
  const facts = useMemo(() => builtFrom(draft, unit), [draft, unit]);
  const [confirming, setConfirming] = useState(false);

  const create = () => {
    if (preview.ok) onCreate({ request: preview.request, plan: preview.plan });
  };

  const footer = (
    <div className="setup-create">
      <button
        type="button"
        className="setup-continue"
        disabled={!preview.ok}
        onClick={() => (confirmReplace ? setConfirming(true) : create())}
      >
        Create plan
      </button>
      {confirming && <ReplaceSheet onConfirm={create} onCancel={() => setConfirming(false)} />}
    </div>
  );

  return (
    <SetupFrame
      {...frame}
      title={preview.ok ? planName(preview.plan, unit) : frame.title}
      footer={footer}
    >
      {preview.ok ? (
        <>
          <p className="setup-summary">{summary(preview.plan, unit)}</p>
          <PlanTimeline plan={preview.plan} current={undefined} onWeek={() => undefined} />
          {preview.plan.warnings.length > 0 && (
            <ul className="setup-warnings" aria-label="Warnings">
              {preview.plan.warnings.map((w, i) => (
                <li key={i}>{explain(w, unit)}</li>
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
