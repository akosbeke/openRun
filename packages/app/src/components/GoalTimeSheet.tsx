import { useId, useState } from 'react';
import type { FC } from 'react';
import { GOAL_PACE_PROBLEM } from '@openrun/engine';
import type { Plan } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { parseTime } from '../lib/setup/time';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Hint } from './ui/Hint';

export const GoalTimeSheet: FC<{
  plan: Plan;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, propose, onClose }) => {
  const unit = useUnit();
  const { adjust, format, problem, shared } = useText();
  const current = plan.request.kind === 'race' ? plan.request.race.goalTimeS : undefined;
  const [text, setText] = useState(current === undefined ? '' : format.raceTime(current));
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  const hintId = useId();

  const goalTimeS = text.trim() === '' ? undefined : parseTime(text);

  const submit = (goal: number | undefined) => {
    try {
      propose({ op: 'setGoalTime', args: goal === undefined ? {} : { goalTimeS: goal } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, { 'no-goal-time': problem(GOAL_PACE_PROBLEM, unit) }));
    }
  };

  return (
    <SheetForm
      title={adjust.option.goalTime.title}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button
            disabled={goalTimeS === undefined || goalTimeS === null}
            onClick={() => submit(goalTimeS ?? undefined)}
          >
            {shared.previewChange}
          </Button>
          {current !== undefined && (
            <Button kind="quiet" onClick={() => submit(undefined)}>
              {adjust.goalTime.clear}
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">{adjust.goalTime.time}</span>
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
            {shared.goalTimeHint}
          </span>
          <Hint>{goalTimeS === null && shared.raceTimeHint}</Hint>
        </div>
      </div>
    </SheetForm>
  );
};
