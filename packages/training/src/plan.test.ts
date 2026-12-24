import {
  changeDays,
  countsForPaceCheck,
  diffPlans,
  moveSession,
  logSession,
  logFor,
  easeOff,
  easeForActivity,
  shortenForActivity,
  activitySuggestion,
} from '@plansays/engine';
import type { ChangeNote, IsoDate, Plan, Proposal, SessionLog } from '@plansays/engine';
import {
  MAX_HISTORY,
  applyProposal,
  newPlanState,
  recordChange,
  undoTo,
  updatePlan,
} from './plan.js';
import type { HistoryEntry, PlanState } from './plan.js';
import { fixturePlans } from './plans.test-helpers.js';

const benchmark = fixturePlans.benchmark;
const marathon = fixturePlans.marathon315;
const findSession = (plan: Plan, id: string) =>
  plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);

const AT = '2026-12-11T12:00:00.000Z';

let changes = 0;
// `n` tells the changes of a test apart
const noteOf = (n: number): ChangeNote => ({ kind: 'goalTime', timeS: n });
const change = (n = 1) => ({ id: `change-${++changes}`, note: noteOf(n) });

const proposalTo = (from: Plan, proposed: Plan): Proposal => ({
  proposed,
  diff: diffPlans(from, proposed),
  warnings: [],
});

const easyRun = (plan: Plan) => {
  for (const week of plan.weeks) {
    for (const s of week.sessions) if (s.kind === 'run' && !countsForPaceCheck(s)) return s;
  }
  throw new Error('no easy run');
};

const withRunLogged = (plan: Plan) => {
  const run = easyRun(plan);
  const logged = logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors' },
    run.date,
  );
  return { logged, id: run.id };
};

const done = (sessionId: string, date: IsoDate, effort?: number): SessionLog => ({
  sessionId,
  date,
  status: 'done',
  where: 'outdoors',
  ...(effort !== undefined && { effort }),
});

// An easy run moved to another day of its week and logged there, as the import does
const withRunMovedAndLogged = (plan: Plan) => {
  const run = easyRun(plan);
  const taken = new Set(plan.weeks.flatMap((w) => w.sessions.map((s) => s.date)));
  const free = [1, 2, 3, 4, 5, 6]
    .map((n) => new Date(Date.parse(`${run.date}T00:00:00Z`) + n * 86_400_000))
    .map((d) => d.toISOString().slice(0, 10) as IsoDate)
    .find((d) => !taken.has(d));
  if (free === undefined) throw new Error('no free day');
  const moved = moveSession(plan, run.id, free).proposed;
  const newRun = moved.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.date === free);
  if (newRun === undefined) throw new Error('moved run not found');
  const logged = logSession(moved, done(newRun.id, free), free);
  return { logged, originalId: run.id, plannedDate: run.date };
};

// An easy run moved onto the day of another unlogged run and logged there, as the import does;
// the other run swaps back to the easy run's day and takes its id
const withRunSwappedAndLogged = (plan: Plan) => {
  const run = easyRun(plan);
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === run.id));
  const other = week?.sessions.find((s) => s.kind === 'run' && s.date !== run.date);
  if (other === undefined) throw new Error('no other run in the week');
  const swapped = moveSession(plan, run.id, other.date).proposed;
  const sessions = swapped.weeks.flatMap((w) => w.sessions);
  const movedRun = sessions.find((s) => s.kind === 'run' && s.movedFrom === run.date);
  if (movedRun === undefined || movedRun.date !== other.date) throw new Error('not swapped');
  if (!sessions.some((s) => s.id === run.id && s.kind === 'run' && s.movedFrom === other.date)) {
    throw new Error('the other run did not swap back');
  }
  const logged = logSession(swapped, done(movedRun.id, other.date), other.date);
  return { swapped, logged, run, other, movedId: movedRun.id };
};

describe('applyProposal', () => {
  it('applying records the plan before the change, newest first', () => {
    const once = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      change(1),
      AT,
    );
    const twice = applyProposal(once, proposalTo(marathon, benchmark), change(2), AT);
    expect(twice.plan).toEqual(benchmark);
    expect(twice.history.map((e) => e.note)).toEqual([noteOf(2), noteOf(1)]);
    expect(twice.history.map((e) => e.before)).toEqual([marathon, benchmark]);
    expect(twice.history[0]?.appliedAt).toBe(AT);
    expect(new Set(twice.history.map((e) => e.id)).size).toBe(2);
  });

  it('history keeps at most 20 entries, dropping the oldest', () => {
    let state: PlanState = newPlanState(benchmark);
    for (let i = 1; i <= MAX_HISTORY + 1; i++) {
      state = applyProposal(state, proposalTo(state.plan, benchmark), change(i), AT);
    }
    expect(MAX_HISTORY).toBe(20);
    expect(state.history).toHaveLength(20);
    expect(state.history[0]?.note).toEqual(noteOf(21));
    expect(state.history.at(-1)?.note).toEqual(noteOf(2));
  });
});

