import type { DistanceUnit, Plan, RunSession, Session } from '@plansays/engine';
import { stepGoal, stepPace, stepSections } from './steps.js';
import type { Text } from './text.js';

// A race or a tune-up race without a name of its own is named by its distance
const namedByLength = (s: Session): boolean =>
  (s.kind === 'race' || s.kind === 'tuneUp') && s.name === undefined;

function titleOf(
  session: Session,
  done: { distanceM?: number } | undefined,
  unit: DistanceUnit,
  text: Text,
): string {
  const name = text.sessionName(session, unit);
  if (done) {
    const { distanceM } = done;
    return distanceM === undefined ? name : `${name}, ${text.format.runDistance(distanceM, unit)}`;
  }
  return namedByLength(session) ? name : text.plan.session.nameAndSize(session, unit);
}

// A line for each step: "Run 5 × 1 km · 4:20–4:30 /km". Others may see the calendar, so a step with
// only a heart rate zone has its effort instead
const stepLines = (run: RunSession, unit: DistanceUnit, text: Text): string[] =>
  stepSections(run).flatMap(({ group, blocks }) =>
    blocks.flatMap(({ repeat, steps }) =>
      steps.map((step) => {
        const name = text.stepName[step.kind];
        const goal = stepGoal(step, run, unit, text.format);
        const work = repeat > 1 ? `${name} ${repeat} × ${goal}` : `${name} ${goal}`;
        const target =
          stepPace(step, 'outdoor', unit, text.format) ?? text.effortName[step.target.effort];
        if (group === 'main') return `${work} · ${target}`;
        // As in the app, a warm-up or a cool-down says how it is done only when it is not run
        const part = step.kind === 'run' ? goal : work;
        return `${text.shared.stepGroup[group]}: ${part} · ${target}`;
      }),
    ),
  );

// The words of a calendar entry, as plain text
export function calendarWords(
  { session, done }: { session: Session; plan: Plan; done?: { distanceM?: number } },
  unit: DistanceUnit,
  text: Text,
): { title: string; description?: string } {
  const title = titleOf(session, done, unit, text);
  if (done || session.kind !== 'run') return { title };
  return { title, description: stepLines(session, unit, text).join('\n') };
}
