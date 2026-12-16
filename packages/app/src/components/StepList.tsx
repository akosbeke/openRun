import type { RunSession, Step } from '@openrun/engine';
import { formatStepGoal, splitMeasure } from '../lib/format';
import { EFFORT_NAMES, stepName, stepSections, stepTarget } from '../lib/session';
import type { Mode } from '../lib/session';
import { useUnit } from '../lib/unit';
import { Measure } from './Measure';

function StepRow({ step, mode }: { step: Step; mode: Mode }) {
  const unit = useUnit();
  const { effort } = step.target;
  return (
    <li className="step">
      <span
        className="step-tick"
        style={{ height: 4 + effort * 4, background: `var(--effort-${effort})` }}
      >
        <span className="visually-hidden">{EFFORT_NAMES[effort]}</span>
      </span>
      <span className="step-name">
        {stepName(step, mode)}{' '}
        <span className="step-goal">
          <Measure parts={splitMeasure(formatStepGoal(step.goal, unit)).parts} />
        </span>
      </span>
      <span className="step-target">{stepTarget(step, mode, unit)}</span>
    </li>
  );
}

function StepRows({ steps, mode }: { steps: readonly Step[]; mode: Mode }) {
  return (
    <ul className="step-rows">
      {steps.map((step, i) => (
        <StepRow key={i} step={step} mode={mode} />
      ))}
    </ul>
  );
}

export function StepList({ session, mode }: { session: RunSession; mode: Mode }) {
  return (
    <div className="steplist">
      {stepSections(session).map((section) => (
        <section key={section.title} className="step-section">
          <h2 className="step-title">{section.title}</h2>
          {section.blocks.map((block, i) =>
            block.repeat > 1 ? (
              <div key={i} className="step-repeat">
                <span className="step-repeat-count">{block.repeat}×</span>
                <StepRows steps={block.steps} mode={mode} />
              </div>
            ) : (
              <StepRows key={i} steps={block.steps} mode={mode} />
            ),
          )}
        </section>
      ))}
    </div>
  );
}
