import { useState } from 'react';
import type { FC } from 'react';
import type { EaseWindow, IsoDate } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import { Stepper } from '../screens/setup/Stepper';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

export const EaseSheet: FC<{
  today: IsoDate;
  initial?: EaseWindow;
  propose: Propose;
  onClose: () => void;
}> = ({ today, initial, propose, onClose }) => {
  const [start, setStart] = useState<string>(initial?.start ?? today);
  const [days, setDays] = useState(initial?.days ?? 5);
  const { adjust, shared } = useText();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  const submit = () => {
    try {
      propose({ op: 'easeOff', args: { window: { start, days } } });
      onClose();
    } catch (e) {
      setError(problemMessage(e));
    }
  };

  return (
    <SheetForm
      title={adjust.option.ease.title}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={start === ''} onClick={submit}>
            {shared.previewChange}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <label className="setup-field">
          <span className="setup-label">{adjust.starting}</span>
          <input
            className="setup-input setup-input-num"
            type="date"
            min={today}
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setError(undefined);
            }}
          />
        </label>
        <Stepper
          label={adjust.ease.length}
          value={days}
          min={3}
          max={14}
          decreaseLabel={adjust.ease.fewerDays}
          increaseLabel={adjust.ease.moreDays}
          onChange={(n) => {
            setDays(n);
            setError(undefined);
          }}
        />
      </div>
      <p className="setup-hint">{adjust.ease.illHint}</p>
    </SheetForm>
  );
};
