import { useMemo, useState } from 'react';
import type { FC } from 'react';
import {
  EngineError,
  InvalidRequestError,
  PlanTooLongError,
  PlanTooShortError,
  generatePlan,
  metresPer,
  withUnit,
} from '@openrun/engine';
import type { DistanceUnit, Plan } from '@openrun/engine';
import { PlanOverview } from '../../../components/PlanOverview';
import { ReplaceSheet } from '../../../components/ReplaceSheet';
import { Button } from '../../../components/ui/Button';
import { Notice } from '../../../components/ui/Notice';
import { Panel } from '../../../components/ui/Panel';
import { Row } from '../../../components/ui/Row';
import { planRange, raceSession } from '../../../lib/dates';
import { formatDate, formatDistance } from '../../../lib/format';
import type { Loaded } from '../../../lib/planSource';
import { onFirstClick } from '../../../lib/navigation';
import { setupHash } from '../../../lib/route';
import { builtFrom } from '../../../lib/setup/builtFrom';
import { draftToRequest } from '../../../lib/setup/draft';
import type { SetupDraft } from '../../../lib/setup/draft';
import { faultOf, useLoggedFault } from '../../../lib/problemMessage';
import { setupMessage } from '../../../lib/setup/errors';
import { stepForField } from '../../../lib/setup/steps';
import type { AnswerStep } from '../../../lib/setup/steps';
import type { Text } from '@openrun/text';
import { planName } from '../../../lib/session';
import { useText } from '../../../lib/text';
import { useUnit } from '../../../lib/unit';
import { warningTexts } from '../../../lib/warnings';
import { SetupFrame } from '../SetupFrame';
import type { FrameProps } from '../SetupFrame';

// fault: what to log for an error the runner can't fix
type Preview =
  | ({ ok: true } & Loaded)
  | { ok: false; message: string; step: AnswerStep; fault?: string | undefined };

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
function generate(draft: SetupDraft, fixedStart: boolean, text: Text, unit: DistanceUnit): Preview {
  const request = withUnit(draftToRequest(draft), unit);
  try {
    return { ok: true, request, plan: generatePlan(request) };
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      return {
        ok: false,
        message: setupMessage(e, text, unit),
        step: stepForField(e.field, request.kind),
        fault: faultOf(e),
      };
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
    if (e instanceof PlanTooShortError || e instanceof PlanTooLongError) {
      return { ok: false, message: setupMessage(e, text, unit), step: 'start' };
    }
    // No answer is known to cause it, and every kind of plan has this step
    if (e instanceof EngineError) {
      return { ok: false, message: setupMessage(e, text, unit), step: 'you', fault: faultOf(e) };
    }
    throw e;
  }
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
  const text = useText();
  const preview = useMemo(
    () => generate(draft, fixedStart, text, unit),
    [draft, fixedStart, text, unit],
  );
  useLoggedFault(preview.ok ? undefined : preview.fault);
  const facts = useMemo(() => builtFrom(draft, unit), [draft, unit]);
  const [confirming, setConfirming] = useState(false);

  const create = () => {
    if (preview.ok) onCreate({ request: preview.request, plan: preview.plan });
  };

  const footer = (
    <>
      <Button
        disabled={!preview.ok}
        onClick={onFirstClick(() => (confirmReplace ? setConfirming(true) : create()))}
      >
        Create plan
      </Button>
      {confirming && <ReplaceSheet onConfirm={create} onCancel={() => setConfirming(false)} />}
    </>
  );

  return (
    <SetupFrame
      {...frame}
      {...(preview.ok && {
        title: planName(preview.request, unit),
        why: summary(preview.plan, unit),
      })}
      footer={footer}
    >
      {preview.ok ? (
        <>
          <PlanOverview plan={preview.plan} shown={preview.plan} current={undefined} />
          {preview.plan.warnings.length > 0 && (
            <Panel title="Warnings">
              <ul className="rows setup-sentences" aria-label="Warnings">
                {warningTexts(preview.plan.warnings, unit, text).map((line, i) => (
                  <li key={i}>
                    <Row title={line} />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      ) : (
        <Notice role="alert" text={preview.message}>
          <Button href={setupHash(preview.step)}>Change {FIX_NAMES[preview.step]}</Button>
        </Notice>
      )}
      <Panel title="Built from">
        <ul className="rows setup-sentences" aria-label="Built from">
          {facts.map(({ step, text }) => (
            <li key={step}>
              <Row title={text} href={setupHash(step)} />
            </li>
          ))}
        </ul>
      </Panel>
    </SetupFrame>
  );
};
