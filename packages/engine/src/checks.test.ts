import { PlanInvariantError } from './errors.js';
import { RULES, checkPlan, planWarnings } from './checks.js';
import type { Rule } from './checks.js';
import { generatePlan, sortSessions } from './generate.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { getTemplate } from './library.js';
import { addDays } from './dates.js';
import { sessionId } from './steps.js';
import type {
  ActivitySession,
  IsoDate,
  Plan,
  PlanRequest,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
  TemplateId,
  TuneUpSession,
  HrZones,
  PlanRecord,
  RunDays,
  Step,
  StepTarget,
  Week,
} from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;

function run(date: IsoDate, templateId: TemplateId, durationS: number): RunSession {
  const template = getTemplate(templateId);
  const hard = template.zone !== 'E';
  return {
    kind: 'run',
    id: sessionId(date, 'run', 0),
    date,
    templateId,
    nameId: templateId,
    purpose: template.purpose,
    quality: template.quality,
    effort: hard ? 4 : 2,
    why: [],
    estimatedDurationS: durationS,
    blocks: [
      {
        repeat: 1,
        steps: [
          {
            kind: 'run',
            goal: { type: 'time', seconds: durationS },
            target: hard
              ? { effort: 4, pace: { fast: 250, slow: 270 } }
              : { effort: 2, paceCeiling: 360 },
          },
        ],
      },
    ],
  };
}

function strength(
  date: IsoDate,
  type: StrengthSession['type'],
  intensity: StrengthSession['intensity'],
): StrengthSession {
  return {
    kind: 'strength',
    id: sessionId(date, 'strength', 0),
    date,
    type,
    intensity,
    minutes: 45,
    slot: 'A',
    why: [],
  };
}

function activity(date: IsoDate, over: Partial<ActivitySession> = {}): ActivitySession {
  return {
    kind: 'activity',
    id: sessionId(date, 'activity', 0),
    date,
    type: 'hike',
    minutes: 180,
    why: [],
    ...over,
  };
}

const activityRecord = (a: ActivitySession): PlanRecord => ({
  kind: 'activity',
  date: a.date,
  type: a.type,
  minutes: a.minutes,
  ...(a.effort !== undefined && { effort: a.effort }),
});

// The plan with the activity sessions and their records
function withActivities(plan: Plan, ...added: ActivitySession[]): Plan {
  const planned = added.reduce((p, a) => {
    const index = p.weeks.find((w) => a.date >= w.startDate && a.date <= addDays(w.startDate, 6));
    return addSession(p, index?.index as number, a);
  }, plan);
  return { ...planned, adjustments: [...(plan.adjustments ?? []), ...added.map(activityRecord)] };
}

function tuneUp(date: IsoDate, over: Partial<TuneUpSession> = {}): TuneUpSession {
  return {
    kind: 'tuneUp',
    id: sessionId(date, 'tuneUp', 1),
    date,
    name: 'Tune-up 5K',
    distanceM: 5000,
    targetTimeS: 1500,
    goal: false,
    effort: 5,
    why: [],
    ...over,
  };
}

const raceSession: RaceSession = {
  kind: 'race',
  id: sessionId('2026-12-27', 'race', 0),
  date: '2026-12-27',
  distanceM: 10000,
  targetTimeS: 0,
  effort: 5,
  why: [],
};

function week(
  index: number,
  startDate: IsoDate,
  phase: Week['phase'],
  sessions: Session[],
  isCutback = false,
): Week {
  const plannedDurationS = sessions.reduce(
    (sum, s) =>
      sum + (s.kind === 'run' ? s.estimatedDurationS : s.kind === 'tuneUp' ? s.targetTimeS : 0),
    0,
  );
  const sorted = sortSessions(sessions);
  return { index, startDate, phase, isCutback, plannedDurationS, sessions: sorted };
}

const baseRequest: RaceRequest = {
  ...(benchmarkRequest() as RaceRequest),
  startDate: '2026-11-25',
  race: { date: '2026-12-27', distance: '10k', elevation: 'flat' },
};

function buildPlan(): Plan {
  return {
    engineVersion: '0.1.0',
    request: baseRequest,
    profile: {
      vdot: 50,
      vdotEstimated: false,
      paces: { easyCeiling: 360, marathon: 280, threshold: 260, interval: 240, repetition: 220 },
      planBy: 'distance',
    },
    phases: [
      { name: 'build', startWeek: 1, endWeek: 3 },
      { name: 'taper', startWeek: 4, endWeek: 4 },
    ],
    weeks: [
      week(0, '2026-11-25', 'leadIn', [
        run('2026-11-26', 'easy', 1800),
        run('2026-11-28', 'easy', 1800),
      ]),
      week(1, '2026-11-30', 'build', [
        run('2026-11-30', 'long-easy', 2400),
        run('2026-12-01', 'easy', 1200),
        run('2026-12-03', 'tempo-continuous', 1500),
        strength('2026-12-03', 'lower', 'moderate'),
        run('2026-12-05', 'easy', 900),
      ]),
      week(2, '2026-12-07', 'build', [
        run('2026-12-07', 'long-easy', 2600),
        run('2026-12-08', 'easy', 1200),
        run('2026-12-10', 'intervals-1000', 1500),
        run('2026-12-12', 'easy', 1000),
      ]),
      week(3, '2026-12-14', 'build', [
        run('2026-12-14', 'long-easy', 2700),
        run('2026-12-15', 'easy', 1200),
        run('2026-12-17', 'tempo-continuous', 1700),
        run('2026-12-19', 'easy', 1000),
      ]),
      week(4, '2026-12-21', 'taper', [
        run('2026-12-21', 'easy', 1200),
        run('2026-12-24', 'easy', 1200),
        run('2026-12-26', 'easy', 900),
        raceSession,
      ]),
    ],
    warnings: [],
    openEnded: false,
  };
}

function replaceWeek(plan: Plan, index: number, next: Week): Plan {
  return { ...plan, weeks: plan.weeks.map((w) => (w.index === index ? next : w)) };
}

function mapWeek(plan: Plan, index: number, change: (w: Week) => Week): Plan {
  return replaceWeek(plan, index, change(plan.weeks[index] as Week));
}

// Replace a session by id, keeping plannedDurationS in step with the run sessions.
function swapSession(plan: Plan, index: number, id: string, next: Session): Plan {
  return mapWeek(plan, index, (w) => {
    const sessions = w.sessions.map((s) => (s.id === id ? next : s));
    return week(w.index, w.startDate, w.phase, sessions, w.isCutback);
  });
}

function addSession(plan: Plan, index: number, added: Session): Plan {
  return mapWeek(plan, index, (w) => {
    return week(w.index, w.startDate, w.phase, [...w.sessions, added], w.isCutback);
  });
}

