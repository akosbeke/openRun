import type { DistanceUnit, RunSession, Session, Step } from '@plansays/engine';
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

// "no faster than 6:10 /km". Others may see the calendar, so a step with only a heart rate zone has its
// effort instead; the name of a recovery says that already
const targetOf = (step: Step, unit: DistanceUnit, text: Text): string | undefined =>
  stepPace(step, 'outdoor', unit, text.format) ??
  (step.kind === 'recover' ? undefined : text.effortName[step.target.effort]);

// A line for each step: "Run 6 × 20 s · Hard". Repeated steps that alternate stand under their "5 ×"
const stepLines = (run: RunSession, unit: DistanceUnit, text: Text): string[] =>
  stepSections(run).flatMap(({ group, blocks }) =>
    blocks.flatMap(({ repeat, steps }) => {
      const alternate = repeat > 1 && steps.length > 1;
      const lines = steps.map((step) => {
        const name = text.stepName[step.kind];
        const goal = stepGoal(step, run, unit, text.format);
        const work = repeat > 1 && !alternate ? `${name} ${repeat} × ${goal}` : `${name} ${goal}`;
        // As in the app, a warm-up or a cool-down says how it is done only when it is not run
        const said =
          group === 'main'
            ? work
            : `${text.shared.stepGroup[group]}: ${step.kind === 'run' ? goal : work}`;
        const target = targetOf(step, unit, text);
        return target === undefined ? said : `${said} · ${target}`;
      });
      return alternate ? [`${repeat} ×`, ...lines.map((line) => `– ${line}`)] : lines;
    }),
  );

// The words of a calendar entry, as plain text
export function calendarWords(
  { session, done }: { session: Session; done?: { distanceM?: number } },
  unit: DistanceUnit,
  text: Text,
): { title: string; description?: string } {
  const title = titleOf(session, done, unit, text);
  if (done || session.kind !== 'run') return { title };
  return { title, description: stepLines(session, unit, text).join('\n') };
}