describe('applyProposal and the log', () => {
  it('confirming a proposal keeps the current log', () => {
    const { logged, id } = withRunLogged(benchmark);
    const state = applyProposal(newPlanState(logged), proposalTo(logged, benchmark), change(), AT);
    expect(logFor(state.plan, id)).toBeDefined();
  });
});

describe('applyProposal and the activity card', () => {
  const hike = {
    id: 'a-hike',
    source: { bundleId: 'com.apple.health' },
    start: '2026-12-06T08:00:00Z',
    end: '2026-12-06T11:00:00Z',
    date: '2026-12-06',
    type: 'hike',
    durationS: 3 * 3600,
  } as const;
  const hr = { maxHr: 190 };
  const card = (plan: Plan, today: IsoDate) => activitySuggestion(plan, [hike], hr, today);

  it('Shorten dismisses the card, so it cannot be applied again', () => {
    const today = '2026-12-07';
    const suggestion = card(benchmark, today);
    if (!suggestion) throw new Error('expected a card');
    const state = applyProposal(
      newPlanState(benchmark),
      shortenForActivity(benchmark, suggestion, today),
      change(),
      AT,
    );
    expect(card(state.plan, today)).toBeUndefined();
    expect(state.plan.activityDismissed).toEqual({ plannedId: suggestion.sessionId });
  });

  it('Make it easy dismisses the card', () => {
    const wed = '2026-12-09';
    const suggestion = activitySuggestion(benchmark, [{ ...hike, date: wed }], hr, wed);
    if (!suggestion) throw new Error('expected a card');
    const state = applyProposal(
      newPlanState(benchmark),
      easeForActivity(benchmark, suggestion, wed),
      change(),
      AT,
    );
    expect(activitySuggestion(state.plan, [{ ...hike, date: wed }], hr, wed)).toBeUndefined();
    expect(state.plan.activityDismissed).toEqual({ plannedId: suggestion.sessionId });
  });
});

describe('recordChange', () => {
  it('recordChange keeps the given plan and adds an undo entry', () => {
    const once = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      change(1),
      AT,
    );
    const { logged } = withRunLogged(marathon);
    const recorded = recordChange(once, logged, change(2), AT);
    expect(recorded.plan).toBe(logged);
    expect(recorded.history.map((e) => e.note)).toEqual([noteOf(2), noteOf(1)]);
    expect(recorded.history[0]?.before).toBe(once.plan);
    expect(recorded.history[0]?.appliedAt).toBe(AT);
  });
});

describe('updatePlan', () => {
  it('updatePlan keeps the history', () => {
    const once = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, marathon),
      change(1),
      AT,
    );
    const { logged } = withRunLogged(marathon);
    const updated = updatePlan(once, logged);
    expect(updated.plan).toBe(logged);
    expect(updated.history).toBe(once.history);
  });
});

