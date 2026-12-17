import type { FC, ReactNode } from 'react';
import type { DistanceUnit, IsoDate } from '@openrun/engine';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { Panel } from '../../components/ui/Panel';
import { Row } from '../../components/ui/Row';
import { formatDate } from '../../lib/format';
import { goBack, onFirstClick, pushHash } from '../../lib/navigation';
import { setupHash } from '../../lib/route';
import type { SetupDraft, SetupStep } from '../../lib/setup/draft';
import { nextStep, prevStep, stepValid, stepsFor } from '../../lib/setup/steps';
import type { Loaded } from '../../lib/planSource';
import type { DraftPatch } from './useSetupDraft';
import { SetupFrame } from './SetupFrame';
import type { FrameProps } from './SetupFrame';
import type { StepProps } from './StepProps';
import { BaseStep } from './steps/BaseStep';
import { FitnessStep } from './steps/FitnessStep';
import { KindStep } from './steps/KindStep';
import { PreviewStep } from './steps/PreviewStep';
import { RaceStep } from './steps/RaceStep';
import { RecoveryStep } from './steps/RecoveryStep';
import { RunWalkStep } from './steps/RunWalkStep';
import { StartStep } from './steps/StartStep';
import { StrengthStep } from './steps/StrengthStep';
import { StyleStep } from './steps/StyleStep';
import { WeekStep } from './steps/WeekStep';
import { YouStep } from './steps/YouStep';

type StepScreen = { eyebrow: string; title: string; why?: string; Body?: FC<StepProps> };

const SCREENS: Record<SetupStep, StepScreen> = {
  kind: {
    eyebrow: 'New plan',
    title: 'What’s next?',
    why: 'Pick what the coming weeks should be about.',
    Body: KindStep,
  },
  race: {
    eyebrow: 'The race',
    title: 'Which race?',
    why: 'Rolling and hilly courses get more hill sessions.',
    Body: RaceStep,
  },
  base: {
    eyebrow: 'Build a base',
    title: 'How much, for how long?',
    why: 'Weekly distance builds up to your ceiling, then holds there.',
    Body: BaseStep,
  },
  recovery: {
    eyebrow: 'Recover',
    title: 'Which race did you run?',
    why: 'Longer races need more easy days before hard running comes back.',
    Body: RecoveryStep,
  },
  you: {
    eyebrow: 'About you',
    title: 'How do you run now?',
    why: 'Ability sets how fast the plan builds.',
    Body: YouStep,
  },
  week: {
    eyebrow: 'Your week',
    title: 'When can you run?',
    why: 'We fit runs to the days you have and keep hard days apart.',
    Body: WeekStep,
  },
  fitness: {
    eyebrow: 'Current fitness',
    title: 'A recent result?',
    why: 'Your training paces come from this. A race or a hard solo effort in the last few months.',
    Body: FitnessStep,
  },
  runWalk: {
    eyebrow: 'Current fitness',
    title: 'How long can you run without stopping?',
    why: 'Your first run/walk intervals start from here. Walking breaks are part of the plan.',
    Body: RunWalkStep,
  },
  start: {
    eyebrow: 'Start date',
    title: 'When do you start?',
    why: 'A short first week is fine. The plan counts the weeks from your start date.',
    Body: StartStep,
  },
  strength: {
    eyebrow: 'Strength',
    title: 'Lift alongside running?',
    why: 'Strength days are a simple checklist. Leg work goes where your running allows.',
    Body: StrengthStep,
  },
  style: {
    eyebrow: 'Training style',
    title: 'How should it feel?',
    why: 'We recommend a style from your level and injury history. Change it if it does not fit.',
    Body: StyleStep,
  },
  preview: { eyebrow: 'Your next plan', title: 'Your plan' },
};

// fixedStart: the start of a next plan, shown instead of the start choices
export const SetupFlow: FC<{
  draft: SetupDraft;
  update: (patch: DraftPatch) => void;
  clear: () => void;
  step: SetupStep;
  confirmReplace: boolean;
  fixedStart?: IsoDate | undefined;
  // false when the plan was not taken, which keeps the draft
  onCreate: (loaded: Loaded) => boolean;
  onUnit?: ((unit: DistanceUnit) => void) | undefined;
  notice?: string | undefined;
  dataActions?: ReactNode;
}> = ({
  draft,
  update,
  clear,
  step,
  confirmReplace,
  fixedStart,
  onCreate,
  onUnit,
  notice,
  dataActions,
}) => {
  // Before a kind is chosen, the progress line counts the race path
  const path = stepsFor(draft.kind ?? 'race');
  const at = path.indexOf(step);
  if (at === -1) throw new Error(`The ${step} step is not on the path of this plan kind`);

  const prev = prevStep(draft, step);
  const next = nextStep(draft, step);
  const hasPlan = draft.mode !== 'first';
  let back: (() => void) | undefined;
  if (prev !== undefined) back = () => goBack(setupHash(prev), { only: true });
  else if (hasPlan) back = () => pushHash('#/plan');
  const close = hasPlan
    ? () => {
        clear();
        pushHash('#/plan');
      }
    : undefined;
  const fixed = step === 'start' ? fixedStart : undefined;
  const { eyebrow, title, why, Body } = SCREENS[step];
  const frame: FrameProps = {
    eyebrow: step === 'kind' && draft.mode === 'next' ? 'Next plan' : eyebrow,
    title: fixed === undefined ? title : 'Your next plan starts',
    why: fixed === undefined ? why : 'It starts once your current plan is over.',
    position: at + 1,
    total: path.length,
    onBack: back,
    onClose: close,
  };

  if (step === 'preview') {
    return (
      <PreviewStep
        frame={frame}
        draft={draft}
        confirmReplace={confirmReplace}
        fixedStart={fixedStart !== undefined}
        onCreate={(loaded) => {
          if (onCreate(loaded)) clear();
        }}
      />
    );
  }

  const canContinue = next !== undefined && stepValid(draft, step);
  return (
    <SetupFrame
      // New for each step, so Continue does not keep the focus of the step before
      key={step}
      {...frame}
      footer={
        <Button
          disabled={!canContinue}
          onClick={onFirstClick(() => {
            if (next !== undefined) pushHash(setupHash(next));
          })}
        >
          Continue
        </Button>
      }
    >
      {step === 'kind' && notice !== undefined && <Notice role="status" text={notice} />}
      {fixed !== undefined ? (
        <Panel>
          <Row title={formatDate(fixed, 'long')} />
        </Panel>
      ) : (
        Body && <Body draft={draft} update={update} onUnit={onUnit} />
      )}
      {step === 'kind' && dataActions}
    </SetupFrame>
  );
};
