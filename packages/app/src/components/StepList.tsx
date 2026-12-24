import { useId } from 'react';
import type { Block, RunSession, Step } from '@plansays/engine';
import { stepSections } from '@plansays/text';
import type { Mode } from '@plansays/text';
import { goesByEffort, stepGoalParts, stepName, stepTarget } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { Measure } from './Measure';

type StepProps = { session: RunSession; mode: Mode };

// heading: names the one step of a warm-up or cool-down, which says Walk only when it is walked
function StepRow({
  step,
  heading,
  session,
  mode,
}: StepProps & { step: Step; heading?: string | undefined }) {
  const unit = useUnit();
  const text = useText();
  const { effort } = step.target;
  const name = stepName(step, mode, text);
  const target = stepTarget(step, mode, unit, text, text.format.unbroken);
  return (
    <div className="step">
      <span
        className="step-tick"
        style={{ height: 6 + effort * 4, background: `var(--effort-${effort})` }}
      >
        {!goesByEffort(step) && <span className="visually-hidden">{text.effortName[effort]}</span>}
      </span>
      <div className="step-name">
        {heading === undefined ? name : <h2>{heading}</h2>}{' '}
        <span className="step-goal">
          {heading !== undefined && step.kind !== 'run' && `${name} `}
          <Measure parts={stepGoalParts(step, session, unit, text)} />
        </span>
      </div>
      <span className="step-target">{target}</span>
    </div>
  );
}

function StepBlock({ block, ...props }: StepProps & { block: Block }) {
  const { times } = useText().plan.session;
  const timesId = useId();
  const steps = (
    <ul>
      {block.steps.map((step, i) => (
        <li key={i}>
          <StepRow step={step} {...props} />
        </li>
      ))}
    </ul>
  );
  return block.repeat > 1 ? (
    <div className="step-block" role="group" aria-labelledby={timesId}>
      <p id={timesId} className="step-times">
        {times(block.repeat)}
      </p>
      {steps}
    </div>
  ) : (
    <div className="step-block">{steps}</div>
  );
}

export const StepList = ({ session, mode }: StepProps) => {
  const { shared } = useText();
  return stepSections(session).map(({ group, blocks }) => (
    <section key={group} className="step-section">
      {group === 'main' ? (
        <>
          <h2 className="visually-hidden">{shared.stepGroup[group]}</h2>
          {blocks.map((block, i) => (
            <StepBlock key={i} block={block} session={session} mode={mode} />
          ))}
        </>
      ) : (
        blocks
          .flatMap((block) => block.steps)
          .map((step, i) => (
            <StepRow
              key={i}
              step={step}
              heading={shared.stepGroup[group]}
              session={session}
              mode={mode}
            />
          ))
      )}
    </section>
  ));
};
