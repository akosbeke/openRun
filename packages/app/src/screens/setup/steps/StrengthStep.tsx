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
  const { format, setup } = useText();
  const words = setup.strength;
  const strength = draft.strength;
  const checklist = strength?.mode === 'checklist';
  const days = strength?.availableDays ?? [];
  const legDay = strength?.legDay ?? 'withHardRuns';
  const sessions = strength?.sessionsPerWeek ?? START_SESSIONS;
  const set = (patch: Partial<StrengthPrefs>) =>
    update({ strength: { ...strength, mode: 'checklist', ...patch } });

  return (
    <div className="setup-fields">
      <ChoiceGroup label={words.mode} hideLabel>
        <ChoiceRow
          {...words.modeOption.off}
          selected={strength?.mode === 'off'}
          onSelect={() => update({ strength: { mode: 'off' } })}
        />
        <ChoiceRow
          {...words.modeOption.checklist}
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
          {...words.modeOption.openGym}
          tag={words.later}
          selected={false}
          disabled
          onSelect={() => undefined}
        />
      </ChoiceGroup>
      {checklist && (
        <>
          <ChoiceGroup label={words.focus}>
            <ChoiceRow
              {...words.focusOption.running}
              tag={setup.recommended}
              selected={strength?.focus === 'running'}
              onSelect={() => set({ focus: 'running' })}
            />
            <ChoiceRow
              {...words.focusOption.overall}
              selected={strength?.focus === 'overall'}
              onSelect={() => set({ focus: 'overall' })}
            />
          </ChoiceGroup>
          <ChoiceGroup label={words.equipment}>
            <ChoiceRow
              {...words.equipmentOption.gym}
              selected={strength?.equipment === 'gym'}
              onSelect={() => set({ equipment: 'gym' })}
            />
            <ChoiceRow
              {...words.equipmentOption.dumbbells}
              selected={strength?.equipment === 'dumbbells'}
              onSelect={() => set({ equipment: 'dumbbells' })}
            />
            <ChoiceRow
              {...words.equipmentOption.none}
              selected={strength?.equipment === 'none'}
              onSelect={() => set({ equipment: 'none' })}
            />
          </ChoiceGroup>
          <ChoiceGroup label={words.sessionLength} columns={STRENGTH_MINUTES.length}>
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
            label={words.sessionsPerWeek}
            value={sessions}
            min={1}
            max={4}
            decreaseLabel={words.fewerSessions}
            increaseLabel={words.moreSessions}
            onChange={(n) => set({ sessionsPerWeek: n as StrengthPrefs['sessionsPerWeek'] })}
          />
          <DayPicker
            label={words.days}
            selected={days}
            onToggle={(day: Weekday) => set({ availableDays: toggleDay(days, day) })}
          />
          <Hint>
            {days.length > 0 && sessions > days.length && words.tooFewDays(sessions, days.length)}
          </Hint>
          <ChoiceGroup label={words.legDay}>
            <ChoiceRow
              {...words.legDayOption.withHardRuns}
              tag={setup.recommended}
              selected={legDay === 'withHardRuns'}
              onSelect={() => set({ legDay: 'withHardRuns' })}
            />
            <ChoiceRow
              {...words.legDayOption.separate}
              selected={legDay === 'separate'}
              onSelect={() => set({ legDay: 'separate' })}
            />
          </ChoiceGroup>
        </>
      )}
    </div>
  );
};
