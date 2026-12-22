import type { FC } from 'react';
import { WEEKDAYS } from '@openrun/engine';
import type { Weekday } from '@openrun/engine';
import { Hint } from '../../../components/ui/Hint';
import { DayPicker, toggleDay } from '../DayPicker';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const START_RUNS = 4;

export const WeekStep: FC<StepProps> = ({ draft, update }) => {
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
        label="Runs per week"
        value={runsPerWeek}
        min={2}
        max={7}
        decreaseLabel="Fewer runs"
        increaseLabel="More runs"
        onChange={(n) => update({ week: { ...week, runsPerWeek: n } })}
      />
      <DayPicker label="Days you can run" selected={days} onToggle={toggleAvailable} />
      <DayPicker
        label="Long run day"
        selected={longRunDay === undefined ? [] : [longRunDay]}
        disabled={WEEKDAYS.filter((d) => !days.includes(d))}
        onToggle={(day) => update({ week: { ...week, runsPerWeek, longRunDay: day } })}
      />
      <Hint>
        {days.length > 0 && runsPerWeek > days.length && (
          <>
            {runsPerWeek} runs need {runsPerWeek} days, and you picked {days.length}. Add a day or
            run less often.
          </>
        )}
      </Hint>
    </div>
  );
};
