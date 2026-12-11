import { describe, expect, it } from 'vitest';
import { strengthBlocks, strengthChecklist } from './checklist.js';
import { InvalidRequestError, PlanInvariantError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { moveSession } from './operations.js';
import { EXERCISES, exercisesFor, RECIPES } from './strengthLibrary.js';
import type { Plan, PlanRequest, StrengthPrefs, StrengthSession, Week } from './types.js';

const THREE_A_WEEK: StrengthPrefs['availableDays'] = ['mon', 'wed', 'thu', 'sat'];

// The benchmark race is 9 weeks out and has no base phase; a later race adds heavy sessions.
function planWith(
  over: Partial<StrengthPrefs>,
  days?: StrengthPrefs['availableDays'],
  longPlan = false,
): Plan {
  const fixture = benchmarkRequest();
  const base =
    longPlan && fixture.kind === 'race'
      ? { ...fixture, race: { ...fixture.race, date: '2027-03-21' } }
      : fixture;
  const strength: StrengthPrefs = {
    ...base.strength,
    ...(days ? { availableDays: days } : {}),
    ...over,
  };
  return generatePlan({ ...base, strength } as PlanRequest);
}

function strengthSessions(plan: Plan): { week: Week; session: StrengthSession }[] {
  return plan.weeks.flatMap((week) =>
    week.sessions.flatMap((session) => (session.kind === 'strength' ? [{ week, session }] : [])),
  );
}

function movementOf(exerciseId: string) {
  const exercise = EXERCISES.find((e) => e.id === exerciseId);
  if (!exercise) throw new Error(`unknown exercise ${exerciseId}`);
  return exercise.movement;
}

function find(plan: Plan, pick: (s: StrengthSession, w: Week) => boolean) {
  const hit = strengthSessions(plan).find(({ session, week }) => pick(session, week));
  if (!hit) throw new Error('no matching strength session in the plan');
  return hit;
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

const week = (phase: Week['phase'], isCutback = false) => ({ phase, isCutback }) as Week;

describe('strengthBlocks', () => {
  it('starts a block at a phase change and after a cutback week', () => {
    const weeks = [week('base'), week('base', true), week('base'), week('build'), week('build')];
    expect(strengthBlocks(weeks)).toEqual([0, 0, 1, 2, 2]);
  });
});

describe('strengthChecklist', () => {
  it('derives the same checklist from the same request', () => {
    const a = planWith({});
    const b = planWith({});
    for (const { session } of strengthSessions(a)) {
      expect(strengthChecklist(a, session.id)).toEqual(strengthChecklist(b, session.id));
    }
  });

  it('uses only exercises that fit the equipment', () => {
    for (const equipment of ['none', 'dumbbells', 'gym'] as const) {
      const plan = planWith({ equipment });
      for (const { session } of strengthSessions(plan)) {
        for (const item of strengthChecklist(plan, session.id)) {
          const exercise = EXERCISES.find((e) => e.id === item.exerciseId);
          expect(exercise?.equipment, `${item.exerciseId} at ${equipment}`).toContain(equipment);
        }
      }
    }
  });

  it('fits the equipment for every session type at every level and focus', () => {
    const FOUR_A_WEEK: StrengthPrefs['availableDays'] = ['mon', 'tue', 'wed', 'thu', 'sat'];
    for (const equipment of ['none', 'dumbbells', 'gym'] as const) {
      for (const focus of ['overall', 'running'] as const) {
        const types = new Set<StrengthSession['type']>();
        for (const sessionsPerWeek of [1, 4] as const) {
          const plan = planWith(
            { equipment, focus, sessionsPerWeek, minutes: 75 },
            FOUR_A_WEEK,
            true,
          );
          for (const { session } of strengthSessions(plan)) {
            types.add(session.type);
            for (const item of strengthChecklist(plan, session.id)) {
              const exercise = EXERCISES.find((e) => e.id === item.exerciseId);
              expect(exercise?.equipment, `${item.exerciseId} at ${equipment}`).toContain(
                equipment,
              );
            }
          }
        }
        const want = focus === 'overall' ? ['core', 'full', 'lower', 'upper'] : ['core', 'lower'];
        expect([...types].sort()).toEqual(want);
      }
    }
  });

  it('gives the two upper sessions of an overall four-session week different first exercises', () => {
    const plan = planWith({ focus: 'overall', sessionsPerWeek: 4 }, [
      'mon',
      'tue',
      'wed',
      'thu',
      'sat',
    ]);
    const sessions = strengthSessions(plan);
    const week = must(sessions.find(({ session }) => session.type === 'upper')).week;
    const uppers = sessions.filter((o) => o.week === week && o.session.type === 'upper');
    expect(uppers.map((o) => o.session.slot)).toEqual(['A', 'B']);
    const [a, b] = uppers.map((o) => must(strengthChecklist(plan, o.session.id)[0]).exerciseId);
    expect(a).not.toBe(b);
  });

  it('gives a heavy 75-minute gym lower session ten items led by squat and hinge at 4x5', () => {
    const plan = planWith({ focus: 'running', minutes: 75, equipment: 'gym' }, undefined, true);
    const { session } = find(plan, (s) => s.type === 'lower' && s.intensity === 'heavy');
    const items = strengthChecklist(plan, session.id);
    expect(items).toHaveLength(10);
    expect(movementOf(must(items[0]).exerciseId)).toBe('squat');
    expect(movementOf(must(items[1]).exerciseId)).toBe('hinge');
    expect(items[0]).toMatchObject({ sets: 4, reps: 5 });
  });

  it('gives a 20-minute session three items', () => {
    const plan = planWith({ minutes: 20 });
    const { session } = find(plan, (s) => s.minutes === 20);
    expect(strengthChecklist(plan, session.id)).toHaveLength(3);
  });

  it('leaves plyometrics out of a light lower session', () => {
    const plan = planWith({ focus: 'running', minutes: 75 });
    const { session } = find(plan, (s) => s.type === 'lower' && s.intensity === 'light');
    const items = strengthChecklist(plan, session.id);
    expect(items.some((i) => movementOf(i.exerciseId) === 'plyo')).toBe(false);
  });

  it('keeps plyometrics in a heavy lower session at 75 minutes', () => {
    const plan = planWith({ focus: 'running', minutes: 75 }, undefined, true);
    const { session } = find(plan, (s) => s.type === 'lower' && s.intensity === 'heavy');
    const items = strengthChecklist(plan, session.id);
    expect(items.some((i) => movementOf(i.exerciseId) === 'plyo')).toBe(true);
  });

  it('varies the first exercise between slot A and slot B of one week', () => {
    const plan = planWith({ focus: 'running', sessionsPerWeek: 3 }, THREE_A_WEEK);
    const sessions = strengthSessions(plan);
    const pair = sessions.find(({ week, session }) =>
      sessions.some(
        (o) =>
          o.week === week &&
          o.session.type === session.type &&
          session.slot === 'A' &&
          o.session.slot === 'B',
      ),
    );
    if (!pair) throw new Error('no week has slots A and B of the same type');
    const other = must(
      sessions.find(
        (o) =>
          o.week === pair.week && o.session.type === pair.session.type && o.session.slot === 'B',
      ),
    );
    const a = must(strengthChecklist(plan, pair.session.id)[0]);
    const b = must(strengthChecklist(plan, other.session.id)[0]);
    expect(a.exerciseId).not.toBe(b.exerciseId);
  });

  it('repeats a slot across the weeks of one block and rotates the squat at the next block', () => {
    const plan = planWith({ focus: 'running', sessionsPerWeek: 1 });
    const blocks = strengthBlocks(plan.weeks);
    const lowers = strengthSessions(plan).filter(
      ({ session }) => session.type === 'lower' && session.slot === 'A',
    );
    const list = ({ session }: { session: StrengthSession }) => strengthChecklist(plan, session.id);
    const blockOf = (w: Week) => blocks[plan.weeks.indexOf(w)];
    const sameBlock = lowers.find(
      (x, i) =>
        i > 0 &&
        blockOf(x.week) === blockOf(must(lowers[i - 1]).week) &&
        x.session.intensity === must(lowers[i - 1]).session.intensity,
    );
    if (!sameBlock) throw new Error('no two lowers in one block');
    const prev = must(lowers[lowers.indexOf(sameBlock) - 1]);
    expect(list(sameBlock)).toEqual(list(prev));

    const next = lowers.find((x) => blockOf(x.week) !== blockOf(prev.week));
    if (!next) throw new Error('no lower in a later block');
    const squat = (l: ReturnType<typeof list>) =>
      l.find((i) => movementOf(i.exerciseId) === 'squat')?.exerciseId;
    expect(exercisesFor('squat', 'gym').length).toBeGreaterThanOrEqual(2);
    expect(squat(list(next))).not.toBe(squat(list(prev)));
  });

  it('gives a no-equipment moderate squat the accessory scheme of 3 x 10', () => {
    const plan = planWith({ focus: 'running', equipment: 'none' });
    const { session } = find(plan, (s) => s.type === 'lower' && s.intensity === 'moderate');
    const squat = strengthChecklist(plan, session.id).find(
      (i) => movementOf(i.exerciseId) === 'squat',
    );
    expect(squat).toMatchObject({ sets: 3 });
    // a timed squat (wall sit) takes the accessory seconds instead of reps
    expect(squat && ('seconds' in squat ? squat.seconds : squat.reps)).toBe(
      squat && 'seconds' in squat ? 40 : 10,
    );
  });

  it('gives a light taper squat 2 x 12', () => {
    const plan = planWith({ focus: 'running' });
    const { session } = find(plan, (s) => s.type === 'lower' && s.intensity === 'light');
    const squat = strengthChecklist(plan, session.id).find(
      (i) => movementOf(i.exerciseId) === 'squat',
    );
    expect(squat).toMatchObject({ sets: 2, reps: 12 });
  });

  it('gives a 75-minute no-equipment upper session ten items without arms work', () => {
    const plan = planWith({ focus: 'overall', equipment: 'none', minutes: 75 });
    const { session } = find(plan, (s) => s.type === 'upper');
    const items = strengthChecklist(plan, session.id);
    expect(items).toHaveLength(10);
    expect(items.some((i) => movementOf(i.exerciseId) === 'arms')).toBe(false);
  });

  it('gives a race-week session downgraded to core three items', () => {
    const plan = planWith({ minutes: 75 });
    const { session } = find(plan, (s) => s.type === 'core' && s.minutes === 20);
    expect(strengthChecklist(plan, session.id)).toHaveLength(3);
  });

  it('keeps the checklist when a session moves within its week', () => {
    const plan = planWith({ sessionsPerWeek: 3 }, THREE_A_WEEK);
    const { session, week } = find(plan, (s) => s.slot === 'B');
    const used = new Set(week.sessions.map((s) => s.date));
    const free = [0, 1, 2, 3, 4, 5, 6]
      .map((d) => new Date(Date.parse(week.startDate) + d * 86_400_000).toISOString().slice(0, 10))
      .find((d) => !used.has(d));
    if (!free) throw new Error('no free day in the week');
    const before = strengthChecklist(plan, session.id);
    const { proposed } = moveSession(plan, session.id, free);
    const moved = strengthSessions(proposed).find((x) => x.session.movedFrom === session.date);
    if (!moved) throw new Error('moved session not found');
    expect(strengthChecklist(proposed, moved.session.id)).toEqual(before);
  });

  it('throws PlanInvariantError when the library cannot fill the session length', () => {
    const plan = planWith({ focus: 'overall', minutes: 75 });
    const { session } = find(plan, (s) => s.type === 'upper');
    const upper = RECIPES.overall.upper;
    RECIPES.overall.upper = upper.slice(0, 4);
    try {
      expect(() => strengthChecklist(plan, session.id)).toThrow(PlanInvariantError);
    } finally {
      RECIPES.overall.upper = upper;
    }
  });

  it('throws PlanInvariantError when a timed exercise meets a reps-only scheme', () => {
    const plan = planWith({ focus: 'running', minutes: 75 }, undefined, true);
    const { session } = find(plan, (s) => s.type === 'lower' && s.intensity === 'heavy');
    const plyo = EXERCISES.filter((e) => e.movement === 'plyo');
    for (const e of plyo) Object.assign(e, { timed: true });
    try {
      expect(() => strengthChecklist(plan, session.id)).toThrow(PlanInvariantError);
    } finally {
      for (const e of plyo) Reflect.deleteProperty(e, 'timed');
    }
  });

  it('throws InvalidRequestError for an unknown session id', () => {
    expect(() => strengthChecklist(planWith({}), 'nope')).toThrow(InvalidRequestError);
  });
});
