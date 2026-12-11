import type { FC } from 'react';
import { setupHash } from '../../lib/route';
import type { SetupDraft, SetupStep } from '../../lib/setup/draft';
import { nextStep, prevStep, stepValid, stepsFor } from '../../lib/setup/steps';
import { SetupFrame } from './SetupFrame';
import type { StepProps } from './StepProps';
import { BaseStep } from './steps/BaseStep';
import { KindStep } from './steps/KindStep';
import { RaceStep } from './steps/RaceStep';
import { FitnessStep } from './steps/FitnessStep';
import { RecoveryStep } from './steps/RecoveryStep';
import { RunWalkStep } from './steps/RunWalkStep';
import { WeekStep } from './steps/WeekStep';
import { YouStep } from './steps/YouStep';

type StepScreen = { eyebrow: string; title: string; why?: string; Body?: FC<StepProps> };

const COMING_NEXT = 'Coming next';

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
  start: { eyebrow: 'Start date', title: COMING_NEXT },
  strength: { eyebrow: 'Strength', title: COMING_NEXT },
  style: { eyebrow: 'Training style', title: COMING_NEXT },
  preview: { eyebrow: 'Your plan', title: COMING_NEXT },
};

const go = (hash: string) => {
  window.location.hash = hash;
};

export const SetupFlow: FC<{
  draft: SetupDraft;
  update: (patch: Partial<SetupDraft>) => void;
  clear: () => void;
  step: SetupStep;
  notice?: string | undefined;
}> = ({ draft, update, clear, step, notice }) => {
  // Before a kind is chosen, the progress line counts the race path
  const path = stepsFor(draft.kind ?? 'race');
  const at = path.indexOf(step);
  if (at === -1) throw new Error(`The ${step} step is not on the path of this plan kind`);

  const prev = prevStep(draft, step);
  const next = nextStep(draft, step);
  const isNew = draft.mode === 'new';
  const back =
    prev !== undefined ? () => go(setupHash(prev)) : isNew ? () => go('#/plan') : undefined;
  const close = isNew
    ? () => {
        clear();
        go('#/plan');
      }
    : undefined;
  const { eyebrow, title, why, Body } = SCREENS[step];

  return (
    <SetupFrame
      eyebrow={eyebrow}
      title={title}
      why={why}
      position={at + 1}
      total={path.length}
      onBack={back}
      onClose={close}
      canContinue={next !== undefined && stepValid(draft, step)}
      onContinue={() => {
        if (next !== undefined) go(setupHash(next));
      }}
    >
      {step === 'kind' && notice !== undefined && <p className="setup-notice">{notice}</p>}
      {Body && <Body draft={draft} update={update} />}
    </SetupFrame>
  );
};
