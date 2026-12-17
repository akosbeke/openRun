import { useState } from 'react';
import type { FC } from 'react';
import { easeOff } from '@openrun/engine';
import type { EaseWindow, IsoDate, Plan } from '@openrun/engine';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { Stepper } from '../screens/setup/Stepper';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

export const EaseSheet: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  initial?: EaseWindow;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, pendingIds, initial, propose, onClose }) => {
  const [start, setStart] = useState<string>(initial?.start ?? today);
  const [days, setDays] = useState(initial?.days ?? 5);
  const [error, setError] = useState<string>();

  const submit = () => {
    try {
      const proposal = easeOff(plan, { start, days }, today, pendingIds);
      propose(proposal, `Not feeling 100% · ${days} days from ${formatDate(start, 'short')}`);
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e));
    }
  };

  return (
    <SheetForm
      title="Not feeling 100%"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={start === ''} onClick={submit}>
            Preview change
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <label className="setup-field">
          <span className="setup-label">Starting</span>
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
          label="For"
          value={days}
          min={3}
          max={14}
          decreaseLabel="Fewer days"
          increaseLabel="More days"
          onChange={(n) => {
            setDays(n);
            setError(undefined);
          }}
        />
      </div>
      <p className="setup-hint">If you're ill, take a full break instead: use Going away.</p>
    </SheetForm>
  );
};
