import { addActivity } from '@plansays/engine';
import type {
  ActivitySuggestion,
  IsoDate,
  Plan,
  RunSession,
  Session,
  StrengthSession,
} from '@plansays/engine';
import { changeNote, proposalOf } from '@plansays/training';
import type { NoteExtra, PlanChangeBody } from '@plansays/training';
import { DEFAULT_GRANTS, planOf } from './data.js';
import { ENGLISH as text, TODAY, raceData } from './fixtures.test-helpers.js';
import { changeLabel, changedCategories, sharedNote, undoLabel } from './operation.js';

const data = raceData();
const plan = planOf(data) as Plan;

const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const futureRuns = sessions(plan).filter(
  (s): s is RunSession => s.kind === 'run' && s.date > '2026-12-14',
);
const run = futureRuns[0] as RunSession;
const weekOf = (s: Session) => plan.weeks.find((w) => w.sessions.includes(s)) as Plan['weeks'][0];
const freeDayFor = (s: Session): IsoDate => {
  const week = weekOf(s);
  const taken = new Set(week.sessions.map((x) => x.date));
  const day = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${week.startDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }).find((d) => !taken.has(d) && d > TODAY);
  if (!day) throw new Error('no free day');
  return day;
};

const activitySuggestion: ActivitySuggestion = {
  activityId: 'activity-1',
  sessionId: run.id,
  run: 'long',
  ratio: 1.2,
  comparison: 'harder',
  when: 'yesterday',
  runDay: 'today',
  canShorten: true,
  canEase: true,
};

const activity = { date: '2026-12-12', type: 'hike' as const, minutes: 90 };
const withActivity = addActivity(plan, activity, TODAY).proposed;
const activityId = sessions(withActivity).find((s) => s.kind === 'activity')?.id as string;

const raceResult = {
  distanceM: 5000,
  timeS: 1500,
  date: '2026-12-05',
  source: 'timeTrial' as const,
};
const tuneUp = { date: '2027-01-02' as IsoDate, distanceM: 5000, name: 'Parkrun' };
const days = {
  availableDays: ['mon', 'wed', 'fri', 'sat'] as const,
  longRunDay: 'sat' as const,
  runsPerWeek: 4,
};

describe('changedCategories', () => {
  const strength = sessions(plan).find(
    (s): s is StrengthSession => s.kind === 'strength' && s.date > '2026-12-14',
  ) as StrengthSession;
  const propose = (body: PlanChangeBody) => proposalOf(data.doc, body, { today: TODAY }, []);
  const changed = (body: PlanChangeBody) => changedCategories(propose(body));

  it('is the plan for a run move to a free day of a run without strength', () => {
    const alone = futureRuns.find(
      (r) => !sessions(plan).some((s) => s.kind === 'strength' && s.date === r.date),
    ) as RunSession;
    expect(
      changed({ op: 'moveSession', args: { sessionId: alone.id, toDate: freeDayFor(alone) } }),
    ).toEqual(['plan']);
  });

  it('adds strength when a run carries its same-day strength session along', () => {
    const carrying = futureRuns.find((r) =>
      sessions(plan).some((s) => s.kind === 'strength' && s.date === r.date),
    ) as RunSession;
    expect(
      changed({
        op: 'moveSession',
        args: { sessionId: carrying.id, toDate: freeDayFor(carrying) },
      }).sort(),
    ).toEqual(['plan', 'strength']);
  });

  it('is strength alone for a strength move to an empty day', () => {
    expect(
      changed({
        op: 'moveSession',
        args: { sessionId: strength.id, toDate: freeDayFor(strength) },
      }),
    ).toEqual(['strength']);
  });

  it('is strength alone when a strength move lands on a run day that stays put', () => {
    const week = weekOf(strength);
    const target = week.sessions.find(
      (s) => s.kind === 'run' && s.date !== strength.date,
    ) as RunSession;
    const proposal = propose({
      op: 'moveSession',
      args: { sessionId: strength.id, toDate: target.date },
    });
    expect(sessions(proposal.proposed).some((s) => s.id === target.id)).toBe(true);
    expect(changedCategories(proposal)).toEqual(['strength']);
  });

  it('is the plan for a change that touches only runs', () => {
    expect(changed({ op: 'setGoalTime', args: { goalTimeS: 2700 } })).toEqual(['plan']);
  });
});

