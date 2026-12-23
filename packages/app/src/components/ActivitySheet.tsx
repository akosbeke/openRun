import { useState } from 'react';
import type { FC } from 'react';
import { ACTIVITY_TYPES, InvalidRequestError } from '@plansays/engine';
import type { ActivityType, Effort, IsoDate } from '@plansays/engine';
import type { Propose } from '../lib/planStore';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Segmented } from './ui/Segmented';

type Choice = 'easy' | 'moderate' | 'hard';

const CHOICES: readonly Choice[] = ['easy', 'moderate', 'hard'];

const EFFORT_OF: Record<Choice, Effort> = { easy: 2, moderate: 3, hard: 5 };

// date: the day it opens on, else none is picked; until: the plan's last day before its follower
// takes over
export const ActivitySheet: FC<{
  today: IsoDate;
  date?: IsoDate;
  until: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ today, date: initial = '', until, propose, onClose }) => {
  const { activityName, adjust, language, plan, shared } = useText();
  const words = adjust.activity;
  const { activityEffort, figure } = plan.session;
  const types = [...ACTIVITY_TYPES].sort((a, b) =>
    activityName(a).localeCompare(activityName(b), language),
  );
  const [type, setType] = useState<ActivityType>('hike');
  const [date, setDate] = useState(initial);
  const [minutes, setMinutes] = useState('');
  const [effort, setEffort] = useState<Choice>();
  const [error, setError] = useProblem();

  const whole = /^\d+$/.test(minutes.trim()) ? Number(minutes.trim()) : 0;
  const valid = date !== '' && whole > 0;

  const changed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setError(undefined);
    };

  const submit = () => {
    try {
      // The plan's days after `until` are hidden behind its follower's
      if (date > until)
        throw new InvalidRequestError('activity.date', 'must fall within the plan', {
          code: 'date-outside-plan',
          params: { date: 'date' },
        });
      const activity = {
        date,
        type,
        minutes: whole,
        ...(effort !== undefined && { effort: EFFORT_OF[effort] }),
      };
      propose({ op: 'addActivity', args: { activity } });
      onClose();
    } catch (e) {
      setError(e, (words) => words.adjust.dateProblem);
    }
  };

  return (
    <SheetForm
      title={adjust.option.activity.title}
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
          <span className="setup-label">{words.type}</span>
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
          <span className="setup-label">{adjust.date}</span>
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
          <span className="setup-label">{words.minutes}</span>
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
            {figure.effort}
          </span>
          <Segmented
            label={figure.effort}
            options={CHOICES.map((value) => ({
              value,
              label: activityEffort[EFFORT_OF[value]],
            }))}
            value={effort}
            onChange={changed(setEffort)}
            optional
          />
          <span className="setup-hint">{words.effortHint}</span>
        </div>
      </div>
      <p className="sheet-note">{words.note}</p>
    </SheetForm>
  );
};
