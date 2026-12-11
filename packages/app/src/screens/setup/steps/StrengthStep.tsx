import type { FC } from 'react';
import type { StrengthPrefs, Weekday } from '@openrun/engine';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { DayPicker, toggleDay } from '../DayPicker';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const START_SESSIONS = 2;

export const StrengthStep: FC<StepProps> = ({ draft, update }) => {
  const strength = draft.strength;
  const checklist = strength?.mode === 'checklist';
  const days = strength?.availableDays ?? [];
  const legDay = strength?.legDay ?? 'withHardRuns';
  const sessions = strength?.sessionsPerWeek ?? START_SESSIONS;
  const set = (patch: Partial<StrengthPrefs>) =>
    update({ strength: { ...strength, mode: 'checklist', ...patch } });

  return (
    <div className="setup-fields">
      <ChoiceGroup label="Strength">
        <ChoiceRow
          variant="line"
          label="Off"
          detail="Running only."
          selected={strength?.mode === 'off'}
          onSelect={() => update({ strength: { mode: 'off' } })}
        />
        <ChoiceRow
          variant="line"
          label="Checklist"
          detail="A short list on strength days. Tick it off and go."
          selected={checklist}
          onSelect={() =>
            update({
              strength: {
                mode: 'checklist',
                sessionsPerWeek: START_SESSIONS,
                availableDays: [],
                legDay: 'withHardRuns',
              },
            })
          }
        />
        <ChoiceRow
          variant="line"
          label="openGym"
          detail="Sets and weights from your openGym."
          tag="Later"
          selected={false}
          disabled
          onSelect={() => undefined}
        />
      </ChoiceGroup>
      {checklist && (
        <>
          <Stepper
            label="Sessions per week"
            value={sessions}
            min={1}
            max={4}
            decreaseLabel="Fewer sessions"
            increaseLabel="More sessions"
            onChange={(n) => set({ sessionsPerWeek: n as StrengthPrefs['sessionsPerWeek'] })}
          />
          <DayPicker
            label="Days you can lift"
            selected={days}
            onToggle={(day: Weekday) => set({ availableDays: toggleDay(days, day) })}
          />
          {days.length > 0 && sessions > days.length && (
            <p role="status" className="setup-hint">
              {sessions} sessions need {sessions} days, and you picked {days.length}. Add a day or
              lift less often.
            </p>
          )}
          <ChoiceGroup label="Leg day goes">
            <ChoiceRow
              variant="line"
              label="With my hard runs"
              detail="Hard days hard, easy days easy. The next rest day covers both."
              tag="Recommended"
              selected={legDay === 'withHardRuns'}
              onSelect={() => set({ legDay: 'withHardRuns' })}
            />
            <ChoiceRow
              variant="line"
              label="On separate days"
              detail="On easy or rest days, two days or more before a hard run."
              selected={legDay === 'separate'}
              onSelect={() => set({ legDay: 'separate' })}
            />
          </ChoiceGroup>
        </>
      )}
    </div>
  );
};
