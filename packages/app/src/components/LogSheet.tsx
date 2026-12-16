import { useState } from 'react';
import type { FC } from 'react';
import {
  InvalidRequestError,
  countsForPaceCheck,
  logFor,
  logSession,
  pacedReps,
} from '@openrun/engine';
import type { IsoDate, Plan, RunSession, SessionLog, SkipReason } from '@openrun/engine';
import { formatDate, formatStepGoal } from '../lib/format';
import { invalidMessage } from '../lib/setup/errors';
import { useUnit } from '../lib/unit';
import { Sheet } from './Sheet';

type Where = NonNullable<SessionLog['where']>;

const STATUSES: { status: SessionLog['status']; label: string }[] = [
  { status: 'done', label: 'Done' },
  { status: 'skipped', label: 'Skipped' },
];

const PLACES: { where: Where; label: string }[] = [
  { where: 'treadmill', label: 'Treadmill' },
  { where: 'outdoors', label: 'Outdoors' },
];

const REASONS: { reason: SkipReason; label: string }[] = [
  { reason: 'noTime', label: 'No time' },
  { reason: 'ill', label: 'Ill' },
  { reason: 'injured', label: 'Injured' },
  { reason: 'tiredOrSore', label: 'Tired or sore' },
  { reason: 'other', label: 'Other' },
];

const EFFORTS = Array.from({ length: 10 }, (_, i) => i + 1);

const MIN_KPH = 3;
const MAX_KPH = 25;

// Steps in tenths so repeated presses never drift off the 0.1 grid
const step = (kph: number, tenths: number) =>
  Math.min(MAX_KPH * 10, Math.max(MIN_KPH * 10, Math.round(kph * 10) + tenths)) / 10;

function delta(kph: number, planned: number): string | undefined {
  const tenths = Math.round(kph * 10) - Math.round(planned * 10);
  if (tenths === 0) return undefined;
  return `${tenths > 0 ? '+' : '−'}${(Math.abs(tenths) / 10).toFixed(1)}`;
}

const FIELD_MESSAGES: Record<string, string> = {
  'entry.skipReason': 'Pick a reason for skipping.',
};

export const LogSheet: FC<{
  plan: Plan;
  run: RunSession;
  today: IsoDate;
  initialWhere: Where;
  // The Watch rating of a treadmill run waiting for its speeds
  initialEffort?: number;
  // The Watch run this log was recorded from.
  runId?: string;
  onSave: (plan: Plan) => void;
  onClose: () => void;
}> = ({ plan, run, today, initialWhere, initialEffort, runId, onSave, onClose }) => {
  const unit = useUnit();
  const saved = logFor(plan, run.id);
  const linkedRunId = saved?.runId ?? runId;
  const reps = pacedReps(run, 'km');
  const [status, setStatus] = useState(saved?.status ?? 'done');
  const [where, setWhere] = useState<Where>(saved?.where ?? initialWhere);
  const [effort, setEffort] = useState(saved?.effort ?? initialEffort);
  const [skipReason, setSkipReason] = useState(saved?.skipReason);
  const [repKph, setRepKph] = useState<number[]>(
    saved?.repKph ? [...saved.repKph] : reps.map((r) => r.plannedKph),
  );
  const [error, setError] = useState<string>();
  const showReps = status === 'done' && where === 'treadmill' && countsForPaceCheck(run);

  // Stepper speeds only count on the treadmill; speeds recorded outdoors stay if the saved log was outdoors too
  const keptRepKph = showReps
    ? repKph
    : where === 'outdoors' && saved?.where === 'outdoors'
      ? saved.repKph
      : undefined;

  const edit = (apply: () => void) => {
    apply();
    setError(undefined);
  };

  const save = () => {
    const base = { sessionId: run.id, date: run.date };
    const entry: SessionLog =
      status === 'skipped'
        ? { ...base, status, ...(skipReason !== undefined && { skipReason }) }
        : {
            ...base,
            status,
            where,
            ...(effort !== undefined && { effort }),
            ...(keptRepKph && { repKph: keptRepKph }),
            ...(linkedRunId !== undefined && { runId: linkedRunId }),
          };
    try {
      onSave(logSession(plan, entry, today));
      onClose();
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      setError(FIELD_MESSAGES[e.field] ?? invalidMessage(e));
    }
  };

  return (
    <Sheet title="Log run" onClose={onClose}>
      <div className="log">
        <h2 className="adjust-title">
          Log run · {formatDate(run.date, 'weekday')} {formatDate(run.date, 'short')}
        </h2>
        <div className="segmented" role="group" aria-label="Outcome">
          {STATUSES.map((s) => (
            <button
              key={s.status}
              type="button"
              aria-pressed={status === s.status}
              onClick={() => edit(() => setStatus(s.status))}
            >
              {s.label}
            </button>
          ))}
        </div>
        {status === 'done' && (
          <div className="segmented" role="group" aria-label="Where you ran">
            {PLACES.map((p) => (
              <button
                key={p.where}
                type="button"
                aria-pressed={where === p.where}
                onClick={() => edit(() => setWhere(p.where))}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        {showReps && (
          <ul className="log-reps">
            {reps.map((rep, i) => {
              const kph = repKph[i];
              if (kph === undefined) throw new Error(`No speed for rep ${i + 1}`);
              const change = delta(kph, rep.plannedKph);
              const set = (tenths: number) =>
                edit(() => setRepKph(repKph.map((v, j) => (j === i ? step(v, tenths) : v))));
              return (
                <li key={i} className="log-rep" role="group" aria-label={`Rep ${i + 1}`}>
                  <span className="log-rep-goal">{formatStepGoal(rep.goal, unit)}</span>
                  <button
                    type="button"
                    className="log-step"
                    aria-label="Slower"
                    onClick={() => set(-1)}
                  >
                    –
                  </button>
                  <span className="log-rep-speed">{kph.toFixed(1)} km/h</span>
                  <button
                    type="button"
                    className="log-step"
                    aria-label="Faster"
                    onClick={() => set(1)}
                  >
                    +
                  </button>
                  <span className="log-rep-delta">{change}</span>
                </li>
              );
            })}
          </ul>
        )}
        {status === 'done' ? (
          <div className="log-field">
            <p className="label">Effort</p>
            <div className="log-choices log-effort" role="group" aria-label="Effort">
              {EFFORTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={effort === n}
                  onClick={() => edit(() => setEffort(n))}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="log-field">
            <p className="label">Reason</p>
            <div className="log-choices" role="group" aria-label="Reason">
              {REASONS.map((r) => (
                <button
                  key={r.reason}
                  type="button"
                  aria-pressed={skipReason === r.reason}
                  onClick={() => edit(() => setSkipReason(r.reason))}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {error !== undefined && (
          <p role="alert" className="setup-hint">
            {error}
          </p>
        )}
        <div className="preview-actions">
          <button type="button" className="preview-apply" onClick={save}>
            Save
          </button>
          <button type="button" className="preview-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
};
