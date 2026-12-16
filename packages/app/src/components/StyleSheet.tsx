import { useState } from 'react';
import type { FC } from 'react';
import { changeStyle, styleOn } from '@openrun/engine';
import type { IsoDate, Plan, Style } from '@openrun/engine';
import { ChoiceGroup, ChoiceRow } from '../screens/setup/ChoiceRow';
import { DIFFICULTIES, VOLUMES } from '../screens/setup/styleOptions';
import { changeMondays } from '../lib/dates';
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
  pendingIds: readonly string[];
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, pendingIds, propose, onClose }) => {
  const mondays = changeMondays(plan, today, pendingIds);
  const [picked, setPicked] = useState<IsoDate>();
  const [edited, setEdited] = useState<Style>();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];

  if (from === undefined) {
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

  const style = edited ?? styleOn(plan, from);

  const edit = (next: Style | undefined) => {
    setEdited(next);
    setError(undefined);
  };

  const submit = () => {
    try {
      propose(
        changeStyle(plan, { from, style }, today, pendingIds),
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
              setPicked(date);
              edit(undefined);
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
