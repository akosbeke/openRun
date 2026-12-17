import { useId, useState } from 'react';
import type { FC } from 'react';
import { setGoalTime } from '@openrun/engine';
import type { Plan } from '@openrun/engine';
import { formatRaceTime } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage, goalPaceMessage } from '../lib/setup/errors';
import { formatTime, parseTime } from '../lib/setup/time';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

export const GoalTimeSheet: FC<{
  plan: Plan;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, propose, onClose }) => {
  const unit = useUnit();
  const current = plan.request.kind === 'race' ? plan.request.race.goalTimeS : undefined;
  const [text, setText] = useState(current === undefined ? '' : formatTime(current));
  const [error, setError] = useState<string>();
  const hintId = useId();

  const goalTimeS = text.trim() === '' ? undefined : parseTime(text);

  const submit = (goal: number | undefined) => {
    try {
      propose(
        setGoalTime(plan, goal),
        goal === undefined ? 'Goal time cleared' : `Goal time: ${formatRaceTime(goal)}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, { goalTimeS: goalPaceMessage(unit) }));
    }
  };

  return (
    <SheetForm
      title="Goal time"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button
            disabled={goalTimeS === undefined || goalTimeS === null}
            onClick={() => submit(goalTimeS ?? undefined)}
          >
            Preview change
          </Button>
          {current !== undefined && (
            <Button kind="quiet" onClick={() => submit(undefined)}>
              Clear goal
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">Time</span>
            <input
              className="setup-input setup-input-num"
              type="text"
              placeholder="50:00"
              aria-describedby={hintId}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          </label>
          <span id={hintId} className="setup-hint">
            Your target for race day. Paces don't change.
          </span>
          {goalTimeS === null && (
            <span role="status" className="setup-hint">
              Write the time as 22:30 or 1:05:00.
            </span>
          )}
        </div>
      </div>
    </SheetForm>
  );
};
