import { useId, useState } from 'react';
import type { FC } from 'react';
import { ALTITUDE_PACE_CUTOFF_M, FEET_PER_METRE, ceilingFt, daysBetween } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import type { Format } from '@openrun/text';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const toM = (ft: number) => Math.round(ft / FEET_PER_METRE);

// Why the engine turned the start date down: before today, or outside the plan
function startMessage(plan: Plan, start: IsoDate, today: IsoDate, format: Format): string {
  const first = plan.weeks[0]?.startDate;
  if (start < today) return 'Pick a start date from today on.';
  if (first !== undefined && start < first)
    return `Your plan starts on ${format.date(first, 'short')}.`;
  return 'Your plan ends before that date.';
}

export const AltitudeSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const { format, shared } = useText();
  const feet = useUnit() === 'mi';
  const symbol = feet ? 'ft' : 'm';
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [text, setText] = useState('');
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  const hintId = useId();

  const elevation = /^\d+$/.test(text.trim()) ? Number(text) : NaN;
  const valid = start !== '' && end !== '' && start <= end && !Number.isNaN(elevation);
  const noPaces = feet ? ceilingFt(ALTITUDE_PACE_CUTOFF_M) : ALTITUDE_PACE_CUTOFF_M;

  const submit = () => {
    try {
      const stay = {
        window: { start, days: daysBetween(start, end) + 1 },
        metres: feet ? toM(elevation) : elevation,
      };
      propose({ op: 'atAltitude', args: { stay } }, { value: elevation });
      onClose();
    } catch (e) {
      const atStart = startMessage(plan, start, today, format);
      setError(
        problemMessage(e, {
          'bad-date': atStart,
          'date-year': atStart,
          'date-past': atStart,
          'date-outside-plan': atStart,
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
            {shared.cancel}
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
            Above {format.elevation(noPaces, symbol)} the run goes by effort and heart rate.
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
