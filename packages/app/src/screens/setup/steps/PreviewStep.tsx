import { useMemo, useState } from 'react';
import type { FC } from 'react';
import {
  EngineError,
  InvalidRequestError,
  PlanTooLongError,
  PlanTooShortError,
  generatePlan,
  metresPer,
  sessionsLeftOut,
  withUnit,
} from '@plansays/engine';
import type { DistanceUnit, Plan } from '@plansays/engine';
import { PlanOverview } from '../../../components/PlanOverview';
import { ReplaceSheet } from '../../../components/ReplaceSheet';
import { Button } from '../../../components/ui/Button';
import { Notice } from '../../../components/ui/Notice';
import { Panel } from '../../../components/ui/Panel';
import { Row } from '../../../components/ui/Row';
import { planRange, raceSession } from '../../../lib/dates';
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
import type { Text } from '@plansays/text';
import { useText } from '../../../lib/text';
import { useUnit } from '../../../lib/unit';
import { SetupFrame } from '../SetupFrame';
import type { FrameProps } from '../SetupFrame';

// fault: what to log for an error the runner can't fix
type Preview =
  | ({ ok: true } & Loaded)
  | { ok: false; message: string; step: AnswerStep; fault?: string | undefined };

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
    if (e instanceof PlanTooShortError || e instanceof PlanTooLongError) {
      return fixedStart
        ? {
            ok: false,
            message: setupMessage(e, text, unit, text.setup.nextPlanProblem),
            step: 'race',
          }
        : { ok: false, message: setupMessage(e, text, unit), step: 'start' };
    }
    // No answer is known to cause it, and every kind of plan has this step
    if (e instanceof EngineError) {
      return { ok: false, message: setupMessage(e, text, unit), step: 'you', fault: faultOf(e) };
    }
    throw e;
  }
}

function summary(plan: Plan, unit: DistanceUnit, { format, setup }: Text): string {
  const words = setup.preview;
  const { start, end } = planRange(plan);
  const last = raceSession(plan)?.date ?? end;
  const length = plan.openEnded ? words.openEnded : words.planLength(plan.weeks.length);
  const byDistance = plan.weeks.every((w) => w.plannedDistanceM !== undefined);
  const metres = plan.weeks.reduce((sum, w) => sum + (w.plannedDistanceM ?? 0), 0);
  const unitM = metresPer(unit);
  const total = byDistance ? [format.distance(Math.round(metres / unitM) * unitM, unit)] : [];
  return [words.dates(start, last), length, ...total].join(' · ');
}

// confirmReplace: creating the plan abandons the stored one, so the runner is asked first
// follows: the plan a next plan is lined up behind
export const PreviewStep: FC<{
  frame: FrameProps;
  draft: SetupDraft;
  confirmReplace: boolean;
  fixedStart: boolean;
  follows?: Plan | undefined;
  onCreate: (loaded: Loaded) => void;
}> = ({ frame, draft, confirmReplace, fixedStart, follows, onCreate }) => {
  const unit = useUnit();
  const text = useText();
  const words = text.setup.preview;
  const preview = useMemo(
    () => generate(draft, fixedStart, text, unit),
    [draft, fixedStart, text, unit],
  );
  useLoggedFault(preview.ok ? undefined : preview.fault);
  const facts = useMemo(() => builtFrom(draft, unit, text), [draft, unit, text]);
  const [confirming, setConfirming] = useState(false);
  const warnings = preview.ok
    ? [
        ...(follows ? sessionsLeftOut(follows, preview.request.startDate) : []).map((s) =>
          words.leftOut(text.sessionName(s, unit), s.date),
        ),
        ...text.warnings(preview.plan.warnings, unit),
      ]
    : [];

  const create = () => {
    if (preview.ok) onCreate({ request: preview.request, plan: preview.plan });
  };

  const footer = (
    <>
      <Button
        disabled={!preview.ok}
        onClick={onFirstClick(() => (confirmReplace ? setConfirming(true) : create()))}
      >
        {words.create}
      </Button>
      {confirming && <ReplaceSheet onConfirm={create} onCancel={() => setConfirming(false)} />}
    </>
  );

  return (
    <SetupFrame
      {...frame}
      {...(preview.ok && {
        title: text.shared.planName(preview.request, unit),
        ownWords: preview.request.kind !== 'race',
        why: summary(preview.plan, unit, text),
      })}
      footer={footer}
    >
      {preview.ok ? (
        <>
          <PlanOverview plan={preview.plan} shown={preview.plan} current={undefined} />
          {warnings.length > 0 && (
            <Panel title={words.warnings}>
              <ul className="rows setup-sentences" aria-label={words.warnings}>
                {warnings.map((line, i) => (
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
          <Button href={setupHash(preview.step)}>{words.change[preview.step]}</Button>
        </Notice>
      )}
      <Panel title={words.builtFrom}>
        <ul className="rows setup-sentences" aria-label={words.builtFrom}>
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
