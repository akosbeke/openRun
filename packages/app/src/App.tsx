import { generatePlan } from '@openrun/engine';
import type { PlanRequest } from '@openrun/engine';
import benchmark from '../../engine/fixtures/benchmark.json';

const plan = generatePlan(benchmark as PlanRequest);

export function App() {
  const week = plan.weeks[0];
  if (!week) throw new Error('Plan has no weeks');
  return (
    <main>
      <h1>openRun</h1>
      <ul>
        {week.sessions.map((s) => (
          <li key={s.id}>{s.kind === 'strength' ? `Strength (${s.type})` : s.name}</li>
        ))}
      </ul>
    </main>
  );
}
