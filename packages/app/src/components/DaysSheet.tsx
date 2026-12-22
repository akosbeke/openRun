import { useState } from 'react';
import type { FC } from 'react';
import { WEEKDAYS, runDaysOn, sameRunDays } from '@openrun/engine';
import type { IsoDate, Plan, RunDays, Weekday } from '@openrun/engine';
import { DayPicker, toggleDay } from '../screens/setup/DayPicker';
import { Stepper } from '../screens/setup/Stepper';
import { changeMondays } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { mondayMessages, useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { StartMonday } from './StartMonday';
import { Button } from './ui/Button';
import { Hint } from './ui/Hint';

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
  const { adjust, shared } = text;
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];

  if (from === undefined) {
    return (
      <SheetForm
        title={adjust.option.days.title}
        onClose={onClose}
        actions={
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        }
      >
        <p className="setup-hint">{adjust.noWeekLeft}</p>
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
      setError(problemMessage(e, { ...mondayMessages(text), ...adjust.days.problem }));
    }
  };

  return (
    <SheetForm
      title={adjust.option.days.title}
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
          label={shared.runDays.perWeek}
          value={runsPerWeek}
          min={plan.request.kind === 'race' ? 2 : 1}
          max={7}
          decreaseLabel={shared.runDays.fewer}
          increaseLabel={shared.runDays.more}
          onChange={(n) => edit({ ...draft, runsPerWeek: n })}
        />
        <DayPicker
          label={shared.runDays.available}
          selected={availableDays}
          onToggle={toggleAvailable}
        />
        <DayPicker
          label={shared.runDays.longRun}
          selected={longRunDay === undefined ? [] : [longRunDay]}
          disabled={WEEKDAYS.filter((d) => !availableDays.includes(d))}
          onToggle={(day) => edit({ ...draft, longRunDay: day })}
        />
        <Hint>
          {availableDays.length > 0 &&
            runsPerWeek > availableDays.length &&
            shared.runDays.tooFew(runsPerWeek, availableDays.length)}
        </Hint>
      </div>
    </SheetForm>
  );
};
