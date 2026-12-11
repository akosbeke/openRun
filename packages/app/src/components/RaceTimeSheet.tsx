import { useState } from 'react';
import type { FC } from 'react';
import { EngineError, InvalidRequestError, PlanInvariantError, recalibrate } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { formatKm, formatRaceTime } from '../lib/format';
import type { Propose } from '../lib/planStore';
import type { DraftResult } from '../lib/setup/draft';
import { ENGINE_BUG_MESSAGE, invalidMessage } from '../lib/setup/errors';
import { MAIN, ResultFields } from '../screens/setup/steps/FitnessStep';
import { Sheet } from './Sheet';

// The engine names notBefore (today) when no week after this one is left to change
const NO_WEEK_LEFT = 'Your plan has no full week left to update.';

export const RaceTimeSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const [result, setResult] = useState<DraftResult>();
  const [error, setError] = useState<string>();

  const submit = () => {
    if (result?.date === undefined) throw new Error('Preview change needs a complete result');
    const { distanceM, timeS, date } = result;
    try {
      const proposal = recalibrate(plan, { distanceM, timeS, date }, today);
      propose(proposal, `Update race time: ${formatKm(distanceM)} in ${formatRaceTime(timeS)}`);
      onClose();
    } catch (e) {
      if (e instanceof InvalidRequestError) {
        setError(e.field === 'notBefore' ? NO_WEEK_LEFT : invalidMessage(e));
      } else if (e instanceof PlanInvariantError) {
        console.error(e);
        setError(ENGINE_BUG_MESSAGE);
      } else if (e instanceof EngineError) setError(e.message);
      else throw e;
    }
  };

  return (
    <Sheet title="Update race time" onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">Update race time</h2>
        <div className="setup-fields">
          <ResultFields
            name="Result"
            options={MAIN}
            value={{ date: today }}
            onChange={(r) => {
              setResult(r);
              setError(undefined);
            }}
          />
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
            disabled={result === undefined}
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
