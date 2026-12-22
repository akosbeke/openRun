import { useState } from 'react';
import type { FC } from 'react';
import { ACTIVITY_TYPES } from '@openrun/engine';
import type { ActivityType, Effort, IsoDate } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Segmented } from './ui/Segmented';

type Choice = 'easy' | 'moderate' | 'hard';

const EFFORTS: { value: Choice; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'hard', label: 'Hard' },
];

const EFFORT_OF: Record<Choice, Effort> = { easy: 2, moderate: 3, hard: 5 };

const OWN: OwnMessages = {
  'date-past': 'Pick a date from today on.',
  'date-outside-plan': 'Pick a date inside your plan.',
};

// date: the day it opens on, else none is picked; until: the plan's last day before its follower
// takes over
export const ActivitySheet: FC<{
  today: IsoDate;
  date?: IsoDate;
  until: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ today, date: initial = '', until, propose, onClose }) => {
  const { activityName, shared } = useText();
  const types = [...ACTIVITY_TYPES].sort((a, b) => activityName(a).localeCompare(activityName(b)));
  const [type, setType] = useState<ActivityType>('hike');
  const [date, setDate] = useState(initial);
  const [minutes, setMinutes] = useState('');
  const [effort, setEffort] = useState<Choice>();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  const whole = /^\d+$/.test(minutes.trim()) ? Number(minutes.trim()) : 0;
  const valid = date !== '' && whole > 0;

  const changed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setError(undefined);
    };

  const submit = () => {
    // The plan's days after `until` are hidden behind its follower's
    if (date > until) {
      setError('Pick a date inside your plan.');
      return;
    }
    try {
      const activity = {
        date,
        type,
        minutes: whole,
        ...(effort !== undefined && { effort: EFFORT_OF[effort] }),
      };
      propose({ op: 'addActivity', args: { activity } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, OWN));
    }
  };

  return (
    <SheetForm
      title="Add an activity"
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
        <label className="setup-field">
          <span className="setup-label">Activity</span>
          <select
            className="setup-input"
            value={type}
            onChange={(e) => changed(setType)(e.target.value as ActivityType)}
          >
            {types.map((t) => (
              <option key={t} value={t}>
                {activityName(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="setup-field">
          <span className="setup-label">Date</span>
          <input
            className="setup-input setup-input-num"
            type="date"
            min={today}
            max={until}
            value={date}
            onChange={(e) => changed(setDate)(e.target.value)}
          />
        </label>
        <label className="setup-field">
          <span className="setup-label">Time in minutes</span>
          <input
            className="setup-input setup-input-num"
            type="text"
            inputMode="numeric"
            placeholder="90"
            value={minutes}
            onChange={(e) => changed(setMinutes)(e.target.value)}
          />
        </label>
        <div className="setup-field">
          <span className="setup-label" aria-hidden="true">
            Effort
          </span>
          <Segmented
            label="Effort"
            options={EFFORTS}
            value={effort}
            onChange={changed(setEffort)}
            optional
          />
          <span className="setup-hint">Optional. Hard means you’ll feel it the next day.</span>
        </div>
      </div>
      <p className="sheet-note">
        A long or hard run next to it moves to another day or gets shorter. You see the change
        first.
      </p>
    </SheetForm>
  );
};
