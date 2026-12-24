import { useState } from 'react';
import type { FC } from 'react';
import { isStartTime } from '@plansays/training';
import type { StartTime } from '@plansays/training';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// time: the one that is set; onSave: without a time removes it, and throws the refusal
export const StartTimeSheet: FC<{
  time?: StartTime;
  onSave: (time?: StartTime) => void;
  onClose: () => void;
}> = ({ time, onSave, onClose }) => {
  const { adjust, shared } = useText();
  const [value, setValue] = useState(time ?? '');
  const [error, setError] = useProblem();

  const save = (next?: StartTime) => {
    try {
      onSave(next);
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <SheetForm
      title={adjust.sessionOption.startTime.title}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={!isStartTime(value)} onClick={() => save(value)}>
            {shared.save}
          </Button>
          {time !== undefined && (
            <Button kind="quiet" onClick={() => save()}>
              {adjust.startTime.remove}
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <label className="setup-field">
          <span className="setup-label">{adjust.startTime.time}</span>
          <input
            className="setup-input setup-input-num"
            type="time"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(undefined);
            }}
          />
        </label>
      </div>
    </SheetForm>
  );
};
