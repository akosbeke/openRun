import type { FC } from 'react';
import { STRENGTH_MINUTES } from '@openrun/engine';
import type { StrengthPrefs, Weekday } from '@openrun/engine';
import { Hint } from '../../../components/ui/Hint';
import { useText } from '../../../lib/text';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { DayPicker, toggleDay } from '../DayPicker';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const START_SESSIONS = 2;
const START_FOCUS = 'running';
const START_MINUTES = 30;

export const StrengthStep: FC<StepProps> = ({ draft, update }) => {
  const { format } = useText();
  const strength = draft.strength;
  const checklist = strength?.mode === 'checklist';
  const days = strength?.availableDays ?? [];
  const legDay = strength?.legDay ?? 'withHardRuns';
  const sessions = strength?.sessionsPerWeek ?? START_SESSIONS;
  const set = (patch: Partial<StrengthPrefs>) =>
    update({ strength: { ...strength, mode: 'checklist', ...patch } });

  return (
    <div className="setup-fields">
      <ChoiceGroup label="Strength" hideLabel>
        <ChoiceRow
          label="Off"
          detail="Running only."
          selected={strength?.mode === 'off'}
          onSelect={() => update({ strength: { mode: 'off' } })}
        />
        <ChoiceRow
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
                focus: START_FOCUS,
                minutes: START_MINUTES,
              },
            })
          }
        />
        <ChoiceRow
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
          <ChoiceGroup label="Focus">
            <ChoiceRow
              label="Strength for running"
              detail="Legs, core, hips and feet. No upper body."
              tag="Recommended"
              selected={strength?.focus === 'running'}
              onSelect={() => set({ focus: 'running' })}
            />
            <ChoiceRow
              label="Overall strength"
              detail="Legs, upper body and core."
              selected={strength?.focus === 'overall'}
              onSelect={() => set({ focus: 'overall' })}
            />
          </ChoiceGroup>
          <ChoiceGroup label="Equipment">
            <ChoiceRow
              label="Gym"
              detail="Barbells, machines and cables."
              selected={strength?.equipment === 'gym'}
              onSelect={() => set({ equipment: 'gym' })}
            />
            <ChoiceRow
              label="Dumbbells at home"
              detail="Dumbbells or kettlebells and a bench or chair."
              selected={strength?.equipment === 'dumbbells'}
              onSelect={() => set({ equipment: 'dumbbells' })}
            />
            <ChoiceRow
              label="No equipment"
              detail="Bodyweight, a wall and a step."
              selected={strength?.equipment === 'none'}
              onSelect={() => set({ equipment: 'none' })}
            />
          </ChoiceGroup>
          <ChoiceGroup label="Session length" columns={STRENGTH_MINUTES.length}>
            {STRENGTH_MINUTES.map((m) => (
              <ChoiceRow
                key={m}
                variant="chip"
                label={format.minutes(m)}
                selected={strength?.minutes === m}
                onSelect={() => set({ minutes: m })}
              />
            ))}
          </ChoiceGroup>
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
          <Hint>
            {days.length > 0 && sessions > days.length && (
              <>
                {sessions} sessions need {sessions} days, and you picked {days.length}. Add a day or
                lift less often.
              </>
            )}
          </Hint>
          <ChoiceGroup label="Leg day goes">
            <ChoiceRow
              label="With my hard runs"
              detail="Hard days hard, easy days easy. The next rest day covers both."
              tag="Recommended"
              selected={legDay === 'withHardRuns'}
              onSelect={() => set({ legDay: 'withHardRuns' })}
            />
            <ChoiceRow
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
