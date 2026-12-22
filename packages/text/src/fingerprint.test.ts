import {
  applyOperation,
  changeNote,
  emptyDocument,
  fingerprint,
  makeOperation,
} from '@openrun/training';
import type { PlanChangeBody, TrainingDocument } from '@openrun/training';
import { benchmarkRequest } from '../../engine/src/fixtures/requests.js';
import { LANGUAGES, textFor } from './text.js';
import type { Text } from './text.js';

const TODAY = '2026-12-09';
const NOW = { today: TODAY, at: `${TODAY}T08:00:00.000Z` };

const chainOf = ({ chain }: TrainingDocument) => {
  if (chain === undefined) throw new Error('no plan');
  return chain;
};

// Everything the pages of a plan say about it
function read(text: Text, doc: TrainingDocument): string[] {
  const { plan, history } = chainOf(doc).current;
  return [
    text.shared.planName(plan.request, 'km'),
    ...text.warnings(plan.warnings, 'km'),
    ...plan.weeks.flatMap((w) =>
      w.sessions.flatMap((s) => [
        text.plan.session.title(s, 'km'),
        ...s.why.map((r) => text.reason(r, 'km')),
      ]),
    ),
    ...history.map((e) => text.change(e.note, { unit: 'km', today: TODAY })),
  ];
}

// A plan made and changed by a runner who reads it in this language after every step
function planIn(text: Text): { doc: TrainingDocument; said: string[] } {
  const args = { request: benchmarkRequest(), id: 'p1', unit: 'km' } as const;
  let { doc } = applyOperation(emptyDocument, makeOperation({ op: 'startPlan', args }, NOW, []));
  const said = read(text, doc);
  const easyRun = chainOf(doc)
    .current.plan.weeks.flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.nameId === 'easy' && s.date > TODAY);
  if (easyRun === undefined) throw new Error('no easy run to shorten');

  const changes: PlanChangeBody[] = [
    { op: 'shortenSession', args: { sessionId: easyRun.id, target: { metres: 5000 } } },
    { op: 'addActivity', args: { activity: { date: '2026-12-12', type: 'hike', minutes: 90 } } },
    { op: 'setGoalTime', args: { goalTimeS: 2980 } },
    { op: 'goAway', args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'none' } } },
  ];
  changes.forEach((change, i) => {
    const note = changeNote(change, chainOf(doc).current.plan, 'km');
    const op = makeOperation({ ...change, entry: { id: `e${i}`, note } }, NOW, []);
    ({ doc } = applyOperation(doc, op));
    said.push(...read(text, doc));
  });
  return { doc, said };
}

it('makes and changes the same plan in every language', () => {
  const plans = (Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[]).map((l) =>
    planIn(textFor(l)),
  );
  expect(new Set(plans.map(({ said }) => said.join('\n'))).size).toBe(plans.length);
  expect(new Set(plans.map(({ doc }) => fingerprint(doc))).size).toBe(1);
  expect(chainOf(plans[0]?.doc ?? emptyDocument).current.history).toHaveLength(4);
});
