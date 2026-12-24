import { useId, useState } from 'react';
import type { FC } from 'react';
import { metresPer, shortenLimits } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, ShortenTarget } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { parseDecimal } from '../lib/decimalInput';
import type { Propose } from '../lib/planStore';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// The longest length to name: a step (a tenth or a minute) under the length as the app shows it, as the
// run must get shorter
const under = (current: number, step: number, least: number): number =>
  Math.max(least, (Math.round(current / step) - 1) * step);

export const ShortenSheet: FC<{
  plan: Plan;
  session: RunSession;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, session, today, propose, onClose }) => {
  const unit = useUnit();
  const { adjust, format, shared } = useText();
  const words = adjust.shorten;
  // As the sheet opened: a run logged meanwhile gets the engine's refusal on Preview
  const [{ minS, currentS, minM, currentM }] = useState(() => {
    const limits = shortenLimits(plan, session.id, today);
    if (!limits) throw new Error(`Session ${session.id} can't be shortened`);
    return limits;
  });
  // A plan by distance gives its runs in the unit, when the run has a distance
  const metres =
    plan.profile.planBy === 'distance' && minM !== undefined && currentM !== undefined
      ? { currentM, leastM: minM, mostM: under(currentM, metresPer(unit) / 10, minM) }
      : undefined;
  const [text, setText] = useState(
    metres ? format.distanceNumber(metres.currentM, unit) : String(Math.round(currentS / 60)),
  );
  const [error, setError] = useProblem();
  const hintId = useId();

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
      setError(e, ({ adjust }) => {
        if (metres === undefined) return {};
        const enter = adjust.shorten.enterBetween(metres, unit);
        return {
          'shorten-not-positive': enter,
          'shorten-no-distance': enter,
          'shorten-not-shorter': enter,
          'shorten-min-distance': enter,
          'shorten-min-run-walk': enter,
        };
      });
    }
  };

  return (
    <SheetForm
      title={adjust.sessionOption.shorten.title}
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
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">{metres ? words.length[unit] : words.minutes}</span>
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
            {unbroken(
              words.between(metres ?? { leastS: minS, mostS: under(currentS, 60, minS) }, unit),
            )}
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
