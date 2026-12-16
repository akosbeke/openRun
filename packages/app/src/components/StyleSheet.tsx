import { useState } from 'react';
import type { FC } from 'react';
import { changeStyle, styleOn } from '@openrun/engine';
import type { IsoDate, Plan, Style } from '@openrun/engine';
import { ChoiceGroup, ChoiceRow } from '../screens/setup/ChoiceRow';
import { DIFFICULTIES, VOLUMES } from '../screens/setup/styleOptions';
import { mondaysFrom } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { Sheet } from './Sheet';
import { StartMonday } from './StartMonday';

const FIELD_MESSAGES = {
  'change.from': 'Pick a Monday inside your plan, from today on.',
  // The sheet keeps Preview off for an unchanged style, so this is the empty diff
  change: 'This change does not affect the weeks left in your plan.',
  'plan.weeks': 'A repeated week in your plan cannot change its style.',
};

const sameStyle = (a: Style, b: Style) => a.volume === b.volume && a.difficulty === b.difficulty;

export const StyleSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const mondays = mondaysFrom(plan, today);
  const [from, setFrom] = useState(mondays[0]);
  const [style, setStyle] = useState<Style | undefined>(
    mondays[0] === undefined ? undefined : styleOn(plan, mondays[0]),
  );
  const [error, setError] = useState<string>();

  if (from === undefined || style === undefined) {
    return (
      <Sheet title="Volume and difficulty" onClose={onClose}>
        <div className="race-time">
          <h2 className="adjust-title">Volume and difficulty</h2>
          <p className="setup-hint">Your plan has no full week left to change.</p>
          <div className="preview-actions">
            <button type="button" className="preview-cancel" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </Sheet>
    );
  }

  const edit = (next: Style) => {
    setStyle(next);
    setError(undefined);
  };

  const submit = () => {
    try {
      propose(
        changeStyle(plan, { from, style }, today),
        `Volume and difficulty: from ${formatDate(from, 'short')}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, FIELD_MESSAGES));
    }
  };

  return (
    <Sheet title="Volume and difficulty" onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">Volume and difficulty</h2>
        <div className="setup-fields">
          <StartMonday
            mondays={mondays}
            today={today}
            value={from}
            onChange={(date) => {
              setFrom(date);
              edit(styleOn(plan, date));
            }}
          />
          <ChoiceGroup label="Weekly distance">
            {VOLUMES.map(({ value, label, detail }) => (
              <ChoiceRow
                key={value}
                variant="line"
                label={label}
                detail={detail}
                selected={style.volume === value}
                onSelect={() => edit({ ...style, volume: value })}
              />
            ))}
          </ChoiceGroup>
          <ChoiceGroup label="Difficulty">
            {DIFFICULTIES.map(({ value, label, detail }) => (
              <ChoiceRow
                key={value}
                variant="line"
                label={label}
                detail={detail}
                selected={style.difficulty === value}
                onSelect={() => edit({ ...style, difficulty: value })}
              />
            ))}
          </ChoiceGroup>
        </div>
        {error !== undefined && (
          <p role="alert" className="setup-hint">
            {error}
          </p>
        )}
        <div className="preview-actions">
          <button
            type="button"
            className="preview-apply"
            disabled={sameStyle(style, styleOn(plan, from))}
            onClick={submit}
          >
            Preview change
          </button>
          <button type="button" className="preview-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
};
