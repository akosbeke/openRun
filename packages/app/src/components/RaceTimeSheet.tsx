import { useState } from 'react';
import type { FC } from 'react';
import type { IsoDate, RaceResult } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import type { DraftResult } from '../lib/setup/draft';
import { useProblemMessage } from '../lib/problemMessage';
import { ResultFields, raceOptions } from '../screens/setup/steps/FitnessStep';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

// initial: a result with a time can be previewed at once
export const RaceTimeSheet: FC<{
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
  initial?: { distanceM: number; date: IsoDate; timeS?: number };
  source?: RaceResult['source'];
}> = ({ today, propose, onClose, initial, source }) => {
  const [result, setResult] = useState<DraftResult | undefined>(() =>
    initial?.timeS === undefined ? undefined : { ...initial, timeS: initial.timeS },
  );
  const text = useText();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  const submit = () => {
    if (result?.date === undefined) throw new Error('Preview change needs a complete result');
    const { distanceM, timeS, date } = result;
    try {
      const unchanged = distanceM === initial?.distanceM && date === initial.date;
      const raceResult = { distanceM, timeS, date, ...(source && unchanged && { source }) };
      propose({ op: 'recalibrate', args: { result: raceResult } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, { 'result-after-race': 'Date must not be after the race date.' }));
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
            {text.shared.previewChange}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {text.shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <ResultFields
          form="result"
          options={raceOptions(text)}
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