function scaleWeek(plan: Plan, index: number, factor: number): Plan {
  return mapWeek(plan, index, (w) =>
    week(
      w.index,
      w.startDate,
      w.phase,
      w.sessions.map((s) =>
        s.kind === 'run' ? { ...s, estimatedDurationS: s.estimatedDurationS * factor } : s,
      ),
      w.isCutback,
    ),
  );
}

function withRequest(plan: Plan, request: PlanRequest): Plan {
  return { ...plan, request };
}

const recoveryRequest: PlanRequest = {
  ...baseRequest,
  kind: 'recovery',
  startDate: '2026-11-30',
  recoveringFrom: { distance: '10k', date: '2026-11-29' },
};

// A two-week recovery plan whose sessions `last` and `first` may replace
function recoveryPlan(first: RunSession[] = [], last: RunSession[] = []): Plan {
  return {
    ...withRequest(buildPlan(), recoveryRequest),
    phases: [{ name: 'recovery', startWeek: 1, endWeek: 2 }],
    weeks: [
      week(1, '2026-11-30', 'recovery', [run('2026-12-03', 'recovery-run', 1200), ...first]),
      week(2, '2026-12-07', 'recovery', [run('2026-12-08', 'easy', 1500), ...last]),
    ],
  };
}

const badStrength = (p: Plan, over: object): Plan =>
  swapSession(p, 1, '2026-12-03-strength-0', {
    ...strength('2026-12-03', 'upper', 'light'),
    ...over,
  } as StrengthSession);

const effort = (s: RunSession, n: RunSession['effort']): RunSession => ({ ...s, effort: n });

const mutations: Record<Rule, (p: Plan) => Plan> = {
  growth: (p) => scaleWeek(p, 3, 1.3),
  cutback: (p) => ({
    ...mapWeek(p, 4, (w) => ({ ...w, phase: 'build' })),
    phases: [{ name: 'build', startWeek: 1, endWeek: 4 }],
  }),
  longRunShare: (p) => swapSession(p, 1, '2026-11-30-run-0', run('2026-11-30', 'long-easy', 4000)),
  longRunCap: (p) => swapSession(p, 0, '2026-11-28-run-0', run('2026-11-28', 'long-easy', 11000)),
  qualityAdjacent: (p) =>
    swapSession(p, 2, '2026-12-08-run-0', run('2026-12-08', 'tempo-continuous', 1200)),
  strengthGap: (p) =>
    swapSession(p, 1, '2026-12-03-strength-0', strength('2026-12-02', 'lower', 'moderate')),
  records: (p) => withAdjustments(p, 'x'),
  activity: (p) => addSession(p, 2, activity('2026-12-12')),
  log: (p) => ({ ...p, paceDismissed: { sessionId: '2026-12-12-run-0', direction: 'up' } }),
  strengthSession: (p) => badStrength(p, { minutes: 40 }),
  availableDays: (p) => swapSession(p, 2, '2026-12-12-run-0', run('2026-12-11', 'easy', 1000)),
  runsPerWeek: (p) =>
    withRequest(p, {
      ...baseRequest,
      runner: { ...baseRequest.runner, runsPerWeek: 3 },
    }),
  taper: (p) => scaleWeek(p, 4, 1.3),
  tuneUp: (p) => addSession(p, 3, tuneUp('2026-12-20', { targetTimeS: 0 })),
  adjustment: (p) =>
    mapWeek(p, 2, (w) => ({ ...w, adjustment: 'x' as NonNullable<Week['adjustment']> })),
  conditions: (p) => {
    const tempo = run('2026-12-10', 'intervals-1000', 1500);
    return swapSession(p, 2, tempo.id, { ...tempo, baseSteps: { blocks: tempo.blocks } });
  },
  hardStepTargets: (p) => {
    const tempo = run('2026-12-10', 'intervals-1000', 1500);
    return swapSession(p, 2, tempo.id, {
      ...tempo,
      blocks: [
        {
          repeat: 1,
          steps: [{ kind: 'run', goal: { type: 'time', seconds: 1500 }, target: { effort: 5 } }],
        },
      ],
    });
  },
  dates: (p) => mapWeek(p, 3, (w) => ({ ...w, startDate: '2026-12-15' })),
  raceDay: (p) =>
    withRequest(p, { ...baseRequest, race: { ...baseRequest.race, date: '2026-12-26' } }),
  phaseTiling: (p) => ({
    ...p,
    phases: [
      { name: 'build', startWeek: 1, endWeek: 3 },
      { name: 'taper', startWeek: 5, endWeek: 5 },
    ],
  }),
  plannedDuration: (p) =>
    mapWeek(p, 2, (w) => ({ ...w, plannedDurationS: w.plannedDurationS + 100 })),
  uniqueIds: (p) =>
    swapSession(p, 2, '2026-12-12-run-0', {
      ...run('2026-12-12', 'easy', 1000),
      id: '2026-12-07-run-0',
    }),
  recoveryEffort: () => recoveryPlan([run('2026-12-05', 'tempo-continuous', 1500)]),
  qualityFlag: (p) => {
    const tempo = run('2026-12-17', 'tempo-continuous', 1700);
    return swapSession(p, 3, tempo.id, { ...tempo, quality: false });
  },
};

function failure(plan: Plan): PlanInvariantError {
  try {
    checkPlan(plan);
  } catch (e) {
    if (e instanceof PlanInvariantError) return e;
    throw e;
  }
  throw new Error('checkPlan did not throw');
}

