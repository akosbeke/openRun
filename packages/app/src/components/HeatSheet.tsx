import { useId, useState } from 'react';
import type { FC } from 'react';
import { clearHotDay, conditionsOn, hotDay } from '@openrun/engine';
import type { IsoDate, Plan, RunSession } from '@openrun/engine';
import { formatDate } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// The engine's range and cut-off, in whole °C
const MIN_C = 16;
const MAX_C = 50;
const NO_PACES_C = 32;

const toF = (c: number) => Math.round((c * 9) / 5 + 32);
const toC = (f: number) => Math.round(((f - 32) * 5) / 9);

export const HeatSheet: FC<{
  plan: Plan;
  session: RunSession;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, session, today, propose, onClose }) => {
  const fahrenheit = useUnit() === 'mi';
  const symbol = fahrenheit ? '°F' : '°C';
  const shown = (c: number) => (fahrenheit ? toF(c) : c);
  const recorded = conditionsOn(plan, session.date).heat;
  const [text, setText] = useState(recorded ? String(shown(recorded.celsius)) : '');
  const [error, setError] = useState<string>();
  const hintId = useId();

  const day = session.date === today ? 'today' : `on ${formatDate(session.date, 'short')}`;
  const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN;

  const run = (make: () => ReturnType<typeof hotDay>, label: string) => {
    try {
      propose(make(), label);
      onClose();
    } catch (e) {
      setError(
        // The engine's message names "Celsius"; the runner typed their own unit
        engineErrorMessage(e, {
          'day.celsius': `Enter from ${shown(MIN_C)} ${symbol} to ${shown(MAX_C)} ${symbol}.`,
        }),
      );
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
                () =>
                  hotDay(
                    plan,
                    { date: session.date, celsius: fahrenheit ? toC(value) : value },
                    today,
                  ),
                `Hot ${day}: ${value} ${symbol}`,
              )
            }
          >
            Preview
          </Button>
          {recorded && (
            <Button
              kind="quiet"
              onClick={() => run(() => clearHotDay(plan, session.date, today), `Not hot ${day}`)}
            >
              Not hot after all
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">Temperature in {symbol}</span>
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
            From {shown(MIN_C)} {symbol}. From {shown(NO_PACES_C)} {symbol} the run goes by effort
            and heart rate.
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
