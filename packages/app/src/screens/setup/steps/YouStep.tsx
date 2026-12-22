import type { FC } from 'react';
import type { Level } from '@openrun/engine';
import { useText } from '../../../lib/text';
import { useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { OptionalLabel } from '../OptionalLabel';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';

const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];

export const YouStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const {
    setup: { you: words },
  } = useText();
  const you = draft.you ?? {};
  const set = <K extends keyof typeof you>(key: K, value: (typeof you)[K] | undefined) =>
    update({ you: setAnswer(you, key, value) });
  // The style recommendation depends on these two answers, so a change asks for the style again
  const setBasis = <K extends 'level' | 'injuryHistory'>(key: K, value: (typeof you)[K]) => {
    if (you[key] !== value) update({ you: setAnswer(you, key, value), style: undefined });
  };

  return (
    <div className="setup-fields">
      <ChoiceGroup label={words.level} hideLabel>
        {LEVELS.map((level) => (
          <ChoiceRow
            key={level}
            label={words.levelOption[level].label}
            detail={words.levelOption[level].detail[unit]}
            selected={you.level === level}
            onSelect={() => setBasis('level', level)}
          />
        ))}
      </ChoiceGroup>
      <p className="setup-question">{words.injuryQuestion}</p>
      <p className="setup-why-inline">{words.injuryWhy}</p>
      <ChoiceGroup label={words.injuries} hideLabel columns={2}>
        <ChoiceRow
          variant="chip"
          label={words.no}
          selected={you.injuryHistory === false}
          onSelect={() => setBasis('injuryHistory', false)}
        />
        <ChoiceRow
          variant="chip"
          label={words.yes}
          selected={you.injuryHistory === true}
          onSelect={() => setBasis('injuryHistory', true)}
        />
      </ChoiceGroup>
      {you.injuryHistory === true && (
        <label className="setup-field">
          <OptionalLabel value={words.injuryNotes} />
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
