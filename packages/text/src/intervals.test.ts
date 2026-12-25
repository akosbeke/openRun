import { generatePlan } from '@plansays/engine';
import type { DistanceUnit, RunSession, Step, WatchMode } from '@plansays/engine';
import { RUNNERS } from '../../engine/src/fixtures/runners.js';
import { intervalsWords } from './intervals.js';
import { LANGUAGES, textFor } from './text.js';

type Known = keyof typeof LANGUAGES;
const languages = Object.keys(LANGUAGES) as Known[];
const MILE = 1609.344;

const step = (
  kind: Step['kind'],
  goal: { metres: number } | { seconds: number },
  target: Step['target'] = { effort: 2 },
): Step => ({
  kind,
  goal: 'metres' in goal ? { type: 'distance', ...goal } : { type: 'time', ...goal },
  target,
});
const EASY = { paceCeiling: 370, effort: 2 } as const;
const PACED = { pace: { fast: 260, slow: 270 }, effort: 5 } as const;

const intervals: RunSession = {
  kind: 'run',
  id: '2026-11-26-run-1',
  date: '2026-11-26',
  templateId: 'intervals-1000',
  nameId: 'intervals-1000',
  purpose: 'vo2max',
  quality: true,
  effort: 5,
  why: [],
  estimatedDurationS: 3000,
  warmup: step('run', { metres: 2000 }, EASY),
  blocks: [
    {
      repeat: 5,
      steps: [step('run', { metres: 1000 }, PACED), step('recover', { seconds: 150 })],
    },
  ],
  cooldown: step('run', { metres: 1500 }, EASY),
};

// Without the warm-up and the cool-down
const only = (...steps: Step[]): RunSession => {
  const { id, date, templateId, nameId, purpose, quality, effort, why, estimatedDurationS } =
    intervals;
  return {
    kind: 'run',
    ...{ id, date, templateId, nameId, purpose, quality, effort, why, estimatedDurationS },
    blocks: [{ repeat: 1, steps }],
  };
};

const words = (
  run: RunSession,
  language: Known = 'en',
  unit: DistanceUnit = 'km',
  mode: WatchMode = 'outdoor',
) => intervalsWords(run, mode, unit, textFor(language));
const stepsOf = (...args: Parameters<typeof words>): string[] =>
  words(...args)
    ?.description.split('\n')
    .slice(2) ?? [];

describe('a run as an intervals.icu workout', () => {
  it('has the name of the run, what it is for, and its steps', () => {
    const text = textFor('en');
    const { nameId, purpose } = intervals;
    const aim = text.reason({ code: 'SESSION_PURPOSE', params: { nameId, purpose } }, 'km');
    expect(words(intervals)).toEqual({
      name: text.runName('intervals-1000'),
      description: [
        aim,
        '',
        '- Warm-up (max 6:10/km) 2km intensity=warmup',
        '',
        '5x',
        '- Run 1km 4:30-4:20/km Pace',
        '- Recover 2m30s intensity=recovery',
        '',
        '- Cool-down (max 6:10/km) 1.5km intensity=cooldown',
      ].join('\n'),
    });
  });

  it('writes the easy limit in the language of the runner', () => {
    expect(stepsOf(intervals, 'hu')[0]).toBe('- Bemelegítés (max. 6:10/km) 2km intensity=warmup');
    expect(stepsOf(intervals, 'de')[0]).toBe('- Einlaufen (max. 6:10/km) 2km intensity=warmup');
  });

  it('writes miles, half miles included, with paces per mile', () => {
    const run = only(
      step('run', { metres: MILE }, PACED),
      step('run', { metres: MILE / 2 }, PACED),
      step('run', { metres: 3 * MILE }, EASY),
    );
    expect(stepsOf(run, 'en', 'mi')).toEqual([
      '- Run 1mi 7:15-6:58/mi Pace',
      '- Run 0.5mi 7:15-6:58/mi Pace',
      '- Run (max 9:55/mi) 3mi',
    ]);
  });

  it('writes other distances in metres, never as "m", which means minutes', () => {
    const run = only(
      step('run', { metres: 400 }),
      step('run', { metres: 1609.344 }),
      step('run', { metres: 1200 }),
      step('run', { metres: 1250 }),
    );
    expect(stepsOf(run)).toEqual(['- Run 400mtr', '- Run 1609mtr', '- Run 1.2km', '- Run 1250mtr']);
    expect(stepsOf(only(step('run', { metres: 400 })), 'en', 'mi')).toEqual(['- Run 400mtr']);
  });

  it('writes times in minutes and seconds', () => {
    const run = only(...[20, 60, 90, 4500].map((seconds) => step('run', { seconds })));
    expect(stepsOf(run)).toEqual(['- Run 20s', '- Run 1m', '- Run 1m30s', '- Run 75m']);
  });

  it('has the treadmill speed in the name and no target', () => {
    const run = only(
      step('run', { metres: 1000 }, { pace: { fast: 310, slow: 320 }, effort: 4 }),
      step('recover', { seconds: 60 }),
    );
    const name = (language: Known) => stepsOf(run, language, 'km', 'treadmill')[0];
    expect(name('en')).toMatch(/^- Run 11\.\d km\/h 1km$/);
    expect(name('hu')).toMatch(/^- Futás 11,\d km\/h 1km$/);
    expect(name('de')).toMatch(/^- Laufen 11,\d km\/h 1km$/);
    expect(stepsOf(run, 'en', 'km', 'treadmill')[1]).toBe('- Walk 1m intensity=recovery');
  });

  it('does not call a walk a recovery when the block has no run', () => {
    expect(stepsOf(only(step('walk', { seconds: 1200 })))).toEqual(['- Walk 20m']);
    expect(stepsOf(only(step('run', { seconds: 60 }), step('walk', { seconds: 90 })))).toEqual([
      '- Run 1m',
      '- Walk 1m30s intensity=recovery',
    ]);
  });

  it('is nothing for a run with an open step, which has no length to send', () => {
    const open: Step = { kind: 'run', goal: { type: 'open' }, target: { effort: 2 } };
    expect(words(only(open))).toBeUndefined();
    expect(words({ ...intervals, cooldown: open })).toBeUndefined();
  });
});

