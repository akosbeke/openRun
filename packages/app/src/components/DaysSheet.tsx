import { useState } from 'react';
import type { FC } from 'react';
import { changeDays, runDaysOn, sameRunDays } from '@openrun/engine';
import type { IsoDate, Plan, RunDays, Weekday } from '@openrun/engine';
import { DayPicker, WEEKDAYS, toggleDay } from '../screens/setup/DayPicker';
import { Stepper } from '../screens/setup/Stepper';
import { nextMonday } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { Sheet } from './Sheet';

const FIELD_MESSAGES = {
  'change.from': 'Pick a Monday inside your plan, from today on.',
  change: 'Change at least one thing.',
  'plan.weeks': 'A repeated week in your plan cannot change its days.',
};

// The long run day stays unset until picked, as in setup
type Draft = Omit<RunDays, 'longRunDay'> & { longRunDay?: Weekday };

const startLabel = (date: IsoDate, today: IsoDate) => {
  const label = `${formatDate(date, 'weekday')} ${formatDate(date, 'short')}`;
  if (date === today) return `${label} (today)`;
  return date === nextMonday(today) ? `${label} (next week)` : label;
};

export const DaysSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const mondays = plan.weeks
    .map((w) => w.startDate)
    .filter((date) => date >= today && formatDate(date, 'weekday') === 'Mon');
  const [from, setFrom] = useState(mondays[0]);
  const [draft, setDraft] = useState<Draft | undefined>(
    mondays[0] === undefined ? undefined : runDaysOn(plan, mondays[0]),
  );
  const [error, setError] = useState<string>();

  if (from === undefined || draft === undefined) {
    return (
      <Sheet title="Change running days" onClose={onClose}>
        <div className="race-time">
          <h2 className="adjust-title">Change running days</h2>
          <p className="setup-hint">Your plan has no full week left to change.</p>
          <div className="preview-actions">
            <button type="button" className="preview-cancel" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </Sheet>
    );
  }

  const { availableDays, longRunDay, runsPerWeek } = draft;
  const days = longRunDay === undefined ? undefined : { availableDays, longRunDay, runsPerWeek };
  const valid =
    days !== undefined &&
    runsPerWeek <= availableDays.length &&
    !sameRunDays(days, runDaysOn(plan, from));

  const edit = (next: Draft) => {
    setDraft(next);
    setError(undefined);
  };

  const toggleAvailable = (day: Weekday) => {
    const nextDays = toggleDay(availableDays, day);
    edit({
      availableDays: nextDays,
      runsPerWeek,
      ...(longRunDay !== undefined && nextDays.includes(longRunDay) && { longRunDay }),
    });
  };

  const submit = () => {
    if (days === undefined) throw new Error('Preview change needs a long run day');
    try {
      propose(
        changeDays(plan, { from, days }, today),
        `Change running days: from ${formatDate(from, 'short')}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, FIELD_MESSAGES));
    }
  };

  return (
    <Sheet title="Change running days" onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">Change running days</h2>
        <div className="setup-fields">
          <label className="setup-field">
            <span className="setup-label">Starting</span>
            <select
              className="setup-input"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                edit(runDaysOn(plan, e.target.value));
              }}
            >
              {mondays.map((date) => (
                <option key={date} value={date}>
                  {startLabel(date, today)}
                </option>
              ))}
            </select>
          </label>
          <Stepper
            label="Runs per week"
            value={runsPerWeek}
            min={plan.request.kind === 'race' ? 2 : 1}
            max={7}
            decreaseLabel="Fewer runs"
            increaseLabel="More runs"
            onChange={(n) => edit({ ...draft, runsPerWeek: n })}
          />
          <DayPicker label="Days you can run" selected={availableDays} onToggle={toggleAvailable} />
          <DayPicker
            label="Long run day"
            selected={longRunDay === undefined ? [] : [longRunDay]}
            disabled={WEEKDAYS.map((w) => w.day).filter((d) => !availableDays.includes(d))}
            onToggle={(day) => edit({ ...draft, longRunDay: day })}
          />
          {availableDays.length > 0 && runsPerWeek > availableDays.length && (
            <p role="status" className="setup-hint">
              {runsPerWeek} runs need {runsPerWeek} days, and you picked {availableDays.length}. Add
              a day or run less often.
            </p>
          )}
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
