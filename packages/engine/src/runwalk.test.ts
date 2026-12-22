import { InvalidRequestError } from './errors.js';
import {
  easyWalkSession,
  runWalkSession,
  runWalkStartIndex,
  runWalkWeeksNeeded,
} from './runwalk.js';
import { RUN_WALK_TABLE } from './tables.js';
import type { Profile, RunSession } from './types.js';

const plainProfile: Profile = { vdotEstimated: false, planBy: 'time' };
const richProfile: Profile = {
  vdotEstimated: false,
  planBy: 'time',
  paces: { easyCeiling: 360, marathon: 330, threshold: 300, interval: 280, repetition: 260 },
  hrZones: [
    { min: 100, max: 120 },
    { min: 120, max: 140 },
    { min: 140, max: 155 },
    { min: 155, max: 170 },
    { min: 170, max: 190 },
  ],
};

function session(
  weekIndex: number,
  over: { longer?: boolean; profile?: Profile } = {},
): RunSession {
  return runWalkSession({
    weekIndex,
    date: '2026-12-01',
    slot: 1,
    longer: over.longer ?? false,
    profile: over.profile ?? plainProfile,
  });
}

describe('runWalkStartIndex', () => {
  it('starts at the first row when the runner cannot say how long they run', () => {
    expect(runWalkStartIndex(undefined)).toBe(0);
  });
  it('starts at the 180 s row for a runner who manages 2 minutes', () => {
    expect(runWalkStartIndex(2)).toBe(3);
  });
  it('starts at the last row when the runner already beats every row', () => {
    expect(runWalkStartIndex(45)).toBe(RUN_WALK_TABLE.length - 1);
  });
});

describe('runWalkWeeksNeeded', () => {
  it('needs two weeks from 10 minutes to 20 minutes', () => {
    expect(runWalkWeeksNeeded(10, 20)).toBe(2);
  });
  it('needs ten weeks from nothing to 30 minutes', () => {
    expect(runWalkWeeksNeeded(undefined, 30)).toBe(10);
  });
  it('needs no weeks when the runner already meets the target', () => {
    expect(runWalkWeeksNeeded(30, 30)).toBe(0);
    expect(runWalkWeeksNeeded(35, 20)).toBe(0);
  });
});

describe('runWalkSession', () => {
  it('builds row 1 as 8 repeats of 60 s run and 90 s walk between 5-minute walks', () => {
    const s = session(0);
    expect(s.templateId).toBe('run-walk');
    expect(s.nameId).toBe('run-walk');
    expect(s.quality).toBe(false);
    expect(s.effort).toBe(2);
    expect(s.id).toBe('2026-12-01-run-1');
    expect(s.why).toEqual([{ code: 'RUN_WALK_WEEK', params: { row: 1 } }]);
    expect(s.warmup).toEqual({
      kind: 'walk',
      goal: { type: 'time', seconds: 300 },
      target: { effort: 1 },
    });
    expect(s.cooldown?.goal).toEqual({ type: 'time', seconds: 300 });
    expect(s.blocks).toEqual([
      {
        repeat: 8,
        steps: [
          { kind: 'run', goal: { type: 'time', seconds: 60 }, target: { effort: 2 } },
          { kind: 'walk', goal: { type: 'time', seconds: 90 }, target: { effort: 1 } },
        ],
      },
    ]);
    expect(s.estimatedDurationS).toBe(600 + 8 * 150);
    expect(s.estimatedDistanceM).toBeUndefined();
  });

  it('never sets paces even when the profile has them', () => {
    const s = session(0, { profile: richProfile });
    const steps = [s.warmup, s.cooldown, ...s.blocks.flatMap((b) => b.steps)];
    for (const step of steps) {
      expect(step?.target.pace).toBeUndefined();
      expect(step?.target.paceCeiling).toBeUndefined();
    }
    expect(s.blocks[0]?.steps[0]?.target.hrZone).toBe(2);
    expect(s.blocks[0]?.steps[1]?.target.hrZone).toBe(1);
  });

  it('adds a tail run block after the intervals when the row has one', () => {
    const s = session(8);
    expect(s.blocks).toHaveLength(2);
    expect(s.blocks[1]).toEqual({
      repeat: 1,
      steps: [{ kind: 'run', goal: { type: 'time', seconds: 600 }, target: { effort: 2 } }],
    });
  });

  it('omits the walk step on the continuous 30-minute row', () => {
    const s = session(9);
    expect(s.blocks).toEqual([
      {
        repeat: 1,
        steps: [{ kind: 'run', goal: { type: 'time', seconds: 1800 }, target: { effort: 2 } }],
      },
    ]);
    expect(s.estimatedDurationS).toBe(600 + 1800);
  });

  it('adds one repeat to the longer session', () => {
    expect(session(0, { longer: true }).blocks[0]?.repeat).toBe(9);
  });

  it('extends the final run by 5 minutes when the longer session has a single repeat', () => {
    const tail = session(8, { longer: true });
    expect(tail.blocks[1]?.steps[0]?.goal).toEqual({ type: 'time', seconds: 900 });
    const continuous = session(9, { longer: true });
    expect(continuous.blocks[0]?.steps[0]?.goal).toEqual({ type: 'time', seconds: 2100 });
  });

  it('rejects a week index outside the table', () => {
    expect(() => session(10)).toThrow(InvalidRequestError);
    expect(() => session(-1)).toThrow(InvalidRequestError);
  });
});

describe('easyWalkSession', () => {
  it('is a 30-minute walk at recovery effort', () => {
    const s = easyWalkSession({ date: '2026-12-01', slot: 1, profile: richProfile });
    expect(s.nameId).toBe('easy-walk');
    expect(s.why).toEqual([
      { code: 'SESSION_PURPOSE', params: { nameId: 'easy-walk', purpose: 'aerobic' } },
    ]);
    expect(s.effort).toBe(1);
    expect(s.estimatedDurationS).toBe(1800);
    expect(s.blocks).toEqual([
      {
        repeat: 1,
        steps: [
          { kind: 'walk', goal: { type: 'time', seconds: 1800 }, target: { effort: 1, hrZone: 1 } },
        ],
      },
    ]);
    expect(s.quality).toBe(false);
  });
});
