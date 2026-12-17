import { useState } from 'react';
import type { FC } from 'react';
import { changeDays, runDaysOn, sameRunDays } from '@openrun/engine';
import type { IsoDate, Plan, RunDays, Weekday } from '@openrun/engine';
import { DayPicker, WEEKDAYS, toggleDay } from '../screens/setup/DayPicker';
import { Stepper } from '../screens/setup/Stepper';
import { changeMondays } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { SheetForm } from './SheetForm';
import { StartMonday } from './StartMonday';
import { Button } from './ui/Button';
import { Hint } from './ui/Hint';

const FIELD_MESSAGES = {
  'change.from': 'Pick a Monday inside your plan, from today on.',
  change: 'Change at least one thing.',
  'plan.weeks': 'A repeated week in your plan cannot change its days.',
};

// The long run day stays unset until picked, as in setup
type Draft = Omit<RunDays, 'longRunDay'> & { longRunDay?: Weekday };

export const DaysSheet: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, pendingIds, propose, onClose }) => {
  const mondays = changeMondays(plan, today, pendingIds);
  const [picked, setPicked] = useState<IsoDate>();
  const [edited, setEdited] = useState<Draft>();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];

  if (from === undefined) {
    return (
      <SheetForm
        title="Change running days"
        onClose={onClose}
        actions={
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        }
      >
        <p className="setup-hint">Your plan has no full week left to change.</p>
      </SheetForm>
    );
  }

  const draft: Draft = edited ?? runDaysOn(plan, from);
  const { availableDays, longRunDay, runsPerWeek } = draft;
  const days = longRunDay === undefined ? undefined : { availableDays, longRunDay, runsPerWeek };
  const valid =
    days !== undefined &&
    runsPerWeek <= availableDays.length &&
    !sameRunDays(days, runDaysOn(plan, from));

  const edit = (next: Draft | undefined) => {
    setEdited(next);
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
        changeDays(plan, { from, days }, today, pendingIds),
        `Change running days: from ${formatDate(from, 'short')}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e, FIELD_MESSAGES));
    }
  };

  return (
    <SheetForm
      title="Change running days"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={!valid} onClick={submit}>
            Preview change
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <StartMonday
          mondays={mondays}
          today={today}
          value={from}
          onChange={(date) => {
            setPicked(date);
            edit(undefined);
          }}
        />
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
        <Hint>
          {availableDays.length > 0 && runsPerWeek > availableDays.length && (
            <>
              {runsPerWeek} runs need {runsPerWeek} days, and you picked {availableDays.length}. Add
              a day or run less often.
            </>
          )}
        </Hint>
      </div>
    </SheetForm>
  );
};
