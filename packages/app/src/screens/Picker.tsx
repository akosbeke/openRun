import { useState } from 'react';
import type { FC } from 'react';
import { withUnit } from '@openrun/engine';
import type { DistanceUnit, PlanRequest } from '@openrun/engine';
import { FIXTURES, describeRequest, generateFromJson } from '../lib/planSource';
import type { FixtureId, Generated, Loaded } from '../lib/planSource';
import { useUnit } from '../lib/unit';

const NAMES: Record<FixtureId, string> = {
  benchmark: 'Benchmark 10K',
  runWalkFirstTimer: 'Run/walk first-timer',
  beginner5k: 'Beginner 5K',
  half205Hilly: 'Hilly half, 2:05',
  marathon315: 'Marathon, 3:15',
  firstMarathonInjury: 'First marathon after injury',
  baseOpenEnded: 'Open-ended base',
  recoveryAfterMarathon: 'Recovery after a marathon',
};

// Stored plans hold the engine's copy of the request, whose keys come in another order. The unit
// is the runner's, not the fixture's
const sortedJson = (request: PlanRequest) =>
  JSON.stringify(withUnit(request, 'km'), (_key, x: unknown) =>
    typeof x === 'object' && x !== null && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

function generate(json: string, unit: DistanceUnit): Generated {
  try {
    return generateFromJson(json, unit);
  } catch (e) {
    console.error(e);
    return { ok: false, message: `Engine error: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export const Picker: FC<{
  current?: PlanRequest | undefined;
  onSelect: (loaded: Loaded) => void;
}> = ({ current, onSelect }) => {
  const unit = useUnit();
  const [text, setText] = useState(() => JSON.stringify(current ?? {}, null, 2));
  const [error, setError] = useState<string | null>(null);

  const submit = (json: string) => {
    const g = generate(json, unit);
    if (g.ok) {
      setError(null);
      onSelect({ request: g.request, plan: g.plan });
    } else {
      setError(g.message);
    }
  };

  const currentJson = current === undefined ? undefined : sortedJson(current);

  return (
    <div className="picker">
      <p className="label">Developer view</p>
      <h1 className="title">Choose a plan</h1>
      <ul className="picker-list">
        {FIXTURES.map((f) => {
          const isCurrent = sortedJson(f.request) === currentJson;
          return (
            <li key={f.id}>
              <button
                type="button"
                className="picker-row"
                aria-current={isCurrent ? 'true' : undefined}
                onClick={() => submit(JSON.stringify(f.request))}
              >
                <span className="body picker-name">
                  {NAMES[f.id]}
                  {isCurrent && <span className="label"> Current</span>}
                </span>
                <span className="picker-summary">{describeRequest(f.request, unit)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <label className="label" htmlFor="custom-request">
        Custom request
      </label>
      <textarea
        id="custom-request"
        className="picker-json"
        rows={12}
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" className="picker-generate" onClick={() => submit(text)}>
        Generate
      </button>
      {error !== null && (
        <p className="body picker-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
