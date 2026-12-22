import { useId, useState } from 'react';
import type { FC } from 'react';
import { metresPer, shortenLimits } from '@openrun/engine';
import type { IsoDate, Plan, RunSession, ShortenTarget } from '@openrun/engine';
import { parseDecimal } from '../lib/decimalInput';
import type { Propose } from '../lib/planStore';
import { useProblemMessage } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

export const ShortenSheet: FC<{
  plan: Plan;
  session: RunSession;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, session, today, propose, onClose }) => {
  const unit = useUnit();
  const { format, shared } = useText();
  // As the sheet opened: a run logged meanwhile gets the engine's refusal on Preview
  const [{ minS, currentS, minM, currentM }] = useState(() => {
    const limits = shortenLimits(plan, session.id, today);
    if (!limits) throw new Error(`Session ${session.id} can't be shortened`);
    return limits;
  });
  // A plan by distance gives its runs in the unit, when the run has a distance
  const metres =
    plan.profile.planBy === 'distance' && minM !== undefined && currentM !== undefined
      ? { min: minM, current: currentM }
      : undefined;
  const [text, setText] = useState(
    metres ? format.distanceNumber(metres.current, unit) : String(Math.round(currentS / 60)),
  );
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  const hintId = useId();

  // Rounded up, so the least length shown is one the engine takes
  const least = (metres: number) =>
    format.measure(format.trimmed(Math.ceil((metres / metresPer(unit)) * 10) / 10, 1), unit);
  const range = metres
    ? `${least(metres.min)} and ${format.distance(metres.current, unit)}`
    : `${Math.ceil(minS / 60)} and ${format.minutes(Math.round(currentS / 60))}`;

  const value = parseDecimal(text) ?? NaN;
  const valid = value > 0;

  const submit = () => {
    const target: ShortenTarget = metres
      ? { metres: value * metresPer(unit) }
      : { seconds: Math.round(value * 60) };
    try {
      propose({ op: 'shortenSession', args: { sessionId: session.id, target } });
      onClose();
    } catch (e) {
      const enter = `Enter between ${range}.`;
      const own = {
        'shorten-not-positive': enter,
        'shorten-no-distance': enter,
        'shorten-not-shorter': enter,
        'shorten-min-distance': enter,
        'shorten-min-run-walk': enter,
      };
      setError(problemMessage(e, metres ? own : {}));
    }
  };

  return (
    <SheetForm
      title="Shorten"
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
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">
              {metres ? `Length in ${unit === 'mi' ? 'miles' : 'km'}` : 'Length in minutes'}
            </span>
            <input
              className="setup-input setup-input-num"
              type="text"
              inputMode="decimal"
              aria-describedby={hintId}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          </label>
          <span id={hintId} className="setup-hint">
            Between {range}
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
