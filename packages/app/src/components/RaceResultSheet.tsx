import { useState } from 'react';
import type { FC } from 'react';
import type { IsoDate, RaceResult } from '@openrun/engine';
import { formatRaceDistance } from '../lib/format';
import type { DraftResult } from '../lib/setup/draft';
import { engineErrorMessage } from '../lib/setup/errors';
import { useUnit } from '../lib/unit';
import { ResultFields } from '../screens/setup/steps/FitnessStep';
import { Sheet } from './Sheet';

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
  const [result, setResult] = useState<DraftResult>();
  const [error, setError] = useState<string>();

  const submit = () => {
    if (result?.date === undefined) throw new Error('Save needs a complete result');
    try {
      onSave({ distanceM: result.distanceM, timeS: result.timeS, date: result.date });
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e));
    }
  };

  return (
    <Sheet title={TITLE} onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">{TITLE}</h2>
        <div className="setup-fields">
          <ResultFields
            name="Result"
            options={[{ label: formatRaceDistance(distanceM, unit), distanceM }]}
            value={{ distanceM, date, ...(timeS !== undefined && { timeS }) }}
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
            Save
          </button>
          <button type="button" className="preview-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
};