// Runs that differ in more than their day
function distinctRuns(unit: DistanceUnit): RunSession[] {
  const runs = Object.values(RUNNERS)
    .flatMap((request) => generatePlan({ ...request, unit }).weeks)
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run');
  const key = (r: RunSession) =>
    JSON.stringify([r.nameId, r.purpose, r.warmup, r.blocks, r.cooldown]);
  return [...new Map(runs.map((r) => [key(r), r])).values()];
}

const STEP =
  /^- (?<name>.+?) (?<length>[\d.]+(km|mtr|mi)|(\d+m)?(\d+s)?)( (?<slow>\d+:\d\d)-(?<fast>\d+:\d\d)\/(km|mi) Pace)?( intensity=(?<mark>warmup|recovery|cooldown))?$/;

// The length as intervals.icu reads it, in metres or seconds
function lengthRead(length: string): number {
  const metres = /^([\d.]+)(km|mtr|mi)$/.exec(length);
  if (metres) return Number(metres[1]) * { km: 1000, mtr: 1, mi: MILE }[metres[2] as 'km'];
  const [, minutes = 0, seconds = 0] = /^(?:(\d+)m)?(?:(\d+)s)?$/.exec(length) ?? [];
  return Number(minutes) * 60 + Number(seconds);
}

const secondsOf = (clock: string): number => {
  const [minutes, seconds] = clock.split(':').map(Number) as [number, number];
  return minutes * 60 + seconds;
};

function expectStep(line: string, step: Step, unit: DistanceUnit, mode: WatchMode): void {
  const read = STEP.exec(line)?.groups;
  if (!read) throw new Error(`Not a step: ${line}`);
  const { goal, target } = step;
  const planned = goal.type === 'distance' ? goal.metres : goal.type === 'time' ? goal.seconds : 0;
  expect(Math.abs(lengthRead(read['length'] ?? '') - planned), line).toBeLessThanOrEqual(0.5);
  expect(read['length'], line).toMatch(goal.type === 'time' ? /[ms]$/ : /(km|mtr|mi)$/);
  if (mode === 'outdoor' && target.pace) {
    const per = unit === 'mi' ? MILE / 1000 : 1;
    const { slow, fast } = read as { slow: string; fast: string };
    expect(Math.abs(secondsOf(slow) - target.pace.slow * per), line).toBeLessThanOrEqual(0.51);
    expect(Math.abs(secondsOf(fast) - target.pace.fast * per), line).toBeLessThanOrEqual(0.51);
  } else expect(read['slow'], line).toBeUndefined();
  // intervals.icu cuts a pace out of a name unless it is in brackets
  expect((read['name'] ?? '').replace(/\(.*?\)/g, '')).not.toMatch(/\d:\d/);
}

describe.each(['km', 'mi'] as const)('every run of a plan in %s', (planUnit) => {
  const runs = distinctRuns(planUnit);

  it.each(languages)('is read by intervals.icu as planned, in %s', (language) => {
    expect(runs.length).toBeGreaterThan(50);
    for (const run of runs) {
      const single = (step: Step | undefined) => (step ? [{ repeat: 1, steps: [step] }] : []);
      const blocks = [...single(run.warmup), ...run.blocks, ...single(run.cooldown)];
      for (const unit of ['km', 'mi'] as const) {
        for (const mode of ['outdoor', 'treadmill'] as const) {
          const { description } = words(run, language, unit, mode) as { description: string };
          const [note = '', empty, ...lines] = description.split('\n');
          // A line that starts with a dash is a step, and one that ends in "3x" a repeat
          expect(note).toMatch(/^[\p{L}\d].*\.$/u);
          expect(note.length).toBeLessThan(512);
          expect(empty).toBe('');
          const repeats = lines.filter((l) => /^\d+x$/.test(l));
          expect(repeats).toEqual(blocks.filter((b) => b.repeat > 1).map((b) => `${b.repeat}x`));
          const steps = lines.filter((l) => l !== '' && !repeats.includes(l));
          const planned = blocks.flatMap((b) => b.steps);
          expect(steps).toHaveLength(planned.length);
          planned.forEach((step, i) => expectStep(steps[i] ?? '', step, unit, mode));
        }
      }
    }
  });
});
