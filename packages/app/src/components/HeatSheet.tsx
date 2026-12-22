import { useId, useState } from 'react';
import type { FC } from 'react';
import { HEAT_MIN_C, HEAT_PACE_CUTOFF_C, conditionsOn, floorF } from '@openrun/engine';
import type { IsoDate, Plan, RunSession } from '@openrun/engine';
import type { PlanChangeBody } from '@openrun/training';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const toF = (c: number) => Math.round((c * 9) / 5 + 32);
const toC = (f: number) => Math.round(((f - 32) * 5) / 9);

export const HeatSheet: FC<{
  plan: Plan;
  session: RunSession;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, session, today, propose, onClose }) => {
  const { format, shared } = useText();
  const fahrenheit = useUnit() === 'mi';
  const symbol = fahrenheit ? 'F' : 'C';
  const low = fahrenheit ? floorF(HEAT_MIN_C) : HEAT_MIN_C;
  const noPaces = fahrenheit ? floorF(HEAT_PACE_CUTOFF_C) : HEAT_PACE_CUTOFF_C;
  const shown = (c: number) => (fahrenheit ? toF(c) : c);
  const recorded = conditionsOn(plan, session.date).heat;
  const [text, setText] = useState(recorded ? String(shown(recorded.celsius)) : '');
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  const hintId = useId();

  const day = session.date === today ? 'today' : `on ${format.date(session.date, 'short')}`;
  const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN;

  const run = (body: PlanChangeBody, typed?: number) => {
    try {
      propose(body, typed === undefined ? {} : { value: typed });
      onClose();
    } catch (e) {
      setError(problemMessage(e));
    }
  };

  return (
    <SheetForm
      title={`Hot ${day}`}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button
            disabled={Number.isNaN(value)}
            onClick={() =>
              run(
                {
                  op: 'hotDay',
                  args: {
                    day: { date: session.date, celsius: fahrenheit ? toC(value) : value },
                  },
                },
                value,
              )
            }
          >
            Preview
          </Button>
          {recorded && (
            <Button
              kind="quiet"
              onClick={() => run({ op: 'clearHotDay', args: { date: session.date } })}
            >
              Not hot after all
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">Temperature in °{symbol}</span>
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
            From {format.temperature(low, symbol)}. From {format.temperature(noPaces, symbol)} the
            run goes by effort and heart rate.
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
