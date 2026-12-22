import { useState } from 'react';
import type { FC } from 'react';
import type { IsoDate, RaceResult } from '@openrun/engine';
import type { DraftResult } from '../lib/setup/draft';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { ResultFields } from '../screens/setup/steps/FitnessStep';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const TITLE = 'Your race result';

// The goal race's result, at its distance; onSave throws an engine error the runner can fix.
// timeS: the time saved before, to edit
export const RaceResultSheet: FC<{
  distanceM: number;
  date: IsoDate;
  timeS?: number;
  onSave: (result: RaceResult) => void;
  onClose: () => void;
}> = ({ distanceM, date, timeS, onSave, onClose }) => {
  const unit = useUnit();
  const { format, shared } = useText();
  const [result, setResult] = useState<DraftResult>();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  const submit = () => {
    if (result?.date === undefined) throw new Error('Save needs a complete result');
    try {
      onSave({ distanceM: result.distanceM, timeS: result.timeS, date: result.date });
      onClose();
    } catch (e) {
      setError(problemMessage(e));
    }
  };

  return (
    <SheetForm
      title={TITLE}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={result === undefined} onClick={submit}>
            {shared.save}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <ResultFields
          form="result"
          options={[{ label: format.raceDistance(distanceM, unit), distanceM }]}
          value={{ distanceM, date, ...(timeS !== undefined && { timeS }) }}
          onChange={(r) => {
            setResult(r);
            setError(undefined);
          }}
        />
      </div>
    </SheetForm>
  );
};