describe('undoTo', () => {
  it('undo restores the entry plan and drops it and every newer entry', () => {
    const half = fixturePlans.half205Hilly;
    let state = newPlanState(benchmark);
    state = applyProposal(state, proposalTo(benchmark, marathon), change(1), AT);
    state = applyProposal(state, proposalTo(marathon, half), change(2), AT);
    state = applyProposal(state, proposalTo(half, benchmark), change(3), AT);
    const second = state.history[1];
    if (second === undefined) throw new Error('no entry');
    const undone = undoTo(state, second.id, []);
    expect(undone.plan).toEqual(marathon);
    expect(undone.history.map((e) => e.note)).toEqual([noteOf(1)]);
  });

  it('undo keeps runs logged after the undone change', () => {
    const first = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, benchmark),
      change(),
      AT,
    );
    const { logged, id } = withRunLogged(first.plan);
    const entry = first.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(updatePlan(first, logged), entry.id, []);
    expect(logFor(undone.plan, id)).toBeDefined();
  });

  it('undo after an imported move keeps the log on the planned day', () => {
    const { logged, originalId, plannedDate } = withRunMovedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, change(), AT);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, originalId)).toEqual(done(originalId, plannedDate));
    expect(undone.plan.log).toHaveLength(1);
  });

  it('undo after an imported swap logs only the run that was done', () => {
    const { logged, run, other } = withRunSwappedAndLogged(benchmark);
    const state = recordChange(newPlanState(benchmark), logged, change(), AT);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, run.id)).toEqual(done(run.id, run.date));
    expect(logFor(undone.plan, other.id)).toBeUndefined();
    expect(undone.plan.log).toHaveLength(1);
  });

  it('undo after logging the swapped-back run keeps both logs on their sessions', () => {
    const { logged, run, other } = withRunSwappedAndLogged(benchmark);
    let state = recordChange(newPlanState(benchmark), logged, change(), AT);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    // The other run swapped back to the run's day under the run's id
    state = updatePlan(state, logSession(logged, done(run.id, run.date, 4), run.date));
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, other.id)).toEqual(done(other.id, other.date, 4));
    expect(logFor(undone.plan, run.id)).toEqual(done(run.id, run.date));
    expect(undone.plan.log).toHaveLength(2);
  });

  it('undo of a move made by hand keeps both logs on their sessions', () => {
    const { swapped, run, other, movedId } = withRunSwappedAndLogged(benchmark);
    let state = applyProposal(
      newPlanState(benchmark),
      proposalTo(benchmark, swapped),
      change(),
      AT,
    );
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    let plan = logSession(state.plan, done(movedId, other.date, 6), other.date);
    plan = logSession(plan, done(run.id, run.date, 4), run.date);
    state = updatePlan(state, plan);
    const undone = undoTo(state, entry.id, []);
    expect(logFor(undone.plan, other.id)).toEqual(done(other.id, other.date, 4));
    expect(logFor(undone.plan, run.id)).toEqual(done(run.id, run.date, 6));
  });

  it('carries the current logs by planned session when undoing across several entries', () => {
    const { logged, originalId, plannedDate } = withRunMovedAndLogged(benchmark);
    let state = recordChange(newPlanState(benchmark), marathon, change(1), AT);
    state = recordChange(state, benchmark, change(2), AT);
    state = recordChange(state, logged, change(), AT);
    const older = state.history[2];
    if (older === undefined) throw new Error('no entry');
    const undone = undoTo(state, older.id, []);
    expect(undone.plan.request).toEqual(benchmark.request);
    expect(logFor(undone.plan, originalId)).toEqual(done(originalId, plannedDate));
  });

  it('keeps a log carried to a later day than it was run, as a run done early', () => {
    const { swapped, run, other } = withRunSwappedAndLogged(benchmark);
    if (other.date <= run.date) throw new Error('expected the other run to be planned later');
    const hand = logSession(swapped, done(run.id, run.date, 4), run.date);
    const state = recordChange(newPlanState(benchmark), hand, change(), AT);
    const entry = state.history[0];
    if (entry === undefined) throw new Error('no entry');
    expect(undoTo(state, entry.id, []).plan.log).toEqual([done(other.id, other.date, 4)]);
  });

  it('keeps a run done since that the undone change had altered, and gives back the rest', () => {
    const hard = benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.quality);
    if (hard?.kind !== 'run') throw new Error('no hard run');
    const eased = easeOff(benchmark, { start: hard.date, days: 7 }, hard.date);
    const changed = applyProposal(newPlanState(benchmark), eased, change(), AT);
    const entry = changed.history[0];
    if (entry === undefined) throw new Error('no entry');
    const easedRun = findSession(changed.plan, hard.id);
    expect(easedRun).not.toEqual(hard);
    const later = (plan: Plan) =>
      plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date > hard.date);

    const ran = updatePlan(
      changed,
      logSession(changed.plan, done(hard.id, hard.date, 4), hard.date),
    );
    const undone = undoTo(ran, entry.id, []);
    expect(findSession(undone.plan, hard.id)).toEqual(easedRun);
    expect(undone.plan.log).toEqual(ran.plan.log);
    expect(later(undone.plan)).toEqual(later(benchmark));
    expect(undone.history).toEqual([]);

    // Done, but still waiting for its treadmill speeds
    expect(findSession(undoTo(changed, entry.id, [hard.id]).plan, hard.id)).toEqual(easedRun);
    expect(undoTo(changed, entry.id, []).plan).toEqual(benchmark);
  });

  it('undoes other days, or also the move, after a done run that crossed a week', () => {
    const run = findSession(benchmark, '2026-12-14-run-1');
    const sunday = '2026-12-13';
    let state = newPlanState(benchmark);
    const move = moveSession(benchmark, '2026-12-14-run-1', sunday);
    state = applyProposal(state, move, change(1), AT);
    const logged = logSession(state.plan, done(`${sunday}-run-1`, sunday, 5), sunday);
    state = updatePlan(state, logged);
    const { availableDays, runsPerWeek } = benchmark.request.runner;
    const days = { availableDays, runsPerWeek, longRunDay: 'thu' } as const;
    const otherDays = changeDays(logged, { from: '2026-12-14', days }, sunday);
    state = applyProposal(state, otherDays, change(2), AT);
    const [newest, oldest] = state.history as [HistoryEntry, HistoryEntry];

    const daysUndone = undoTo(state, newest.id, []);
    expect(daysUndone.plan.weeks).toEqual(move.proposed.weeks);
    expect(daysUndone.plan.log).toEqual(logged.log);
    const moveUndone = undoTo(state, oldest.id, []);
    expect(moveUndone.plan.weeks).toEqual(benchmark.weeks);
    expect(moveUndone.plan.log).toEqual([done('2026-12-14-run-1', '2026-12-14', 5)]);
    expect(findSession(moveUndone.plan, '2026-12-14-run-1')).toEqual(run);
  });

  it('throws for an unknown entry', () => {
    expect(() => undoTo(newPlanState(benchmark), 'nope', [])).toThrow(Error);
  });
});
