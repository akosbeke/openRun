import { useState } from 'react';
import type { FC } from 'react';
import { changeUnit } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan } from '@openrun/engine';
import { changeMondays } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { Sheet } from './Sheet';
import { StartMonday } from './StartMonday';

const FIELD_MESSAGES = {
  'change.from': 'Pick a Monday inside your plan, from today on.',
  // A week with only a race holds nothing to re-plan
  change: 'This change does not affect the weeks left in your plan.',
  'plan.weeks': 'A repeated week in your plan cannot change its units.',
};

const WORDS: Record<DistanceUnit, string> = { km: 'kilometres', mi: 'miles' };

// Only for a plan that can follow the unit (planCanFollow). pendingIds: the treadmill runs waiting
// for their speeds
export const UnitSheet: FC<{
  plan: Plan;
  unit: DistanceUnit;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose(): void;
}> = ({ plan, unit, today, pendingIds, propose, onClose }) => {
  const mondays = changeMondays(plan, today, pendingIds);
  const [picked, setPicked] = useState<IsoDate>();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];
  if (from === undefined) return null;

  const title = `Plan in ${WORDS[unit]} too?`;

  const submit = () => {
    try {
      propose(
        changeUnit(plan, { from, unit }, today, pendingIds),
        `Plan in ${WORDS[unit]}: from ${formatDate(from, 'short')}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, FIELD_MESSAGES));
    }
  };

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">{title}</h2>
        <p className="body">
          {`Runs are re-planned to round ${WORDS[unit]}, so weekly distances shift a little.`}
        </p>
        <StartMonday
          mondays={mondays}
          today={today}
          value={from}
          onChange={(date) => {
            setPicked(date);
            setError(undefined);
          }}
        />
        {error !== undefined && (
          <p role="alert" className="setup-hint">
            {error}
          </p>
        )}
        <div className="preview-actions">
          <button type="button" className="preview-apply" onClick={submit}>
            Preview change
          </button>
          <button type="button" className="preview-cancel" onClick={onClose}>
            Not now
          </button>
        </div>
      </div>
    </Sheet>
  );
};
