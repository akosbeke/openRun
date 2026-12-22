import { useState } from 'react';
import type { FC } from 'react';
import { WEEKDAYS, runDaysOn, sameRunDays } from '@openrun/engine';
import type { IsoDate, Plan, RunDays, Weekday } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { DayPicker, toggleDay } from '../screens/setup/DayPicker';
import { Stepper } from '../screens/setup/Stepper';
import { changeMondays } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { mondayMessages, useProblemMessage } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { StartMonday } from './StartMonday';
import { Button } from './ui/Button';
import { Hint } from './ui/Hint';

const own = (text: Text): OwnMessages => ({
  ...mondayMessages(text),
  'long-run-day': 'Long run day must be one of the available days.',
});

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
  const text = useText();
  const problemMessage = useProblemMessage();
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
            {text.shared.cancel}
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
      propose({ op: 'changeDays', args: { change: { from, days } } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, own(text)));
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
            {text.shared.previewChange}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {text.shared.cancel}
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
          disabled={WEEKDAYS.filter((d) => !availableDays.includes(d))}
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
