import type { FC } from 'react';
import type { StrengthMinutes, StrengthPrefs, Weekday } from '@openrun/engine';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { DayPicker, toggleDay } from '../DayPicker';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

const START_SESSIONS = 2;
const START_FOCUS = 'running';
const START_MINUTES = 30;
const LENGTHS: readonly StrengthMinutes[] = [20, 30, 45, 60, 75];

export const StrengthStep: FC<StepProps> = ({ draft, update }) => {
  const strength = draft.strength;
  const checklist = strength?.mode === 'checklist';
  const days = strength?.availableDays ?? [];
  const legDay = strength?.legDay ?? 'withHardRuns';
  const focus = strength?.focus ?? START_FOCUS;
  const minutes = strength?.minutes ?? START_MINUTES;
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
                focus: START_FOCUS,
                minutes: START_MINUTES,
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
          <ChoiceGroup label="Focus">
            <ChoiceRow
              variant="line"
              label="Strength for running"
              detail="Legs, core, hips and feet. No upper body."
              tag="Recommended"
              selected={focus === 'running'}
              onSelect={() => set({ focus: 'running' })}
            />
            <ChoiceRow
              variant="line"
              label="Overall strength"
              detail="Legs, upper body and core."
              selected={focus === 'overall'}
              onSelect={() => set({ focus: 'overall' })}
            />
          </ChoiceGroup>
          <ChoiceGroup label="Equipment">
            <ChoiceRow
              variant="line"
              label="Gym"
              detail="Barbells, machines and cables."
              selected={strength?.equipment === 'gym'}
              onSelect={() => set({ equipment: 'gym' })}
            />
            <ChoiceRow
              variant="line"
              label="Dumbbells at home"
              detail="Dumbbells or kettlebells and a bench or chair."
              selected={strength?.equipment === 'dumbbells'}
              onSelect={() => set({ equipment: 'dumbbells' })}
            />
            <ChoiceRow
              variant="line"
              label="No equipment"
              detail="Bodyweight, a wall and a step."
              selected={strength?.equipment === 'none'}
              onSelect={() => set({ equipment: 'none' })}
            />
          </ChoiceGroup>
          <ChoiceGroup label="Session length" columns={LENGTHS.length}>
            {LENGTHS.map((m) => (
              <ChoiceRow
                key={m}
                variant="chip"
                label={`${m} min`}
                selected={minutes === m}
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