describe('checkPlan', () => {
  it('accepts a valid plan', () => {
    expect(() => checkPlan(buildPlan())).not.toThrow();
  });

  it('throws the log rule for a skip dismissal that names no logged session', () => {
    const broken = {
      ...buildPlan(),
      skipDismissed: { sessionId: '2026-12-12-run-0', reason: 'ill' },
    };
    expect(failure(broken as Plan).rule).toBe('log');
  });

  it.each(RULES)('throws the %s rule when a plan breaks it', (rule) => {
    const error = failure(mutations[rule](buildPlan()));
    expect(error.rule).toBe(rule);
  });

  it('throws the uniqueIds rule when two sessions share a planned id', () => {
    const plan = buildPlan();
    const moved = { ...run('2026-12-12', 'easy', 1000), movedFrom: '2026-12-07' };
    const error = failure(swapSession(plan, 2, '2026-12-12-run-0', moved));
    expect(error.rule).toBe('uniqueIds');
    expect(error.message).toContain('planned id 2026-12-07-run-0');
  });

  it('throws the uniqueIds rule for a moved session whose id the engine did not make', () => {
    const plan = buildPlan();
    const moved = { ...run('2026-12-12', 'easy', 1000), id: 'odd', movedFrom: '2026-12-11' };
    expect(failure(swapSession(plan, 2, '2026-12-12-run-0', moved)).rule).toBe('uniqueIds');
  });

  it.each([{ type: 'legs' }, { intensity: 'hard' }, { minutes: 40 }, { slot: 'C' }])(
    'throws the strengthSession rule for a strength session with %o',
    (over) => {
      expect(failure(badStrength(buildPlan(), over)).rule).toBe('strengthSession');
    },
  );

  it('accepts a plan that starts on a Monday, with no lead-in week', () => {
    const plan = buildPlan();
    const noLeadIn = {
      ...withRequest(plan, { ...baseRequest, startDate: '2026-11-30' }),
      weeks: plan.weeks.slice(1),
    };
    expect(() => checkPlan(noLeadIn)).not.toThrow();
  });

  it('accepts a mid-week start without its lead-in week, from the next Monday', () => {
    const plan = buildPlan();
    expect(() => checkPlan({ ...plan, weeks: plan.weeks.slice(1) })).not.toThrow();
    const late = { ...plan, weeks: plan.weeks.slice(2).map((w) => ({ ...w, index: w.index - 1 })) };
    expect(failure(late).rule).toBe('dates');
  });

  it('rejects week indexes that skip a week', () => {
    const plan = buildPlan();
    const skipped = {
      ...withRequest(plan, { ...baseRequest, startDate: '2026-11-30' }),
      weeks: plan.weeks.slice(1).map((w) => ({ ...w, index: w.index + 1 })),
    };
    expect(failure(skipped).rule).toBe('dates');
  });

  it("counts the race's predicted time in the planned duration", () => {
    const plan = mapWeek(buildPlan(), 4, (w) => ({
      ...w,
      plannedDurationS: w.plannedDurationS + 200,
      sessions: w.sessions.map((s) => (s.kind === 'race' ? { ...s, targetTimeS: 200 } : s)),
    }));
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('allows growth over the cap by up to half a rounding step per run', () => {
    // Week 1 is 6000 s; level 4 allows 6000 × 1.11 = 6660 s plus 4 runs × 150 s
    const easy = (s: number) => run('2026-12-08', 'easy', s);
    const within = swapSession(buildPlan(), 2, '2026-12-08-run-0', easy(1200 + 950));
    expect(() => checkPlan(within)).not.toThrow();
    const over = swapSession(buildPlan(), 2, '2026-12-08-run-0', easy(1200 + 970));
    expect(failure(over).rule).toBe('growth');
  });

  // The level's growth limits are pinned as literals, so a table change shows up here
  it.each([
    [1, 0.06],
    [2, 0.08],
    [3, 0.1],
    [4, 0.1],
    [5, 0.1],
  ] as const)('lets a level-%i week grow by %f plus the tolerance', (level, growth) => {
    const plan = withRequest(buildPlan(), {
      ...baseRequest,
      runner: { ...baseRequest.runner, level },
    });
    const [w1, w2] = [plan.weeks[1] as Week, plan.weeks[2] as Week];
    const limitS = w1.plannedDurationS * (1 + growth + 0.01) + 4 * 150;
    const grown = (s: number) => scaleWeek(plan, 2, s / w2.plannedDurationS);
    expect(() => checkPlan(grown(limitS - 1))).not.toThrow();
    expect(failure(grown(limitS + 1)).rule).toBe('growth');
  });

  it('exempts the race week of a Monday-to-Wednesday race from the taper factor', () => {
    // Race moves to Tuesday 2026-12-22: week 4 holds only the race, week 3 carries the taper
    const plan = buildPlan();
    const race = { ...raceSession, id: sessionId('2026-12-22', 'race', 0), date: '2026-12-22' };
    const early: Plan = {
      ...withRequest(plan, { ...baseRequest, race: { ...baseRequest.race, date: '2026-12-22' } }),
      phases: [
        { name: 'build', startWeek: 1, endWeek: 2 },
        { name: 'taper', startWeek: 3, endWeek: 4 },
      ],
      weeks: [
        ...plan.weeks.slice(0, 3),
        week(3, '2026-12-14', 'taper', [
          run('2026-12-14', 'easy', 1500),
          run('2026-12-17', 'easy', 1650),
        ]),
        week(4, '2026-12-21', 'taper', [race]),
      ],
    };
    expect(() => checkPlan(early)).not.toThrow();
    const tooBig = mapWeek(early, 3, (w) =>
      week(3, w.startDate, 'taper', [...w.sessions, run('2026-12-15', 'easy', 2000)]),
    );
    expect(failure(tooBig).rule).toBe('taper');
    // Week 3 keeps run days outside the pre-race rest days, so its factor is a lower bound too
    const tooSmall = mapWeek(early, 3, (w) =>
      week(3, w.startDate, 'taper', [run('2026-12-14', 'easy', 900)]),
    );
    expect(failure(tooSmall)).toMatchObject({ rule: 'taper', weekIndex: 3 });
    const withRun = mapWeek(early, 4, (w) =>
      week(4, w.startDate, 'taper', [run('2026-12-21', 'easy', 900), race]),
    );
    expect(failure(withRun).rule).toBe('taper');
  });

  it('allows a taper week off its factor by up to half a rounding step per run', () => {
    // Expected 0.5 × 6600 = 3300 s; 5% of 6600 is 330 s, plus 3 runs × 150 s
    const easy = (s: number) => run('2026-12-21', 'easy', s);
    const within = swapSession(buildPlan(), 4, '2026-12-21-run-0', easy(1200 + 700));
    expect(() => checkPlan(within)).not.toThrow();
    const over = swapSession(buildPlan(), 4, '2026-12-21-run-0', easy(1200 + 800));
    expect(failure(over).rule).toBe('taper');
  });

  it('allows a long run over its share by up to half a rounding step', () => {
    const long = (s: number) => run('2026-11-30', 'long-easy', s);
    const within = swapSession(buildPlan(), 1, '2026-11-30-run-0', long(2900));
    expect(() => checkPlan(within)).not.toThrow();
    const over = swapSession(buildPlan(), 1, '2026-11-30-run-0', long(3600));
    expect(failure(over).rule).toBe('longRunShare');
  });

  it('judges the long-run share against the other runs before they were rounded down', () => {
    // Other runs total 3600 s; each may have lost up to 150 s to rounding
    const plan = swapSession(
      buildPlan(),
      1,
      '2026-11-30-run-0',
      run('2026-11-30', 'long-easy', 3300),
    );
    expect(() => checkPlan(plan)).not.toThrow();
  });

  describe('recovery effort', () => {
    it('accepts easy recovery weeks', () => {
      expect(() => checkPlan(recoveryPlan())).not.toThrow();
    });

    it('exempts the strides session of the last week only', () => {
      const strides = (date: IsoDate) => effort(run(date, 'easy-strides', 1500), 4);
      expect(() => checkPlan(recoveryPlan([], [strides('2026-12-12')]))).not.toThrow();
      expect(failure(recoveryPlan([strides('2026-12-05')])).rule).toBe('recoveryEffort');
    });

    it('rejects a run above the recovery effort even in the last week', () => {
      const steady = effort(run('2026-12-12', 'easy', 1500), 3);
      expect(failure(recoveryPlan([], [steady])).rule).toBe('recoveryEffort');
    });
  });

  describe('race week', () => {
    // Reference week 3 is 6600 s; the 1-week factor 0.5 makes the ceiling 3300 s
    const raceWeek = (raceS: number, runs: Session[]): Plan => {
      const race = { ...raceSession, targetTimeS: raceS };
      return mapWeek(buildPlan(), 4, (w) => ({
        ...week(4, w.startDate, 'taper', [...runs, race]),
        plannedDurationS: week(4, w.startDate, 'taper', runs).plannedDurationS + raceS,
      }));
    };

    it('fails when its runs and the race together exceed the taper ceiling', () => {
      const plan = raceWeek(1500, [
        run('2026-12-21', 'easy', 1200),
        run('2026-12-24', 'easy', 1200),
        run('2026-12-26', 'easy', 900),
      ]);
      expect(failure(plan).rule).toBe('taper');
    });

    it('passes when lighter than its taper factor', () => {
      expect(() => checkPlan(raceWeek(1500, [run('2026-12-24', 'easy', 1200)]))).not.toThrow();
    });

    it('is exempt when the race and one floor-length easy run exceed the ceiling', () => {
      // 3000 s race + 1200 s level-4 floor > 3300 s
      const short = [run('2026-12-24', 'easy', 1200)];
      expect(() => checkPlan(raceWeek(3000, short))).not.toThrow();
      expect(failure(raceWeek(2000, short.concat(run('2026-12-21', 'easy', 1200)))).rule).toBe(
        'taper',
      );
    });

    it('is exempt when the race alone exceeds the ceiling, if its runs are short and easy', () => {
      const short = [run('2026-12-21', 'easy', 1200), run('2026-12-24', 'easy', 1200)];
      expect(() => checkPlan(raceWeek(10800, short))).not.toThrow();
      const long = [run('2026-12-21', 'easy', 1200), run('2026-12-24', 'easy', 2400)];
      expect(failure(raceWeek(10800, long)).rule).toBe('taper');
      const sharp = [run('2026-12-21', 'easy', 1200), run('2026-12-24', 'sharpener', 1200)];
      expect(failure(raceWeek(10800, sharp)).rule).toBe('taper');
    });
  });

  it('names the offending week', () => {
    expect(failure(mutations.growth(buildPlan())).weekIndex).toBe(3);
    expect(failure(mutations.cutback(buildPlan())).weekIndex).toBe(4);
  });

  it('flags a lower-body session the day after a long run', () => {
    const plan = swapSession(
      buildPlan(),
      1,
      '2026-12-03-strength-0',
      strength('2026-12-01', 'lower', 'light'),
    );
    expect(failure(plan).rule).toBe('strengthGap');
  });

  it('flags a heavy lower session the day before a hard run in the next week', () => {
    const plan = addSession(buildPlan(), 1, strength('2026-12-06', 'full', 'heavy'));
    expect(failure(plan).rule).toBe('strengthGap');
  });

  it('allows an upper session before a hard run', () => {
    const plan = swapSession(
      buildPlan(),
      1,
      '2026-12-03-strength-0',
      strength('2026-12-02', 'upper', 'heavy'),
    );
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('lets a lead-in week be far shorter than the next week without tripping growth or share', () => {
    const plan = scaleWeek(buildPlan(), 0, 0.2);
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('lets a cutback week be shorter without growth being checked against it', () => {
    const cut = mapWeek(scaleWeek(buildPlan(), 2, 0.7), 2, (w) => ({ ...w, isCutback: true }));
    expect(() => checkPlan(cut)).not.toThrow();
  });

  describe('adjusted weeks', () => {
    const adjusted = (plan: Plan, index: number, adjustment: NonNullable<Week['adjustment']>) =>
      mapWeek(plan, index, (w) => ({ ...w, adjustment }));

    it('a shrunken week marked away passes growth, and the next week compares against the last unmarked week', () => {
      const shrunk = scaleWeek(buildPlan(), 2, 0.3);
      expect(failure(shrunk).rule).toBe('growth');
      expect(() => checkPlan(adjusted(shrunk, 2, 'away'))).not.toThrow();
    });

    it('an adjusted week does not hide growth from the last unmarked week', () => {
      const grown = scaleWeek(scaleWeek(buildPlan(), 2, 0.3), 3, 1.3);
      expect(failure(adjusted(grown, 2, 'away')).rule).toBe('growth');
    });

    it('growth after an adjusted week may compound over the weeks elapsed, but not beyond', () => {
      // Week 1 is 6000 s; week 3 has 4 runs: 6000 × 1.11² plus 4 × 150 s
      const limitS = 6000 * 1.11 ** 2 + 4 * 150;
      const at = (s: number) =>
        adjusted(
          scaleWeek(buildPlan(), 3, s / (buildPlan().weeks[3] as Week).plannedDurationS),
          2,
          'away',
        );
      expect(() => checkPlan(at(limitS - 1))).not.toThrow();
      expect(failure(at(limitS + 1)).rule).toBe('growth');
    });

    it('the same growth fails without an adjusted week between', () => {
      const limitS = 6000 * 1.11 ** 2 + 4 * 150;
      const plan = scaleWeek(
        buildPlan(),
        3,
        (limitS - 1) / (buildPlan().weeks[3] as Week).plannedDurationS,
      );
      expect(failure(plan).rule).toBe('growth');
    });

    it('an adjusted week ends a loaded streak', () => {
      const four = mutations.cutback(buildPlan());
      expect(failure(four).rule).toBe('cutback');
      expect(() => checkPlan(adjusted(four, 2, 'easing'))).not.toThrow();
    });

    it('an adjusted taper week is not checked against its factor, and the taper reference skips adjusted weeks', () => {
      const heavy = mutations.taper(buildPlan());
      expect(failure(heavy).rule).toBe('taper');
      expect(() => checkPlan(adjusted(heavy, 4, 'return'))).not.toThrow();

      // Against the shrunken week the race week may hold only short easy runs
      const shrunk = swapSession(
        scaleWeek(buildPlan(), 3, 0.3),
        4,
        '2026-12-24-run-0',
        run('2026-12-24', 'long-easy', 1200),
      );
      expect(failure(shrunk).rule).toBe('taper');
      expect(() => checkPlan(adjusted(shrunk, 3, 'away'))).not.toThrow();
    });

    it('an adjusted week between the last loaded week and the taper skips its factor check, an earlier one does not', () => {
      const heavy = mutations.taper(buildPlan());
      expect(() => checkPlan(adjusted(heavy, 3, 'away'))).not.toThrow();
      expect(failure(adjusted(heavy, 1, 'away')).rule).toBe('taper');
    });

    it('a taper with every week before it adjusted skips its factor check; unmarked, it still fails', () => {
      const unloaded = [1, 2, 3].reduce(
        (p, i) => mapWeek(p, i, (w) => ({ ...w, isCutback: true })),
        buildPlan(),
      );
      expect(failure(unloaded).rule).toBe('taper');
      const away = [1, 2, 3].reduce((p, i) => adjusted(p, i, 'away'), buildPlan());
      expect(() => checkPlan(away)).not.toThrow();
    });

    it('a taper with no factors still fails when every week before it is adjusted', () => {
      const long = [1, 2, 3].reduce(
        (p, i) => mapWeek(p, i, (w) => ({ ...w, phase: 'taper' })),
        adjusted(buildPlan(), 0, 'away'),
      );
      const phases = [{ name: 'taper' as const, startWeek: 1, endWeek: 4 }];
      expect(failure({ ...long, phases })).toMatchObject({ rule: 'taper', weekIndex: 1 });
    });

    it.each([null, 'x'])('an adjustment of %s fails', (value) => {
      const odd = mapWeek(buildPlan(), 2, (w) => ({
        ...w,
        adjustment: value as unknown as NonNullable<Week['adjustment']>,
      }));
      expect(failure(odd)).toMatchObject({ rule: 'adjustment', weekIndex: 2 });
    });

    it('an adjusted week is exempt from long-run share', () => {
      const long = mutations.longRunShare(buildPlan());
      expect(failure(long).rule).toBe('longRunShare');
      expect(() => checkPlan(adjusted(long, 1, 'easing'))).not.toThrow();
    });
  });

  it('allows effort-only hill steps when the runner has no heart-rate zones', () => {
    const hill = run('2026-12-10', 'hill-repeats', 1500);
    const plan = swapSession(buildPlan(), 2, '2026-12-10-run-0', {
      ...hill,
      blocks: [
        {
          repeat: 1,
          steps: [{ kind: 'run', goal: { type: 'time', seconds: 1500 }, target: { effort: 5 } }],
        },
      ],
    });
    expect(() => checkPlan(plan)).not.toThrow();
  });

  describe('hard step targets', () => {
    const hrZones: HrZones = [
      { min: 100, max: 120 },
      { min: 120, max: 140 },
      { min: 140, max: 150 },
      { min: 150, max: 160 },
      { min: 160, max: 180 },
    ];
    const withStep = (
      plan: Plan,
      templateId: TemplateId,
      target: StepTarget,
      kind: Step['kind'] = 'run',
    ): Plan => {
      const session = run('2026-12-10', templateId, 1500);
      return swapSession(plan, 2, '2026-12-10-run-0', {
        ...session,
        blocks: [{ repeat: 1, steps: [{ kind, goal: { type: 'open' }, target }] }],
      });
    };
    const withProfile = (plan: Plan, profile: Plan['profile']): Plan => ({ ...plan, profile });
    const hrOnly: Plan['profile'] = { vdotEstimated: true, planBy: 'distance', hrZones };

    it('rejects an interval step with only a heart-rate zone when the profile has paces', () => {
      const plan = withProfile(withStep(buildPlan(), 'intervals-1000', { effort: 5, hrZone: 5 }), {
        ...buildPlan().profile,
        hrZones,
      });
      expect(failure(plan).rule).toBe('hardStepTargets');
    });

    it('accepts hill steps with a heart-rate zone and no pace', () => {
      const plan = withProfile(withStep(buildPlan(), 'hill-repeats', { effort: 5, hrZone: 5 }), {
        ...buildPlan().profile,
        hrZones,
      });
      expect(() => checkPlan(plan)).not.toThrow();
    });

    it('accepts effort-only steps when the profile has neither paces nor heart-rate zones', () => {
      const plan = withProfile(withStep(buildPlan(), 'intervals-1000', { effort: 5 }), {
        vdotEstimated: true,
        planBy: 'distance',
      });
      expect(() => checkPlan(plan)).not.toThrow();
    });

    it.each(['walk', 'recover'] as const)('requires a target on a hard %s step too', (kind) => {
      const plan = withStep(buildPlan(), 'intervals-1000', { effort: 4 }, kind);
      expect(failure(plan).rule).toBe('hardStepTargets');
    });

    it.each([
      ['inverted', { fast: 270, slow: 250 }],
      ['empty', { fast: 260, slow: 260 }],
    ])('rejects an %s pace window', (_name, pace) => {
      const plan = withStep(buildPlan(), 'intervals-1000', { effort: 5, pace });
      expect(failure(plan).rule).toBe('hardStepTargets');
    });

    it('rejects an effort-only step when the profile has heart-rate zones but no paces', () => {
      const plan = withProfile(withStep(buildPlan(), 'intervals-1000', { effort: 5 }), hrOnly);
      expect(failure(plan).rule).toBe('hardStepTargets');
    });
  });

  it('skips the long-run share check in a recovery week', () => {
    const base = buildPlan();
    const plan = swapSession(
      {
        ...mapWeek(base, 1, (w) => ({ ...w, phase: 'recovery' })),
        phases: [
          { name: 'recovery', startWeek: 1, endWeek: 1 },
          { name: 'build', startWeek: 2, endWeek: 3 },
          { name: 'taper', startWeek: 4, endWeek: 4 },
        ],
      },
      1,
      '2026-11-30-run-0',
      run('2026-11-30', 'long-easy', 4000),
    );
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('rejects a race session without a target time', () => {
    const plan = mapWeek(buildPlan(), 4, (w) => ({
      ...w,
      sessions: w.sessions.map((s) =>
        s.kind === 'race' ? ({ ...s, targetTimeS: undefined } as unknown as Session) : s,
      ),
    }));
    expect(failure(plan).rule).toBe('raceDay');
  });

  const withRaceTimes = (times: { targetTimeS: number; goalTimeS?: number }): Plan =>
    mapWeek(buildPlan(), 4, (w) => {
      const sessions = w.sessions.map((s) => (s.kind === 'race' ? { ...s, ...times } : s));
      const plannedDurationS = sessions.reduce(
        (sum, s) =>
          sum + (s.kind === 'run' ? s.estimatedDurationS : s.kind === 'race' ? s.targetTimeS : 0),
        0,
      );
      return { ...w, sessions, plannedDurationS };
    });

  it.each([
    { targetTimeS: 1e18 },
    { targetTimeS: 172_801 },
    { targetTimeS: 3000, goalTimeS: 1e18 },
    { targetTimeS: 3000, goalTimeS: -60 },
    { targetTimeS: 3000, goalTimeS: NaN },
    // As a changed file can hold them
    { targetTimeS: 3000, goalTimeS: 'abc' as unknown as number },
    { targetTimeS: 3000, goalTimeS: null as unknown as number },
  ])('rejects a race with the impossible times %o', (times) => {
    expect(failure(withRaceTimes(times)).rule).toBe('raceDay');
  });

  it('counts the race as a hard day for the run before it', () => {
    const plan = swapSession(
      buildPlan(),
      4,
      '2026-12-26-run-0',
      run('2026-12-26', 'sharpener', 900),
    );
    expect(failure(plan)).toMatchObject({ rule: 'qualityAdjacent', weekIndex: 4 });
  });

  it('counts the race as a hard day for the strength before it', () => {
    const plan = addSession(buildPlan(), 4, strength('2026-12-26', 'lower', 'moderate'));
    expect(failure(plan)).toMatchObject({ rule: 'strengthGap', weekIndex: 4 });
  });

  it('rejects a plan with two race sessions', () => {
    const second: RaceSession = {
      ...raceSession,
      id: sessionId('2026-12-24', 'race', 0),
      date: '2026-12-24',
    };
    const plan = mapWeek(buildPlan(), 4, (w) =>
      week(4, w.startDate, w.phase, [...w.sessions.filter((s) => s.date !== '2026-12-24'), second]),
    );
    expect(failure(plan).rule).toBe('raceDay');
  });

  it('rejects a race session in a plan without a race', () => {
    const request: PlanRequest = {
      kind: 'runWalk',
      startDate: baseRequest.startDate,
      runner: baseRequest.runner,
      fitness: baseRequest.fitness,
      style: baseRequest.style,
      strength: baseRequest.strength,
    };
    expect(failure(withRequest(buildPlan(), request)).rule).toBe('raceDay');
  });

  it('rejects a session dated outside its week', () => {
    const plan = swapSession(buildPlan(), 2, '2026-12-12-run-0', run('2026-12-14', 'easy', 1000));
    expect(failure(plan).rule).toBe('dates');
  });
});

describe('tune-up races', () => {
  const withTuneUp = (plan: Plan, session: TuneUpSession): Plan => {
    const week = plan.weeks.filter((w) => w.startDate <= session.date).at(-1) as Week;
    return mapWeek(addSession(plan, week.index, session), week.index, (w) => ({
      ...w,
      adjustment: 'tuneUp',
    }));
  };

  it('a tune-up is not a second main race', () => {
    expect(() => checkPlan(withTuneUp(buildPlan(), tuneUp('2026-12-19')))).not.toThrow();
  });

  it('accepts tuneUp as an adjustment', () => {
    expect(() =>
      checkPlan(mapWeek(buildPlan(), 2, (w) => ({ ...w, adjustment: 'tuneUp' }))),
    ).not.toThrow();
  });

  it('fails the tuneUp rule for a tune-up in a plan without a race', () => {
    const noRace = mapWeek(buildPlan(), 4, (w) =>
      week(
        4,
        w.startDate,
        w.phase,
        w.sessions.filter((s) => s.kind !== 'race'),
      ),
    );
    const request: PlanRequest = {
      kind: 'runWalk',
      startDate: baseRequest.startDate,
      runner: baseRequest.runner,
      fitness: baseRequest.fitness,
      style: baseRequest.style,
      strength: baseRequest.strength,
    };
    const plan = withTuneUp(withRequest(noRace, request), tuneUp('2026-12-19'));
    expect(failure(plan)).toMatchObject({ rule: 'tuneUp' });
  });

  it('fails the tuneUp rule for a tune-up on the main race date', () => {
    const plan = addSession(buildPlan(), 4, tuneUp('2026-12-27'));
    expect(failure(plan)).toMatchObject({ rule: 'tuneUp', weekIndex: 4 });
  });

  it.each([0, -60, 172_801, 1e18])(
    'fails the tuneUp rule for a target time of %s',
    (targetTimeS) => {
      const plan = withTuneUp(buildPlan(), tuneUp('2026-12-19', { targetTimeS }));
      expect(failure(plan)).toMatchObject({ rule: 'tuneUp', weekIndex: 3 });
    },
  );

  it('passes a tune-up without a name', () => {
    const { name, ...unnamed } = tuneUp('2026-12-19');
    expect(name).toBe('Tune-up 5K');
    expect(() => checkPlan(withTuneUp(buildPlan(), unnamed))).not.toThrow();
  });

  it.each([
    ['an empty name', { name: '   ' }],
    ['a name over 60 characters', { name: 'x'.repeat(61) }],
    ['a non-string name', { name: 5 as unknown as string }],
    ['a non-finite distance', { distanceM: Number.NaN }],
    ['a non-finite target time', { targetTimeS: Number.POSITIVE_INFINITY }],
    ['a non-boolean goal', { goal: 'yes' as unknown as boolean }],
    ['an id that does not match the date', { id: '2026-12-18-tuneUp-1' }],
  ])('fails the tuneUp rule for %s', (_, over) => {
    const plan = withTuneUp(buildPlan(), tuneUp('2026-12-19', over));
    expect(failure(plan)).toMatchObject({ rule: 'tuneUp', weekIndex: 3 });
  });

  it.each([10000, 21097])('fails the tuneUp rule for a distance of %s m', (distanceM) => {
    const plan = withTuneUp(buildPlan(), tuneUp('2026-12-19', { distanceM }));
    expect(failure(plan)).toMatchObject({ rule: 'tuneUp', weekIndex: 3 });
  });

  it('fails the tuneUp rule for two tune-ups 6 days apart and passes 7 days apart', () => {
    const first = withTuneUp(buildPlan(), tuneUp('2026-12-12'));
    expect(failure(withTuneUp(first, tuneUp('2026-12-18'))).rule).toBe('tuneUp');
    expect(() => checkPlan(withTuneUp(first, tuneUp('2026-12-19')))).not.toThrow();
  });

  it('counts a tune-up as hard for the run the day after', () => {
    const plan = withTuneUp(
      addSession(buildPlan(), 3, run('2026-12-20', 'tempo-continuous', 1200)),
      tuneUp('2026-12-19'),
    );
    expect(failure(plan)).toMatchObject({ rule: 'qualityAdjacent', weekIndex: 3 });
  });
});

describe('moved sessions', () => {
  const moved = (s: RunSession | StrengthSession, from: IsoDate) => ({ ...s, movedFrom: from });

  it('lets two hard sessions on consecutive days pass when one was moved, and fails when neither was', () => {
    const tempo = run('2026-12-08', 'tempo-continuous', 1200);
    const unmoved = swapSession(buildPlan(), 2, '2026-12-08-run-0', tempo);
    expect(failure(unmoved).rule).toBe('qualityAdjacent');

    const plan = swapSession(buildPlan(), 2, '2026-12-08-run-0', moved(tempo, '2026-12-09'));
    expect(() => checkPlan(plan)).not.toThrow();
    expect(planWarnings(plan)).toEqual([
      {
        code: 'MOVED_HARD_ADJACENT',
        params: { week: 2, first: '2026-12-07', second: '2026-12-08' },
      },
    ]);
  });

  it('passes a moved run on an unavailable day and reports it as a warning', () => {
    const friday = moved(run('2026-12-11', 'easy', 1000), '2026-12-12');
    const plan = swapSession(buildPlan(), 2, '2026-12-12-run-0', friday);
    expect(() => checkPlan(plan)).not.toThrow();
    expect(planWarnings(plan)).toEqual([
      { code: 'MOVED_RUN_UNAVAILABLE', params: { week: 2, date: '2026-12-11' } },
    ]);
  });

  it('warns when heavy lower strength is moved to the day before a hard session', () => {
    const wednesday = moved(strength('2026-12-02', 'lower', 'moderate'), '2026-12-03');
    const plan = swapSession(buildPlan(), 1, '2026-12-03-strength-0', wednesday);
    expect(() => checkPlan(plan)).not.toThrow();
    expect(planWarnings(plan)).toEqual([
      { code: 'MOVED_STRENGTH_BEFORE_HARD', params: { week: 1, date: '2026-12-02' } },
    ]);
  });

  it('warns when lower strength is moved to the day after a long run', () => {
    const tuesday = moved(strength('2026-12-01', 'lower', 'light'), '2026-12-03');
    const plan = swapSession(buildPlan(), 1, '2026-12-03-strength-0', tuesday);
    expect(() => checkPlan(plan)).not.toThrow();
    expect(planWarnings(plan)).toEqual([
      { code: 'MOVED_STRENGTH_AFTER_LONG', params: { week: 1, date: '2026-12-01' } },
    ]);
  });

  it('lists warnings in plan order', () => {
    const friday = moved(run('2026-12-11', 'easy', 1000), '2026-12-12');
    const tuesday = moved(strength('2026-12-01', 'lower', 'light'), '2026-12-03');
    const plan = swapSession(
      swapSession(buildPlan(), 2, '2026-12-12-run-0', friday),
      1,
      '2026-12-03-strength-0',
      tuesday,
    );
    expect(planWarnings(plan).map((w) => w.code)).toEqual([
      'MOVED_STRENGTH_AFTER_LONG',
      'MOVED_RUN_UNAVAILABLE',
    ]);
  });

  it('lists the warnings of one week by date', () => {
    const wednesday = moved(run('2026-12-09', 'easy', 1200), '2026-12-08');
    const tempo = moved(run('2026-12-11', 'tempo-continuous', 1500), '2026-12-12');
    const plan = swapSession(
      swapSession(buildPlan(), 2, '2026-12-08-run-0', wednesday),
      2,
      '2026-12-12-run-0',
      tempo,
    );
    expect(planWarnings(plan).map((w) => w.code)).toEqual([
      'MOVED_RUN_UNAVAILABLE',
      'MOVED_HARD_ADJACENT',
      'MOVED_RUN_UNAVAILABLE',
    ]);
  });

  it('has no move warnings on a generated plan', () => {
    expect(planWarnings(generatePlan(benchmarkRequest()))).toEqual([]);
  });
});

const withAdjustments = (plan: Plan, adjustments: unknown): Plan => ({
  ...plan,
  adjustments: adjustments as readonly PlanRecord[],
});

describe('records', () => {
  const days: RunDays = {
    availableDays: ['mon', 'tue', 'thu', 'sat'],
    longRunDay: 'mon',
    runsPerWeek: 4,
  };
  const trip = { start: '2026-12-01', end: '2026-12-05', running: 'none' };
  const daysRecord = (from: string, over: Partial<RunDays> = {}) => ({
    kind: 'days',
    from,
    days: { ...days, ...over },
  });
  const recordsFailure = (adjustments: unknown): PlanInvariantError =>
    failure(withAdjustments(buildPlan(), adjustments));

  it('passes a well-formed list and a plan without records', () => {
    expect(() => checkPlan(buildPlan())).not.toThrow();
    const records = [
      { kind: 'away', trip },
      { kind: 'easing', window: { start: '2026-12-08', days: 3 } },
      daysRecord('2026-12-07'),
      daysRecord('2026-12-14', { longRunDay: 'tue' }),
    ];
    expect(() => checkPlan(withAdjustments(buildPlan(), records))).not.toThrow();
  });

  it.each([
    ['a non-array', 'trip'],
    ['an unknown kind', [{ kind: 'rest' }]],
    ['an unknown field', [{ kind: 'away', trip, note: 'x' }]],
    ['a trip ending before its start', [{ kind: 'away', trip: { ...trip, end: '2026-11-30' } }]],
    ['a trip that walks', [{ kind: 'away', trip: { ...trip, running: 'walk' } }]],
    ['an easing of 2 days', [{ kind: 'easing', window: { start: '2026-12-08', days: 2 } }]],
    ['an easing of 15 days', [{ kind: 'easing', window: { start: '2026-12-08', days: 15 } }]],
    ['a days record not on a Monday', [daysRecord('2026-12-08')]],
    ['a days record before the plan', [daysRecord('2026-11-23')]],
    ['a days record after the plan', [daysRecord('2026-12-28')]],
    ['unsorted days records', [daysRecord('2026-12-14'), daysRecord('2026-12-07')]],
    ['two days records from one Monday', [daysRecord('2026-12-07'), daysRecord('2026-12-07')]],
    ['more runs than days', [daysRecord('2026-12-07', { availableDays: ['mon', 'tue'] })]],
    ['a long-run day outside the days', [daysRecord('2026-12-07', { longRunDay: 'fri' })]],
    ['a race plan with one run', [daysRecord('2026-12-07', { runsPerWeek: 1 })]],
  ])('fails the records rule for %s', (_name, records) => {
    expect(recordsFailure(records).rule).toBe('records');
  });
});

describe('run days per week', () => {
  const benchmark = (adjustments: unknown): Plan =>
    withAdjustments(generatePlan(benchmarkRequest()), adjustments);
  const daysFrom = (from: string, over: Partial<RunDays>) => ({
    kind: 'days',
    from,
    days: {
      availableDays: ['mon', 'tue', 'thu', 'sat'],
      longRunDay: 'mon',
      runsPerWeek: 4,
      ...over,
    },
  });
  const noSaturday: Partial<RunDays> = { availableDays: ['mon', 'tue', 'thu', 'fri'] };

  it('fails availableDays in the first week that runs on a day the days record dropped', () => {
    expect(failure(benchmark([daysFrom('2026-12-14', noSaturday)]))).toMatchObject({
      rule: 'availableDays',
      weekIndex: 4,
    });
  });

  it('passes a days record from after the last week that runs on the dropped day', () => {
    const plan = benchmark([daysFrom('2027-01-18', noSaturday)]);
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('fails runsPerWeek only from the week a days record lowers the limit', () => {
    expect(failure(benchmark([daysFrom('2026-12-21', { runsPerWeek: 3 })]))).toMatchObject({
      rule: 'runsPerWeek',
      weekIndex: 5,
    });
    const restored = [daysFrom('2026-12-21', { runsPerWeek: 3 }), daysFrom('2026-12-28', {})];
    expect(failure(benchmark(restored))).toMatchObject({ rule: 'runsPerWeek', weekIndex: 5 });
    expect(failure(benchmark([daysFrom('2027-01-04', { runsPerWeek: 3 })]))).toMatchObject({
      rule: 'runsPerWeek',
      weekIndex: 7,
    });
  });

  it('lets a taper week at 70% of its factor pass only when its days differ from the loaded week', () => {
    const plan = buildPlan();
    const race = { ...raceSession, id: sessionId('2026-12-22', 'race', 0), date: '2026-12-22' };
    const early: Plan = {
      ...withRequest(plan, { ...baseRequest, race: { ...baseRequest.race, date: '2026-12-22' } }),
      phases: [
        { name: 'build', startWeek: 1, endWeek: 2 },
        { name: 'taper', startWeek: 3, endWeek: 4 },
      ],
      weeks: [
        ...plan.weeks.slice(0, 3),
        week(3, '2026-12-14', 'taper', [
          run('2026-12-14', 'easy', 1500),
          run('2026-12-17', 'easy', 705),
        ]),
        week(4, '2026-12-21', 'taper', [race]),
      ],
    };
    expect(failure(early)).toMatchObject({ rule: 'taper', weekIndex: 3 });
    const changed = withAdjustments(early, [
      {
        kind: 'days',
        from: '2026-12-14',
        days: { availableDays: ['mon', 'thu', 'fri'], longRunDay: 'mon', runsPerWeek: 3 },
      },
    ]);
    expect(() => checkPlan(changed)).not.toThrow();
    const { availableDays, longRunDay, runsPerWeek } = early.request.runner;
    const reordered = withAdjustments(early, [
      {
        kind: 'days',
        from: '2026-12-14',
        days: { availableDays: [...availableDays].reverse(), longRunDay, runsPerWeek },
      },
    ]);
    expect(failure(reordered)).toMatchObject({ rule: 'taper', weekIndex: 3 });
  });
});

describe('activity sessions', () => {
  const hike = activity('2026-12-12');
  const brokenRule = (plan: Plan) => failure(plan);
  // The weeks of a plan holding `bad` in place of the hike's session; the record stays the hike's
  const withSession = (bad: ActivitySession): Pick<Plan, 'weeks'> => ({
    weeks: addSession(buildPlan(), 2, bad).weeks,
  });

  it('accepts a plan with an activity session and its record', () => {
    expect(() => checkPlan(withActivities(buildPlan(), hike))).not.toThrow();
    const effortful = activity('2026-12-12', { id: '2026-12-12-activity-1', effort: 4 });
    expect(() => checkPlan(withActivities(buildPlan(), hike, effortful))).not.toThrow();
  });

  it('rejects an activity without a record', () => {
    const error = brokenRule(addSession(buildPlan(), 2, hike));
    expect([error.rule, error.message]).toEqual(['activity', expect.stringContaining('no record')]);
  });

  it('rejects a record without a session', () => {
    const error = brokenRule({ ...buildPlan(), adjustments: [activityRecord(hike)] });
    expect([error.rule, error.message]).toEqual([
      'activity',
      expect.stringContaining('no session'),
    ]);
  });

  it('rejects a record that differs from its session', () => {
    const plan = withActivities(buildPlan(), hike);
    const other = { ...activityRecord(hike), minutes: 120 } as PlanRecord;
    expect(brokenRule({ ...plan, adjustments: [other] }).rule).toBe('activity');
  });

  it.each([
    ['9 minutes', { minutes: 9 }],
    ['fractional minutes', { minutes: 20.5 }],
    ['more than a day', { minutes: 1441 }],
    ['an unknown type', { type: 'skydive' as ActivitySession['type'] }],
    ['an effort of 6', { effort: 6 as ActivitySession['effort'] }],
  ] as [string, Partial<ActivitySession>][])('rejects %s', (_name, over) => {
    const bad = activity('2026-12-12', over);
    const error = brokenRule({ ...withActivities(buildPlan(), hike), ...withSession(bad) });
    expect(error.rule).toBe('activity');
    expect(error.message).toContain('invalid');
  });

  it('rejects an invalid record under the records rule', () => {
    const plan = withActivities(buildPlan(), activity('2026-12-12', { minutes: 9 }));
    expect(brokenRule(plan).rule).toBe('records');
  });

  it('rejects an activity with a foreign id', () => {
    const foreign = activity('2026-12-12', { id: 'hike-saturday' });
    const error = brokenRule(withActivities(buildPlan(), foreign));
    expect([error.rule, error.message]).toEqual([
      'activity',
      expect.stringContaining('id the engine did not make'),
    ]);
  });

  it('rejects a third activity on one day', () => {
    const second = activity('2026-12-12', { id: '2026-12-12-activity-1', type: 'swim' });
    const third = activity('2026-12-12', { id: '2026-12-12-activity-2', type: 'yoga' });
    expect(() => checkPlan(withActivities(buildPlan(), hike, second))).not.toThrow();
    expect(brokenRule(withActivities(buildPlan(), hike, second, third)).rule).toBe('activity');
  });

  it('keeps the order of a day: runs, strength, activities', () => {
    const plan = withActivities(
      buildPlan(),
      activity('2026-12-03', { id: '2026-12-03-activity-0' }),
    );
    const sessions = plan.weeks[1]?.sessions.filter((s) => s.date === '2026-12-03');
    expect(sessions?.map((s) => s.kind)).toEqual(['run', 'strength', 'activity']);
    expect(() => checkPlan(plan)).not.toThrow();
    const reversed = mapWeek(plan, 1, (w) => ({ ...w, sessions: [...w.sessions].reverse() }));
    expect(brokenRule(reversed).rule).toBe('dates');
  });

  it('leaves the week volume as it was', () => {
    const before = buildPlan();
    const after = withActivities(before, hike);
    expect(after.weeks.map((w) => w.plannedDurationS)).toEqual(
      before.weeks.map((w) => w.plannedDurationS),
    );
    expect(() => checkPlan(after)).not.toThrow();
  });
});
