import { useState } from 'react';
import type { FC } from 'react';
import type { PlanRequest } from '@openrun/engine';
import { FIXTURES, generateFromJson } from '../lib/planSource';
import type { FixtureId, Loaded } from '../lib/planSource';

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

export const Picker: FC<{
  current: PlanRequest;
  fellBack: boolean;
  onSelect: (loaded: Loaded) => void;
}> = ({ current, fellBack, onSelect }) => {
  const [text, setText] = useState(() => JSON.stringify(current, null, 2));
  const [error, setError] = useState<string | null>(null);

  const submit = (json: string) => {
    const g = generateFromJson(json);
    if (g.ok) {
      setError(null);
      onSelect({ request: g.request, plan: g.plan });
    } else {
      setError(g.message);
    }
  };

  const currentJson = JSON.stringify(current);

  return (
    <div className="picker">
      <p className="label">Developer view</p>
      <h1 className="title">Choose a plan</h1>
      {fellBack && (
        <p className="body picker-notice">
          The saved request no longer works; showing the benchmark.
        </p>
      )}
      <ul className="picker-list">
        {FIXTURES.map((f) => {
          const isCurrent = JSON.stringify(f.request) === currentJson;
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
                <span className="picker-summary">{f.summary}</span>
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
