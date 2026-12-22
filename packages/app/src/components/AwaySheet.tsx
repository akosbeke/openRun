import { useState } from 'react';
import type { FC } from 'react';
import { TRIP_MAX_DAYS } from '@openrun/engine';
import type { IsoDate, Plan, Trip } from '@openrun/engine';
import type { Propose } from '../lib/planStore';
import { startMessage, useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const RUNNING: readonly Trip['running'][] = ['none', 'easy'];

export const AwaySheet: FC<{
  plan: Plan;
  today: IsoDate;
  initial?: Trip;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, initial, propose, onClose }) => {
  const unit = useUnit();
  const text = useText();
  const { adjust, shared } = text;
  const [start, setStart] = useState<string>(initial?.start ?? '');
  const [end, setEnd] = useState<string>(initial?.end ?? '');
  const [running, setRunning] = useState<Trip['running']>(initial?.running ?? 'none');
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  const valid = start !== '' && end !== '' && start <= end;

  const submit = () => {
    const trip: Trip = { start, end, running };
    try {
      propose({ op: 'goAway', args: { trip } });
      onClose();
    } catch (e) {
      const atStart = startMessage(plan, start, today, text);
      const tooLong = text.problem(
        { code: 'trip-too-long', params: { days: TRIP_MAX_DAYS } },
        unit,
      );
      setError(
        problemMessage(e, {
          'date-past': atStart,
          'date-outside-plan': atStart,
          'bad-date': ({ params }) => (params.date === 'start' ? atStart : tooLong),
          'date-year': ({ params }) => (params.date === 'start' ? atStart : tooLong),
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
      title={adjust.option.away.title}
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
        {dateField(adjust.from, start, today, setStart)}
        {dateField(adjust.to, end, start || today, setEnd)}
        <fieldset className="setup-field">
          <legend className="setup-label">{adjust.away.runningQuestion}</legend>
          <div className="choice-list">
            {RUNNING.map((value) => (
              <label key={value} className="choice-line">
                <input
                  type="radio"
                  name="running"
                  checked={running === value}
                  onChange={() => {
                    setRunning(value);
                    setError(undefined);
                  }}
                />
                {adjust.away.running[value]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </SheetForm>
  );
};
