import { useId, useState } from 'react';
import type { FC } from 'react';
import type { DistanceUnit, IsoDate, Plan, TuneUp } from '@openrun/engine';
import { raceSession } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { parseTime } from '../lib/setup/time';
import { useText } from '../lib/text';
import { toKm, useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Hint } from './ui/Hint';

const PRESETS = [
  { label: '1 mile', distanceM: 1609.344 },
  { label: '5K', distanceM: 5000 },
  { label: '10K', distanceM: 10_000 },
  { label: 'Half', distanceM: 21_097.5 },
];
const OTHER = 'Other';

// The engine's least distance is 1 km; 0.6 mi would fall under it
const OWN: OwnMessages = {
  'date-past': 'Pick a date from today on.',
  'date-outside-plan': 'Pick a date inside your plan.',
};

const toMetres = (text: string, unit: DistanceUnit): number | undefined => {
  const trimmed = text.trim();
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return undefined;
  const value = Number(trimmed.replace(',', '.'));
  return value > 0 ? Math.round(toKm(value, unit) * 1000) : undefined;
};

export const TuneUpSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const unit = useUnit();
  const text = useText();
  const [date, setDate] = useState('');
  const [choice, setChoice] = useState<string>();
  const [other, setOther] = useState('');
  const [typedName, setTypedName] = useState<string>();
  const [goalTime, setGoalTime] = useState('');
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  const hintId = useId();

  const main = raceSession(plan);
  if (!main) throw new Error('A tune-up needs a plan with a race');
  const presets = PRESETS.filter((p) => p.distanceM < main.distanceM);

  const distanceM =
    choice === OTHER ? toMetres(other, unit) : presets.find((p) => p.label === choice)?.distanceM;
  const suggested = distanceM === undefined ? '' : text.tuneUpName({ distanceM }, unit);
  const trimmed = typedName?.trim();
  // The suggestion typed back counts as untouched
  const typed = trimmed === suggested ? undefined : trimmed || undefined;
  const goalTimeS = goalTime.trim() === '' ? undefined : parseTime(goalTime);
  const valid = date !== '' && distanceM !== undefined && goalTimeS !== null;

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
      ...(typed !== undefined && { name: typed }),
      ...(goalTimeS !== undefined && { goalTimeS }),
    };
    try {
      propose({ op: 'addTuneUp', args: { race } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, OWN));
    }
  };

  return (
    <SheetForm
      title="Add a tune-up race"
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
          <span className="setup-label">Name</span>
          <input
            className="setup-input"
            type="text"
            maxLength={60}
            value={typedName ?? suggested}
            onChange={(e) => changed(setTypedName)(e.target.value)}
            onBlur={() => setTypedName(typed && typedName)}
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
          <Hint>{goalTimeS === null && 'Write the time as 22:30 or 1:05:00.'}</Hint>
        </div>
      </div>
    </SheetForm>
  );
};
