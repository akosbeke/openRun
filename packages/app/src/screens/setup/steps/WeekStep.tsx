import type { FC } from 'react';
import { WEEKDAYS } from '@plansays/engine';
import type { Weekday } from '@plansays/engine';
import { Hint } from '../../../components/ui/Hint';
import { useText } from '../../../lib/text';
import { DayPicker, toggleDay } from '../DayPicker';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const START_RUNS = 4;

export const WeekStep: FC<StepProps> = ({ draft, update }) => {
  const {
    shared: { runDays },
  } = useText();
  const week = draft.week ?? {};
  // The shown runs per week is saved with the days, so leaving the stepper alone still answers it
  const runsPerWeek = week.runsPerWeek ?? START_RUNS;
  const days = week.availableDays ?? [];
  const { longRunDay, ...rest } = week;

  const toggleAvailable = (day: Weekday) => {
    const availableDays = toggleDay(days, day);
    update({
      week: {
        ...rest,
        runsPerWeek,
        availableDays,
        ...(longRunDay !== undefined && availableDays.includes(longRunDay) && { longRunDay }),
      },
    });
  };

  return (
    <div className="setup-fields">
      <Stepper
        label={runDays.perWeek}
        value={runsPerWeek}
        min={2}
        max={7}
        decreaseLabel={runDays.fewer}
        increaseLabel={runDays.more}
        onChange={(n) => update({ week: { ...week, runsPerWeek: n } })}
      />
      <DayPicker label={runDays.available} selected={days} onToggle={toggleAvailable} />
      <DayPicker
        label={runDays.longRun}
        selected={longRunDay === undefined ? [] : [longRunDay]}
        disabled={WEEKDAYS.filter((d) => !days.includes(d))}
        onToggle={(day) => update({ week: { ...week, runsPerWeek, longRunDay: day } })}
      />
      <Hint>
        {days.length > 0 && runsPerWeek > days.length && runDays.tooFew(runsPerWeek, days.length)}
      </Hint>
    </div>
  );
};
