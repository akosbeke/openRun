import { useState } from 'react';
import type { FC } from 'react';
import {
  ACTIVITY_TYPES,
  InvalidRequestError,
  MAX_ACTIVITIES_PER_DAY,
  MAX_ACTIVITY_S,
  MIN_PLANNED_ACTIVITY_MIN,
  addActivity,
} from '@openrun/engine';
import type { ActivityType, Effort, IsoDate, Plan } from '@openrun/engine';
import { activityLabel, activityName } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Segmented } from './ui/Segmented';

const TYPES = [...ACTIVITY_TYPES].sort((a, b) => activityName(a).localeCompare(activityName(b)));

type Choice = 'easy' | 'moderate' | 'hard';

const EFFORTS: { value: Choice; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'hard', label: 'Hard' },
];

const EFFORT_OF: Record<Choice, Effort> = { easy: 2, moderate: 3, hard: 5 };

const FIELD_MESSAGES = {
  'activity.minutes': `Give a time of ${MIN_PLANNED_ACTIVITY_MIN} to ${MAX_ACTIVITY_S / 60} minutes.`,
};

// One engine message per way a date can be refused
const DATE_MESSAGES: [string, string][] = [
  ['today or later', 'Pick a date from today on.'],
  ['within the plan', 'Pick a date inside your plan.'],
  ['race day', 'That day is a race. Pick another date.'],
  ['at most', `That day has ${MAX_ACTIVITIES_PER_DAY} activities already. Pick another date.`],
];

// date: the day it opens on, else none is picked; until: the plan's last day before its follower
// takes over
export const ActivitySheet: FC<{
  plan: Plan;
  today: IsoDate;
  date?: IsoDate;
  until: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, date: initial = '', until, pendingIds, propose, onClose }) => {
  const [type, setType] = useState<ActivityType>('hike');
  const [date, setDate] = useState(initial);
  const [minutes, setMinutes] = useState('');
  const [effort, setEffort] = useState<Choice>();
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
      propose(
        addActivity(
          plan,
          {
            date,
            type,
            minutes: whole,
            ...(effort !== undefined && { effort: EFFORT_OF[effort] }),
          },
          today,
          pendingIds,
        ),
        activityLabel('Add', type),
      );
      onClose();
    } catch (e) {
      const dateMessage =
        e instanceof InvalidRequestError && e.field === 'activity.date'
          ? DATE_MESSAGES.find(([part]) => e.message.includes(part))?.[1]
          : undefined;
      setError(dateMessage ?? engineErrorMessage(e, FIELD_MESSAGES));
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
            Preview change
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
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
            {TYPES.map((t) => (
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
