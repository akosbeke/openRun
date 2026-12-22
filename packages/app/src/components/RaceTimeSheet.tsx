import { useState } from 'react';
import type { FC } from 'react';
import type { IsoDate, RaceResult } from '@openrun/engine';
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

// initial: a result with a time can be previewed at once
export const RaceTimeSheet: FC<{
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
  initial?: { distanceM: number; date: IsoDate; timeS?: number };
  source?: RaceResult['source'];
}> = ({ today, propose, onClose, initial, source }) => {
  const unit = useUnit();
  const [result, setResult] = useState<DraftResult | undefined>(() =>
    initial?.timeS === undefined ? undefined : { ...initial, timeS: initial.timeS },
  );
  const [error, setError] = useState<string>();

  const submit = () => {
    if (result?.date === undefined) throw new Error('Preview change needs a complete result');
    const { distanceM, timeS, date } = result;
    try {
      const unchanged = distanceM === initial?.distanceM && date === initial.date;
      const raceResult = { distanceM, timeS, date, ...(source && unchanged && { source }) };
      propose(
        { op: 'recalibrate', args: { result: raceResult } },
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
