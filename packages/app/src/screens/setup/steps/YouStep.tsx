import type { FC } from 'react';
import type { DistanceUnit, Level } from '@openrun/engine';
import { useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';

const LEVELS: readonly {
  level: Level;
  label: string;
  detail: string | Record<DistanceUnit, string>;
}[] = [
  {
    level: 1,
    label: 'New',
    detail: {
      km: 'Just starting, or running under 15 km a week.',
      mi: 'Just starting, or running under 10 miles a week.',
    },
  },
  { level: 2, label: 'Returning', detail: 'You have run before and are building back up.' },
  {
    level: 3,
    label: 'Regular',
    detail: {
      km: 'You run most weeks and can do 5 km comfortably.',
      mi: 'You run most weeks and can do 3 miles comfortably.',
    },
  },
  {
    level: 4,
    label: 'Advanced',
    detail: {
      km: 'You regularly run 10 km+ and do some structured sessions.',
      mi: 'You regularly run 6 miles+ and do some structured sessions.',
    },
  },
  {
    level: 5,
    label: 'Competitive',
    detail: 'You train to race, with intervals and tempo most weeks.',
  },
];

export const YouStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const you = draft.you ?? {};
  const set = <K extends keyof typeof you>(key: K, value: (typeof you)[K] | undefined) =>
    update({ you: setAnswer(you, key, value) });
  // The style recommendation depends on these two answers, so a change asks for the style again
  const setBasis = <K extends 'level' | 'injuryHistory'>(key: K, value: (typeof you)[K]) => {
    if (you[key] !== value) update({ you: setAnswer(you, key, value), style: undefined });
  };

  return (
    <div className="setup-fields">
      <ChoiceGroup label="Ability">
        {LEVELS.map(({ level, label, detail }) => (
          <ChoiceRow
            key={level}
            variant="line"
            label={label}
            detail={typeof detail === 'string' ? detail : detail[unit]}
            selected={you.level === level}
            onSelect={() => setBasis('level', level)}
          />
        ))}
      </ChoiceGroup>
      <p className="setup-question">Any running injuries in the last year?</p>
      <p className="setup-why-inline">We ramp more gently and keep more easy days.</p>
      <ChoiceGroup label="Injuries in the last year" columns={2}>
        <ChoiceRow
          variant="chip"
          label="No"
          selected={you.injuryHistory === false}
          onSelect={() => setBasis('injuryHistory', false)}
        />
        <ChoiceRow
          variant="chip"
          label="Yes"
          selected={you.injuryHistory === true}
          onSelect={() => setBasis('injuryHistory', true)}
        />
      </ChoiceGroup>
      {you.injuryHistory === true && (
        <label className="setup-field">
          <span className="setup-label">
            What happened? <span className="setup-optional">(optional)</span>
          </span>
          <textarea
            className="setup-input setup-textarea"
            rows={3}
            value={you.injuryNotes ?? ''}
            onChange={(e) => set('injuryNotes', e.target.value === '' ? undefined : e.target.value)}
          />
        </label>
      )}
    </div>
  );
};
