import { useId, useState } from 'react';
import type { FC } from 'react';
import {
  ALTITUDE_MAX_DAYS,
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  ALTITUDE_PACE_CUTOFF_M,
  FEET_PER_METRE,
  atAltitude,
  daysBetween,
} from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { formatDate, formatDateRange } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const toM = (ft: number) => Math.round(ft / FEET_PER_METRE);
const grouped = (n: number) => n.toLocaleString('en-US');

// The whole ft that round to the engine's metres: the least for a floor, the most for a ceiling
const floorFt = (m: number) => Math.ceil((m - 0.5) * FEET_PER_METRE);
const ceilingFt = (m: number) => Math.ceil((m + 0.5) * FEET_PER_METRE) - 1;

// Why the engine turned the start date down: before today, or outside the plan
function startMessage(plan: Plan, start: IsoDate, today: IsoDate): string {
  const first = plan.weeks[0]?.startDate;
  if (start < today) return 'Pick a start date from today on.';
  if (first !== undefined && start < first)
    return `Your plan starts on ${formatDate(first, 'short')}.`;
  return 'Your plan ends before that date.';
}

export const AltitudeSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const feet = useUnit() === 'mi';
  const symbol = feet ? 'ft' : 'm';
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const hintId = useId();

  const elevation = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  const valid = start !== '' && end !== '' && start <= end && !Number.isNaN(elevation);
  const range = feet
    ? `From ${grouped(floorFt(ALTITUDE_MIN_M))} to ${grouped(ceilingFt(ALTITUDE_MAX_M))} ft.`
    : `From ${grouped(ALTITUDE_MIN_M)} to ${grouped(ALTITUDE_MAX_M)} m.`;
  const noPaces = feet ? ceilingFt(ALTITUDE_PACE_CUTOFF_M) : ALTITUDE_PACE_CUTOFF_M;

  const submit = () => {
    try {
      const proposal = atAltitude(
        plan,
        {
          window: { start, days: daysBetween(start, end) + 1 },
          metres: feet ? toM(elevation) : elevation,
        },
        today,
      );
      propose(proposal, `At ${grouped(elevation)} ${symbol} ${formatDateRange(start, end)}`);
      onClose();
    } catch (e) {
      setError(
        // The engine's message names metres; the runner typed their own unit
        engineErrorMessage(e, {
          'stay.window.days': `A stay can be up to ${ALTITUDE_MAX_DAYS} days.`,
          'stay.metres': range,
          'stay.window.start': startMessage(plan, start, today),
        }),
      );
    }
  };

  const dateField = (label: string, value: string, min: string, set: (date: string) => void) => (
    <label className="setup-field">
      <span className="setup-label">{label}</span>
      <input
        className="setup-input setup-input-num"
        type="date"
        min={min}
        value={value}
        onChange={(e) => {
          set(e.target.value);
          setError(undefined);
        }}
      />
    </label>
  );

  return (
    <SheetForm
      title="At altitude"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={!valid} onClick={submit}>
            Preview
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        {dateField('From', start, today, setStart)}
        {dateField('To', end, start || today, setEnd)}
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">Elevation in {symbol}</span>
            <input
              className="setup-input setup-input-num"
              type="text"
              inputMode="numeric"
              aria-describedby={hintId}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          </label>
          <span id={hintId} className="setup-hint">
            Above {grouped(noPaces)} {symbol} the run goes by effort and heart rate.
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
