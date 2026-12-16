import { useId, useState } from 'react';
import type { FC } from 'react';
import { InvalidRequestError, addTuneUp } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, TuneUp } from '@openrun/engine';
import { raceSession } from '../lib/dates';
import { formatDate, formatRaceDistance } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage, goalPaceMessage } from '../lib/setup/errors';
import { parseTime } from '../lib/setup/time';
import { toKm, useUnit } from '../lib/unit';
import { Sheet } from './Sheet';

const PRESETS = [
  { label: '1 mile', distanceM: 1609.344 },
  { label: '5K', distanceM: 5000 },
  { label: '10K', distanceM: 10_000 },
  { label: 'Half', distanceM: 21_097.5 },
];
const OTHER = 'Other';

// The engine's least distance is 1 km; 0.6 mi would fall under it
const LEAST_DISTANCE: Record<DistanceUnit, string> = { km: '1 km', mi: '0.7 mi' };

const fieldMessages = (unit: DistanceUnit) => ({
  'race.distanceM': `Pick a distance of at least ${LEAST_DISTANCE[unit]}, shorter than your race.`,
  'race.name': 'Give the race a name of 1 to 60 characters.',
  'race.goalTimeS': goalPaceMessage(unit),
});

// One engine message per way a date can be refused
const DATE_MESSAGES: [string, string][] = [
  ['today or later', 'Pick a date from today on.'],
  ['within the plan', 'Pick a date inside your plan.'],
  ['days before the race', 'Pick a date at least two weeks before your race.'],
  ['the taper', 'Pick a date before your taper starts.'],
  ['the day of a logged run', 'You already ran that day. Pick another date.'],
  ['a logged hard day', 'Your log has a hard day right before it. Pick another date.'],
  ['another tune-up', 'Pick a date at least a week from your other tune-up.'],
];

const toMetres = (text: string, unit: DistanceUnit): number | undefined => {
  const trimmed = text.trim();
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return undefined;
  const value = Number(trimmed.replace(',', '.'));
  return value > 0 ? Math.round(toKm(value, unit) * 1000) : undefined;
};

export const TuneUpSheet: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, pendingIds, propose, onClose }) => {
  const unit = useUnit();
  const [date, setDate] = useState('');
  const [choice, setChoice] = useState<string>();
  const [other, setOther] = useState('');
  const [typedName, setTypedName] = useState<string>();
  const [goalTime, setGoalTime] = useState('');
  const [error, setError] = useState<string>();
  const hintId = useId();

  const main = raceSession(plan);
  if (!main) throw new Error('A tune-up needs a plan with a race');
  const presets = PRESETS.filter((p) => p.distanceM < main.distanceM);

  const distanceM =
    choice === OTHER ? toMetres(other, unit) : presets.find((p) => p.label === choice)?.distanceM;
  const name =
    typedName ??
    (distanceM === undefined
      ? ''
      : `Tune-up ${choice === OTHER ? formatRaceDistance(distanceM, unit) : choice}`);
  const goalTimeS = goalTime.trim() === '' ? undefined : parseTime(goalTime);
  const valid = date !== '' && distanceM !== undefined && name.trim() !== '' && goalTimeS !== null;

  const changed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setError(undefined);
    };

  const submit = () => {
    if (distanceM === undefined || goalTimeS === null) {
      throw new Error('Preview change needs a valid distance and goal time');
    }
    const race: TuneUp = {
      date,
      distanceM,
      name: name.trim(),
      ...(goalTimeS !== undefined && { goalTimeS }),
    };
    try {
      propose(
        addTuneUp(plan, race, today, pendingIds),
        `Tune-up race: ${race.name}, ${formatDate(date, 'short')}`,
      );
      onClose();
    } catch (e) {
      const dateMessage =
        e instanceof InvalidRequestError && e.field === 'race.date'
          ? DATE_MESSAGES.find(([part]) => e.message.includes(part))?.[1]
          : undefined;
      setError(dateMessage ?? engineErrorMessage(e, fieldMessages(unit)));
    }
  };

  return (
    <Sheet title="Add a tune-up race" onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">Add a tune-up race</h2>
        <div className="setup-fields">
          <label className="setup-field">
            <span className="setup-label">Name</span>
            <input
              className="setup-input"
              type="text"
              maxLength={60}
              value={name}
              onChange={(e) => changed(setTypedName)(e.target.value)}
            />
          </label>
          <label className="setup-field">
            <span className="setup-label">Date</span>
            <input
              className="setup-input setup-input-num"
              type="date"
              min={today}
              value={date}
              onChange={(e) => changed(setDate)(e.target.value)}
            />
          </label>
          <fieldset className="setup-field">
            <legend className="setup-label">Distance</legend>
            <div className="choice-list">
              {[...presets.map((p) => p.label), OTHER].map((label) => (
                <label key={label} className="choice-line">
                  <input
                    type="radio"
                    name="distance"
                    checked={choice === label}
                    onChange={() => changed(setChoice)(label)}
                  />
                  {label}
                </label>
              ))}
            </div>
            {choice === OTHER && (
              <label className="setup-field">
                <span className="setup-label">
                  {unit === 'mi' ? 'Other distance in miles' : 'Other distance in km'}
                </span>
                <input
                  className="setup-input setup-input-num"
                  type="text"
                  inputMode="decimal"
                  placeholder="7.5"
                  value={other}
                  onChange={(e) => changed(setOther)(e.target.value)}
                />
              </label>
            )}
          </fieldset>
          <div className="setup-field">
            <label className="setup-field">
              <span className="setup-label">Goal time</span>
              <input
                className="setup-input setup-input-num"
                type="text"
                placeholder="22:30"
                aria-describedby={hintId}
                value={goalTime}
                onChange={(e) => changed(setGoalTime)(e.target.value)}
              />
            </label>
            <span id={hintId} className="setup-hint">
              Leave empty to use your predicted time.
            </span>
            {goalTimeS === null && (
              <span className="setup-hint">Write the time as 22:30 or 1:05:00.</span>
            )}
          </div>
        </div>
        {error !== undefined && (
          <p role="alert" className="setup-hint">
            {error}
          </p>
        )}
        <div className="preview-actions">
          <button type="button" className="preview-apply" disabled={!valid} onClick={submit}>
            Preview change
          </button>
          <button type="button" className="preview-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
};
