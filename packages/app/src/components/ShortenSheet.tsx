import { useId, useState } from 'react';
import type { FC } from 'react';
import { metresPer, shortenLimits, shortenSession } from '@openrun/engine';
import type { IsoDate, Plan, RunSession, ShortenTarget } from '@openrun/engine';
import { distanceNumber, formatDistance, formatDuration } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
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
    metres ? distanceNumber(metres.current, unit) : String(Math.round(currentS / 60)),
  );
  const [error, setError] = useState<string>();
  const hintId = useId();

  const value = text.trim() === '' ? NaN : Number(text);
  const valid = Number.isFinite(value) && value > 0;

  const submit = () => {
    const [target, length]: [ShortenTarget, string] = metres
      ? [{ metres: value * metresPer(unit) }, formatDistance(value * metresPer(unit), unit)]
      : [{ seconds: Math.round(value * 60) }, formatDuration(value * 60)];
    try {
      propose(
        shortenSession(plan, session.id, target, today),
        `Shorten ${session.name} to ${length}`,
      );
      onClose();
    } catch (e) {
      setError(engineErrorMessage(e));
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
            Cancel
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
            {metres
              ? `Between ${formatDistance(metres.min, unit)} and ${formatDistance(metres.current, unit)}`
              : `Between ${formatDuration(minS)} and ${formatDuration(currentS)}`}
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