describe('changeLabel', () => {
  const label = (
    body: PlanChangeBody,
    unit: 'km' | 'mi' = 'km',
    p: Plan = plan,
    extra: NoteExtra = {},
  ) => changeLabel(text, changeNote(body, p, unit, extra), { unit, today: TODAY });

  it('names a move by session and weekday', () => {
    expect(label({ op: 'moveSession', args: { sessionId: run.id, toDate: '2026-12-19' } })).toBe(
      `Move ${text.runName(run.nameId)} to Saturday`,
    );
  });

  it('names a shortened session by its new length', () => {
    expect(
      label({ op: 'shortenSession', args: { sessionId: run.id, target: { seconds: 2400 } } }),
    ).toBe(`Shorten ${text.runName(run.nameId)} to 40 min`);
    expect(
      label({ op: 'shortenSession', args: { sessionId: run.id, target: { metres: 8000 } } }),
    ).toBe(`Shorten ${text.runName(run.nameId)} to 8 km`);
    expect(
      label({ op: 'shortenSession', args: { sessionId: run.id, target: { metres: 8000 } } }, 'mi'),
    ).toBe(`Shorten ${text.runName(run.nameId)} to 5 mi`);
  });

  it('writes the other plan changes as the app does', () => {
    expect(label({ op: 'easeOff', args: { window: { start: '2026-12-10', days: 5 } } })).toBe(
      'Not feeling 100% · 5 days from 10 Dec',
    );
    expect(
      label({
        op: 'goAway',
        args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'none' } },
      }),
    ).toBe('Going away 21–23 Dec');
    expect(
      label({
        op: 'goAway',
        args: { trip: { start: '2026-12-29', end: '2027-01-02', running: 'easy' } },
      }),
    ).toBe('Going away 29 Dec–2 Jan · easy runs');
    expect(label({ op: 'changeDays', args: { change: { from: '2026-12-14', days } } })).toBe(
      'Change running days: from 14 Dec',
    );
    expect(
      label({
        op: 'changeStyle',
        args: {
          change: { from: '2026-12-14', style: { volume: 'steady', difficulty: 'balanced' } },
        },
      }),
    ).toBe('Volume and difficulty: from 14 Dec');
    expect(label({ op: 'addTuneUp', args: { race: tuneUp } })).toBe(
      'Tune-up race: "Parkrun", 2 Jan',
    );
    expect(label({ op: 'setGoalTime', args: { goalTimeS: 3725 } })).toBe('Goal time: 1:02:05');
    expect(label({ op: 'setGoalTime', args: {} })).toBe('Goal time cleared');
    expect(label({ op: 'easeBackIn', args: {} })).toBe('Ease back in');
  });

  it('names an activity by its noun', () => {
    expect(label({ op: 'addActivity', args: { activity } })).toBe('Add hike');
    expect(
      label({ op: 'removeActivity', args: { sessionId: activityId } }, 'km', withActivity),
    ).toBe('Remove hike');
  });

  it('writes a hot day in the runner unit, today or on its date', () => {
    expect(label({ op: 'hotDay', args: { day: { date: TODAY, celsius: 30 } } })).toBe(
      'Hot today: 30 °C',
    );
    expect(label({ op: 'hotDay', args: { day: { date: '2026-12-12', celsius: 30 } } }, 'mi')).toBe(
      'Hot on 12 Dec: 86 °F',
    );
    expect(label({ op: 'clearHotDay', args: { date: '2026-12-12' } })).toBe('Not hot on 12 Dec');
    expect(label({ op: 'clearHotDay', args: { date: TODAY } })).toBe('Not hot today');
  });

  it('writes an altitude stay in metres or feet', () => {
    const stay = { window: { start: '2026-12-21', days: 5 }, metres: 1500 };
    expect(label({ op: 'atAltitude', args: { stay } })).toBe('At 1,500 m 21–25 Dec');
    expect(label({ op: 'atAltitude', args: { stay } }, 'mi')).toBe('At 4,921 ft 21–25 Dec');
  });

  it('names a race result by distance and time', () => {
    expect(label({ op: 'recalibrate', args: { result: raceResult } })).toBe(
      'Update race time: 5 km in 25:00',
    );
    expect(
      label({ op: 'recalibrate', args: { result: { ...raceResult, distanceM: 10000 } } }, 'mi'),
    ).toBe('Update race time: 10K in 25:00');
  });

  it('names a change after an activity by the activity noun', () => {
    const more = { activityType: 'cycle' } as const;
    expect(
      label(
        { op: 'shortenForActivity', args: { suggestion: activitySuggestion } },
        'km',
        plan,
        more,
      ),
    ).toBe('Shorten after your ride');
    expect(
      label({ op: 'easeForActivity', args: { suggestion: activitySuggestion } }, 'km', plan, more),
    ).toBe('Ease after your ride');
  });

  it('names an undo by the change it undoes', () => {
    const context = { unit: 'km', today: TODAY } as const;
    expect(undoLabel(text, { kind: 'easeBackIn' }, context)).toBe('Undo: "Ease back in"');
    const named = { kind: 'tuneUp', date: '2027-01-02', distanceM: 5000, name: 'A "B"' } as const;
    expect(undoLabel(text, named, context)).toBe('Undo: "Tune-up race: A \\"B\\", 2 Jan"');
  });

  it('leaves the activity a change was made after out without access to runs', () => {
    const shown = { kind: 'easeAfter', session: 'easy', date: '2026-12-10' } as const;
    const ease = { ...shown, type: 'cycle' } as const;
    // The session and its day are in the plan, which this assistant sees
    expect(sharedNote(ease, { ...DEFAULT_GRANTS, runs: 'none' })).toEqual(shown);
    expect(sharedNote(ease, { ...DEFAULT_GRANTS, runs: 'see' })).toEqual(ease);
    const planned = { kind: 'addActivity', date: '2026-12-12', type: 'hike' } as const;
    expect(sharedNote(planned, { ...DEFAULT_GRANTS, runs: 'none' })).toEqual(planned);
  });
});
