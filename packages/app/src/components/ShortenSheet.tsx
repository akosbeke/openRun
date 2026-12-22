import { useId, useState } from 'react';
import type { FC } from 'react';
import { InvalidRequestError, metresPer, shortenLimits } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, RunSession, ShortenTarget } from '@openrun/engine';
import { distanceNumber, formatDistance, formatDuration } from '../lib/format';
import type { Propose } from '../lib/planStore';
import { engineErrorMessage } from '../lib/setup/errors';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// Rounded up, so the least length shown is one the engine takes
const leastDistance = (metres: number, unit: DistanceUnit): string =>
  `${Math.ceil((metres / metresPer(unit)) * 10) / 10} ${unit}`;

// A comma too, as many keyboards give only that for decimals
const parseLength = (text: string): number => {
  const trimmed = text.trim();
  return /^\d+([.,]\d+)?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : NaN;
};

export const ShortenSheet: FC<{
  plan: Plan;
  session: RunSession;
  today: IsoDate;
  propose: Propose;
  onClose: () => void;
}> = ({ plan, session, today, propose, onClose }) => {
  const unit = useUnit();
  const { runName } = useText();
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

  const range = metres
    ? `${leastDistance(metres.min, unit)} and ${formatDistance(metres.current, unit)}`
    : `${Math.ceil(minS / 60)} and ${Math.round(currentS / 60)} min`;

  const value = parseLength(text);
  const valid = value > 0;

  const submit = () => {
    const [target, length]: [ShortenTarget, string] = metres
      ? [{ metres: value * metresPer(unit) }, formatDistance(value * metresPer(unit), unit)]
      : [{ seconds: Math.round(value * 60) }, formatDuration(value * 60)];
    try {
      propose(
        { op: 'shortenSession', args: { sessionId: session.id, target } },
        `Shorten ${runName(session.nameId)} to ${length}`,
      );
      onClose();
    } catch (e) {
      // The engine gives the least length in metres; a runner typing a distance needs it in the unit
      if (metres && e instanceof InvalidRequestError && e.field === 'target') {
        setError(`Enter between ${range}.`);
      } else setError(engineErrorMessage(e));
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
            Between {range}
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
