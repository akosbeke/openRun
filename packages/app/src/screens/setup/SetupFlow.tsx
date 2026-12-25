import { useEffect } from 'react';
import type { FC } from 'react';
import type { IsoDate, Plan } from '@plansays/engine';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Panel';
import { Row } from '../../components/ui/Row';
import { closeSetup, goBack, onFirstClick, pushHash, showSetupBack } from '../../lib/navigation';
import { setupHash } from '../../lib/route';
import type { SetupDraft } from '../../lib/setup/draft';
import type { SetupStep } from '@plansays/text';
import { nextStep, prevStep, stepValid, stepsFor } from '../../lib/setup/steps';
import type { Loaded } from '../../lib/planSource';
import { useText } from '../../lib/text';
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

const BODIES: Record<Exclude<SetupStep, 'preview'>, FC<StepProps>> = {
  kind: KindStep,
  race: RaceStep,
  base: BaseStep,
  recovery: RecoveryStep,
  you: YouStep,
  week: WeekStep,
  fitness: FitnessStep,
  runWalk: RunWalkStep,
  start: StartStep,
  strength: StrengthStep,
  style: StyleStep,
};

// fixedStart: the start of a next plan, shown instead of the start choices
export const SetupFlow: FC<{
  draft: SetupDraft;
  update: (patch: DraftPatch) => void;
  clear: () => void;
  step: SetupStep;
  confirmReplace: boolean;
  fixedStart?: IsoDate | undefined;
  follows?: Plan | undefined; // the plan a next plan is lined up behind
  // false when the plan was not taken, which keeps the draft
  onCreate: (loaded: Loaded) => boolean;
}> = ({ draft, update, clear, step, confirmReplace, fixedStart, follows, onCreate }) => {
  const { format, setup, shared } = useText();
  // Before a kind is chosen, the progress line counts the race path
  const path = stepsFor(draft.kind ?? 'race');
  const at = path.indexOf(step);
  if (at === -1) throw new Error(`The ${step} step is not on the path of this plan kind`);

  const prev = prevStep(draft, step);
  const next = nextStep(draft, step);
  const home = draft.mode === 'first' ? '#/today' : '#/plan';
  // The first step goes back to the page that opened setup
  const parent = prev === undefined ? home : setupHash(prev);
  const only = prev !== undefined;
  const back = () => goBack(parent, { only });
  useEffect(() => showSetupBack(step, parent, { only }), [step, parent, only]);
  const close = () => {
    clear();
    closeSetup(home);
  };
  const fixed = step === 'start' ? fixedStart : undefined;
  const { eyebrow, title, why } = setup.step[step];
  const frame: FrameProps = {
    eyebrow: step === 'kind' && draft.mode === 'next' ? setup.nextPlan.eyebrow : eyebrow,
    title: fixed === undefined ? title : setup.nextPlan.startTitle,
    why: fixed === undefined ? why : setup.nextPlan.startWhy,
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
        follows={follows}
        onCreate={(loaded) => {
          if (onCreate(loaded)) clear();
        }}
      />
    );
  }

  const Body = BODIES[step];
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
          {shared.continue}
        </Button>
      }
    >
      {fixed !== undefined ? (
        <Panel>
          <Row title={format.date(fixed, 'long')} />
        </Panel>
      ) : (
        <Body draft={draft} update={update} />
      )}
    </SetupFrame>
  );
};
