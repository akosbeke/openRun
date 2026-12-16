import { useState } from 'react';
import type { FC } from 'react';
import { goAway } from '@openrun/engine';
import type { IsoDate, Plan, Trip } from '@openrun/engine';
import { formatDate, formatDateRange } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { Sheet } from './Sheet';

const FIELD_MESSAGES = {
  'trip.end': 'A trip can be up to 28 days. For longer, start a new plan.',
  trip: "Your trip can't include race day.",
};

const RUNNING: { value: Trip['running']; label: string }[] = [
  { value: 'none', label: "No, it's a break" },
  { value: 'easy', label: 'Yes, easy runs only' },
];

export const AwaySheet: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  initial?: Trip;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, pendingIds, initial, propose, onClose }) => {
  const [start, setStart] = useState<string>(initial?.start ?? '');
  const [end, setEnd] = useState<string>(initial?.end ?? '');
  const [running, setRunning] = useState<Trip['running']>(initial?.running ?? 'none');
  const [error, setError] = useState<string>();

  const valid = start !== '' && end !== '' && start <= end;

  const submit = () => {
    const trip: Trip = { start, end, running };
    try {
      const proposal = goAway(plan, trip, today, pendingIds);
      propose(
        proposal,
        `Going away ${formatDateRange(start, end)}${running === 'easy' ? ' · easy runs' : ''}`,
      );
      onClose();
    } catch (e) {
      const first = plan.weeks[0]?.startDate;
      const startMessage =
        start < today
          ? 'Pick a start date from today on.'
          : first !== undefined && start < first
            ? `Your plan starts on ${formatDate(first, 'short')}.`
            : 'Your plan ends before that date.';
      setError(engineErrorMessage(e, { ...FIELD_MESSAGES, 'trip.start': startMessage }));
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
    <Sheet title="Going away" onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">Going away</h2>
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
        {error !== undefined && (
          <p role="alert" className="setup-hint">
            {error}
          </p>
        )}
        <div className="preview-actions">
          <button type="button" className="preview-apply" disabled={!valid} onClick={submit}>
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
