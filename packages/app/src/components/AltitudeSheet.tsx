import { useId, useState } from 'react';
import type { FC } from 'react';
import { ALTITUDE_PACE_CUTOFF_M, FEET_PER_METRE, ceilingFt, daysBetween } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { parseWhole } from '../lib/decimalInput';
import type { Propose } from '../lib/planStore';
import { startMessage, useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const toM = (ft: number) => Math.round(ft / FEET_PER_METRE);

export const AltitudeSheet: FC<{
  plan: Plan;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, propose, onClose }) => {
  const words = useText();
  const { adjust, shared } = words;
  const feet = useUnit() === 'mi';
  const symbol = feet ? 'ft' : 'm';
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useProblem();
  const hintId = useId();

  const elevation = parseWhole(text) ?? NaN;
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
      setError(e, (text) => {
        const atStart = startMessage(plan, start, today, text);
        return {
          'bad-date': atStart,
          'date-year': atStart,
          'date-past': atStart,
          'date-outside-plan': atStart,
        };
      });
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
      title={adjust.option.altitude.title}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={!valid} onClick={submit}>
            {adjust.preview}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        {dateField(adjust.from, start, today, setStart)}
        {dateField(adjust.to, end, start || today, setEnd)}
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">{adjust.altitude.elevation[symbol]}</span>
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
            {unbroken(adjust.altitude.hint(noPaces, symbol))}
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
