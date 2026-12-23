import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { withUnit } from '@plansays/engine';
import type { DistanceUnit, PlanRequest } from '@plansays/engine';
import { Button } from '../components/ui/Button';
import { Notice } from '../components/ui/Notice';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { FIXTURES, describeRequest, generateFromJson } from '../lib/planSource';
import type { FixtureId, Generated, Loaded } from '../lib/planSource';
import { useText } from '../lib/text';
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

// back: the way back to the plan, when there is one
export const Picker: FC<{
  back?: ReactNode;
  current?: PlanRequest | undefined;
  onSelect: (loaded: Loaded) => void;
}> = ({ back, current, onSelect }) => {
  const unit = useUnit();
  const words = useText();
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
    <div className="plan">
      <PageHeader back={back} title="Choose a plan" sub="Developer view" />
      <Panel>
        <ul className="rows">
          {FIXTURES.map((f) => {
            const isCurrent = sortedJson(f.request) === currentJson;
            return (
              <li key={f.id}>
                <Row
                  title={NAMES[f.id]}
                  sub={describeRequest(f.request, unit, words)}
                  value={isCurrent ? 'Current' : undefined}
                  current={isCurrent}
                  onClick={() => submit(JSON.stringify(f.request))}
                />
              </li>
            );
          })}
        </ul>
      </Panel>
      <label className="setup-field">
        <span className="setup-label">Custom request</span>
        <textarea
          className="setup-input setup-textarea json-input"
          rows={12}
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <Button onClick={() => submit(text)}>Generate</Button>
      {error !== null && <Notice role="alert" text={error} />}
    </div>
  );
};
