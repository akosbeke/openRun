import { useState } from 'react';
import type { FC } from 'react';
import { recalibrate } from '@openrun/engine';
import type { IsoDate, Plan, RaceResult } from '@openrun/engine';
import { formatRaceDistance, formatRaceTime } from '../lib/format';
import type { Propose } from '../lib/planStore';
import type { DraftResult } from '../lib/setup/draft';
import { engineErrorMessage } from '../lib/setup/errors';
import { useUnit } from '../lib/unit';
import { MAIN, ResultFields } from '../screens/setup/steps/FitnessStep';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// The engine names notBefore (today) when no week after this one is left to change
const NO_WEEK_LEFT = 'Your plan has no full week left to update.';

export const RaceTimeSheet: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose: () => void;
  initial?: { distanceM: number; date: IsoDate };
  source?: RaceResult['source'];
}> = ({ plan, today, pendingIds, propose, onClose, initial, source }) => {
  const unit = useUnit();
  const [result, setResult] = useState<DraftResult>();
  const [error, setError] = useState<string>();

  const submit = () => {
    if (result?.date === undefined) throw new Error('Preview change needs a complete result');
    const { distanceM, timeS, date } = result;
    try {
      const unchanged = distanceM === initial?.distanceM && date === initial.date;
      const proposal = recalibrate(
        plan,
        { distanceM, timeS, date, ...(source && unchanged && { source }) },
        today,
        pendingIds,
      );
      propose(
        proposal,
        `Update race time: ${formatRaceDistance(distanceM, unit)} in ${formatRaceTime(timeS)}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, { notBefore: NO_WEEK_LEFT }));
    }
  };

  return (
    <SheetForm
      title="Update race time"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={result === undefined} onClick={submit}>
            Preview change
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <ResultFields
          name="Result"
          options={MAIN}
          value={initial ?? { date: today }}
          onChange={(r) => {
            setResult(r);
            setError(undefined);
          }}
        />
      </div>
    </SheetForm>
  );
};
