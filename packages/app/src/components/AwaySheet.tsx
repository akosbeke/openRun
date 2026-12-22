import { useState } from 'react';
import type { FC } from 'react';

import type { IsoDate, Plan, Trip } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const TOO_LONG = 'A trip can be up to 28 days. For longer, start a new plan.';

const RUNNING: { value: Trip['running']; label: string }[] = [
  { value: 'none', label: "No, it's a break" },
  { value: 'easy', label: 'Yes, easy runs only' },
];

export const AwaySheet: FC<{
  plan: Plan;
  today: IsoDate;
  initial?: Trip;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, initial, propose, onClose }) => {
  const { format, shared } = useText();
  const [start, setStart] = useState<string>(initial?.start ?? '');
  const [end, setEnd] = useState<string>(initial?.end ?? '');
  const [running, setRunning] = useState<Trip['running']>(initial?.running ?? 'none');
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  const valid = start !== '' && end !== '' && start <= end;

  const submit = () => {
    const trip: Trip = { start, end, running };
    try {
      propose({ op: 'goAway', args: { trip } });
      onClose();
    } catch (e) {
      const first = plan.weeks[0]?.startDate;
      const startMessage =
        start < today
          ? 'Pick a start date from today on.'
          : first !== undefined && start < first
            ? `Your plan starts on ${format.date(first, 'short')}.`
            : 'Your plan ends before that date.';
      setError(
        problemMessage(e, {
          'date-past': startMessage,
          'date-outside-plan': startMessage,
          'bad-date': ({ params }) => (params.date === 'start' ? startMessage : TOO_LONG),
          'date-year': ({ params }) => (params.date === 'start' ? startMessage : TOO_LONG),
        }),
      );
    }
  };

  const dateField = (label: string, value: string, min: string, set: (date: string) => void) => (
    <label className="setup-field">
      <span className="setup-label">{label}</span>
      <input
        className="setup-input setup-input-num"
        type="date"
        min={min}
        value={value}
        onChange={(e) => {
          set(e.target.value);
          setError(undefined);
        }}
      />
    </label>
  );

  return (
    <SheetForm
      title="Going away"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={!valid} onClick={submit}>
            {shared.previewChange}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        {dateField('From', start, today, setStart)}
        {dateField('To', end, start || today, setEnd)}
        <fieldset className="setup-field">
          <legend className="setup-label">Will you run while you're away?</legend>
          <div className="choice-list">
            {RUNNING.map(({ value, label }) => (
              <label key={value} className="choice-line">
                <input
                  type="radio"
                  name="running"
                  checked={running === value}
                  onChange={() => {
                    setRunning(value);
                    setError(undefined);
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </SheetForm>
  );
};
