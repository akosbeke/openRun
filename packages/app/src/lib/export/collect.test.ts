import { checkRunRecord, followOn, generatePlan, summarize } from '@plansays/engine';
import type { ActivityRecord, FitnessEntry, IsoDate } from '@plansays/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import runJson from '../../test/fixtures/run.json';
import { fixturePlans, raceChain, withRunLoggedFrom } from '../../test/plans';
import { ACTIVITIES_KEY, saveActivities } from '../activityStore';
import { ARCHIVE_KEY, archiveKey, archivePlan } from '../archiveStore';
import { newChainState, newPlanState, recordChange } from '@plansays/training';
import type { ArchivedPlan, ChainState } from '@plansays/training';
import { FITNESS_KEY, saveFitnessLog } from '../fitnessLog';
import { HR_KEY } from '../hrSetting';
import { PLAN_KEY, newId, saveChain } from '../planStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { LANGUAGE_KEY } from '../language';
import { START_TIMES_KEY } from '../startTimeStore';
import { THEME_KEY } from '../theme';
import { UNIT_KEY } from '../unit';
import { collectExport, hasOtherData } from './collect';

const today = '2026-12-16' as IsoDate;

const memoryStorage = (loaded = true) => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
    removeItem: (k: string) => void data.delete(k),
    loaded: () => loaded,
  };
};
type Storage = ReturnType<typeof memoryStorage>;

const plan = fixturePlans.benchmark;
const run = summarize(checkRunRecord(runJson));
const entry = (id: string): ArchivedPlan => ({
  id,
  plan: fixturePlans.baseOpenEnded,
  history: [],
  outcome: 'completed',
  archivedAt: '2026-12-10T07:00:00.000Z',
});
const hike: ActivityRecord = {
  id: 'act-1',
  source: { bundleId: 'com.apple.health.test' },
  start: '2026-12-13T08:00:00.000Z',
  end: '2026-12-13T10:00:00.000Z',
  date: '2026-12-13' as IsoDate,
  type: 'hike',
  durationS: 7200,
};
const fitness: FitnessEntry[] = [
  { date: '2026-12-01' as IsoDate, vdot: 50, cause: { kind: 'plan', planKind: 'race' } },
];

const withHistory = (): ChainState => {
  const state = recordChange(
    newPlanState(plan),
    plan,
    { id: 'change-1', note: { kind: 'easeBackIn' } },
    '2026-12-10T00:00:00.000Z',
  );
  return { ...newChainState(plan, newId(new Date())), current: state };
};

type Doc = {
  history: { id: string; before: unknown }[];
  plan: unknown;
  next: { plan: unknown };
  lined: unknown;
  raceResult: unknown;
  raceId: unknown;
};

const badLog = (plan: object) => ({ ...plan, log: [{ status: 'bogus' }] });
const badHistory = (doc: Doc, plan: object) =>
  (doc.history = doc.history.map((h) => ({ ...h, before: badLog(plan) })));

// Edits the stored plan document
const edit = (storage: Storage, change: (doc: Doc) => void) => {
  const doc = JSON.parse(storage.data.get(PLAN_KEY) ?? '') as Doc;
  change(doc);
  storage.data.set(PLAN_KEY, JSON.stringify(doc));
};

const editArchived = (storage: Storage, id: string, change: (doc: Doc) => void) => {
  const doc = JSON.parse(storage.data.get(archiveKey(id)) ?? '') as Doc;
  change(doc);
  storage.data.set(archiveKey(id), JSON.stringify(doc));
};

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('collectExport', () => {
  it('collects plans, runs, fitness and settings', () => {
    const storage = memoryStorage();
    const chain = withHistory();
    saveChain(storage, chain);
    archivePlan(storage, entry('a'));
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([run]));
    saveActivities(storage, [hike]);
    saveFitnessLog(storage, fitness);
    storage.data.set(UNIT_KEY, 'mi');
    storage.data.set(THEME_KEY, 'dark');
    storage.data.set(LANGUAGE_KEY, 'hu');
    storage.data.set(HR_KEY, JSON.stringify({ maxHr: 190 }));
    storage.data.set(START_TIMES_KEY, '{"2026-12-16-run-1":"18:00"}');
    const snapshot = collectExport(storage, today);
    expect(snapshot).toEqual({
      settings: { unit: 'mi', theme: 'dark', language: 'hu', heartRate: { maxHr: 190 } },
      training: {
        id: chain.currentId,
        plan,
        history: chain.current.history,
        fallback: false,
        goalDismissed: false,
      },
      pastPlans: [entry('a')],
      fitness,
      startTimes: { '2026-12-16-run-1': '18:00' },
      runs: [run],
      activities: [hike],
      missing: [],
    });
  });

  it('has the chosen language, null for that of the device, and none that it cannot read', () => {
    const storage = memoryStorage();
    expect(collectExport(storage, today).settings.language).toBeNull();
    storage.data.set(LANGUAGE_KEY, 'hu');
    expect(collectExport(storage, today).settings.language).toBe('hu');
    storage.data.set(LANGUAGE_KEY, 'fr');
    expect(collectExport(storage, today).settings).not.toHaveProperty('language');
  });

  it('writes nothing while collecting', () => {
    const storage = memoryStorage();
    saveChain(storage, withHistory());
    saveFitnessLog(storage, fitness);
    storage.data.set(PLAN_KEY, '{');
    storage.data.set(FITNESS_KEY, 'nope');
    const before = new Map(storage.data);
    collectExport(storage, today);
    expect(storage.data).toEqual(before);
  });

  it('exports an ended base plan whole, with its end', () => {
    const storage = memoryStorage();
    const end = fixturePlans.baseOpenEnded.weeks[2]?.startDate as IsoDate;
    archivePlan(storage, { ...entry('a'), end });
    const [past] = collectExport(storage, today).pastPlans;
    expect(past?.end).toBe(end);
    expect(past?.plan.weeks).toHaveLength(fixturePlans.baseOpenEnded.weeks.length);
  });

  it('exports a recovery with the race result, the race plan id and a lined-up next plan', () => {
    const storage = memoryStorage();
    const { recovery } = raceChain();
    const next = generatePlan(followOn(recovery));
    const raceResult = { distanceM: 10000, timeS: 3000, date: '2027-03-14' as IsoDate };
    saveChain(storage, {
      ...newChainState(recovery, newId(new Date())),
      currentId: 'recovery-1',
      next: { id: 'next-1', plan: next, lined: true },
      lined: next.request,
      raceResult,
      raceId: 'race-1',
    });
    const snapshot = collectExport(storage, today);
    expect(snapshot.missing).toEqual([]);
    expect(snapshot.training).toStrictEqual({
      id: 'recovery-1',
      plan: recovery,
      history: [],
      fallback: false,
      goalDismissed: false,
      next: { id: 'next-1', plan: next, linedUp: true },
      linedUp: next.request,
      raceResult,
      racePlanId: 'race-1',
    });
  });

  it('has no start times when none are stored, and names those it cannot read', () => {
    const storage = memoryStorage();
    expect(collectExport(storage, today)).not.toHaveProperty('startTimes');
    for (const text of ['{', 'null', '[]', '{"x":"18:00"}', '{"2026-12-16-run-1":"25:00"}']) {
      storage.data.set(START_TIMES_KEY, text);
      const snapshot = collectExport(storage, today);
      expect(snapshot.missing, text).toEqual([{ kind: 'startTimes' }]);
      expect(snapshot).not.toHaveProperty('startTimes');
    }
  });

  it('gives null training and names the plan when it is unreadable', () => {
    const storage = memoryStorage();
    storage.data.set(PLAN_KEY, '{');
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([run]));
    const snapshot = collectExport(storage, today);
    expect(snapshot.training).toBeNull();
    expect(snapshot.missing).toEqual([{ kind: 'plan' }]);
    expect(snapshot.runs).toEqual([run]);
  });

  it('has null training and nothing missing when no plan is stored', () => {
    const snapshot = collectExport(memoryStorage(), today);
    expect(snapshot.training).toBeNull();
    expect(snapshot.missing).toEqual([]);
    expect(snapshot.settings).toEqual({
      unit: null,
      theme: 'system',
      language: null,
      heartRate: {},
    });
  });

  it.each([
    [
      { kind: 'history', count: 1 },
      (s: Storage) => {
        saveChain(s, withHistory());
        edit(s, (d) => (d.history = d.history.map((h) => ({ ...h, before: 'x' }))));
      },
    ],
    [
      { kind: 'log', count: 1 },
      (s: Storage) => {
        const logged = withRunLoggedFrom(plan, plan.request.startDate);
        saveChain(s, { ...newChainState(logged, newId(new Date())) });
        edit(s, (d) => (d.plan = badLog(logged)));
      },
    ],
    [
      { kind: 'nextPlan' },
      (s: Storage) => {
        saveChain(s, {
          ...newChainState(plan, newId(new Date())),
          next: { plan, lined: false, id: 'n' },
        });
        edit(s, (d) => (d.next.plan = 'x'));
      },
    ],
    [
      { kind: 'pastPlan', id: 'x' },
      (s: Storage) => {
        archivePlan(s, entry('x'));
        s.data.set(archiveKey('x'), '{');
      },
    ],
    [
      { kind: 'log', count: 1 },
      (s: Storage) => {
        const { race, recovery } = raceChain();
        const next = withRunLoggedFrom(recovery, recovery.request.startDate);
        saveChain(s, {
          ...newChainState(race, newId(new Date())),
          next: { plan: next, lined: false, id: 'n' },
        });
        edit(s, (d) => (d.next.plan = badLog(next)));
      },
    ],
    [
      { kind: 'log', count: 1 },
      (s: Storage) => {
        const logged = withRunLoggedFrom(plan, plan.request.startDate);
        const state = recordChange(
          newPlanState(logged),
          plan,
          { id: 'change-1', note: { kind: 'easeBackIn' } },
          '2026-12-10T00:00:00.000Z',
        );
        saveChain(s, { ...newChainState(plan, newId(new Date())), current: state });
        edit(s, (d) => badHistory(d, logged));
      },
    ],
    [
      { kind: 'log', id: 'x', count: 1 },
      (s: Storage) => {
        const logged = withRunLoggedFrom(plan, plan.request.startDate);
        archivePlan(s, { ...entry('x'), plan: logged });
        editArchived(s, 'x', (d) => (d.plan = badLog(logged)));
      },
    ],
    [
      { kind: 'log', id: 'x', count: 1 },
      (s: Storage) => {
        const logged = withRunLoggedFrom(plan, plan.request.startDate);
        const kept = {
          id: 'h',
          note: { kind: 'easeBackIn' as const },
          appliedAt: '2026-12-01T00:00:00.000Z',
          before: logged,
        };
        archivePlan(s, { ...entry('x'), history: [kept] });
        editArchived(s, 'x', (d) => badHistory(d, logged));
      },
    ],
    [
      { kind: 'history', id: 'x', count: 1 },
      (s: Storage) => {
        const kept = {
          id: 'h',
          note: { kind: 'easeBackIn' as const },
          appliedAt: '2026-12-01T00:00:00.000Z',
          before: plan,
        };
        archivePlan(s, { ...entry('x'), history: [kept] });
        editArchived(s, 'x', (d) => (d.history = d.history.map((h) => ({ ...h, before: 'x' }))));
      },
    ],
    [
      { kind: 'raceResult', id: 'x' },
      (s: Storage) => {
        const result = { distanceM: 10000, timeS: 3000, date: '2026-12-09' };
        archivePlan(s, { ...entry('x'), raceResult: result });
      },
    ],
    [
      { kind: 'racePlanId' },
      (s: Storage) => {
        saveChain(s, newChainState(raceChain().recovery, newId(new Date())));
        edit(s, (d) => (d.raceId = 7));
      },
    ],
    [{ kind: 'unit' }, (s: Storage) => s.data.set(UNIT_KEY, 'furlong')],
    [{ kind: 'theme' }, (s: Storage) => s.data.set(THEME_KEY, 'sepia')],
    [{ kind: 'language' }, (s: Storage) => s.data.set(LANGUAGE_KEY, 'fr')],
    [{ kind: 'pastPlans' }, (s: Storage) => s.data.set(ARCHIVE_KEY, '{')],
    [{ kind: 'fitness' }, (s: Storage) => s.data.set(FITNESS_KEY, '{')],
    [{ kind: 'heartRate' }, (s: Storage) => s.data.set(HR_KEY, '{')],
    [{ kind: 'runs' }, (s: Storage) => s.data.set(RUN_SUMMARIES_KEY, '{}')],
    [
      { kind: 'run', count: 1 },
      (s: Storage) => s.data.set(RUN_SUMMARIES_KEY, JSON.stringify([run, { id: 'bad' }])),
    ],
  ])('names each part that could not be read: %j', (missing, fill) => {
    const storage = memoryStorage();
    fill(storage);
    expect(collectExport(storage, today).missing).toEqual([missing]);
  });

  it('names the stored files when they did not all load', () => {
    expect(collectExport(memoryStorage(false), today).missing).toEqual([{ kind: 'storedFiles' }]);
  });

  it('names a lined-up request and a race result that could not be read', () => {
    const storage = memoryStorage();
    saveChain(storage, newChainState(plan, newId(new Date())));
    edit(storage, (d) => {
      d.lined = { kind: 'bogus' };
      d.raceResult = 'x';
    });
    expect(collectExport(storage, today).missing).toEqual([
      { kind: 'linedUp' },
      { kind: 'raceResult' },
    ]);
  });
});

describe('collectExport: activities', () => {
  it('lists an unreadable activities key as missing activities', () => {
    const storage = memoryStorage();
    storage.data.set(ACTIVITIES_KEY, '{ nope');
    const snapshot = collectExport(storage, today);
    expect(snapshot.activities).toEqual([]);
    expect(snapshot.missing).toEqual([{ kind: 'activities' }]);
  });

  it('counts activities that cannot be read as missing activity', () => {
    const storage = memoryStorage();
    storage.data.set(ACTIVITIES_KEY, JSON.stringify([hike, { id: 'bad' }, 7]));
    const snapshot = collectExport(storage, today);
    expect(snapshot.activities).toEqual([hike]);
    expect(snapshot.missing).toEqual([{ kind: 'activity', count: 2 }]);
  });
});

describe('hasOtherData', () => {
  it('is false for a plan alone and true with a run', () => {
    const storage = memoryStorage();
    saveChain(storage, newChainState(plan, newId(new Date())));
    expect(hasOtherData(collectExport(storage, today))).toBe(false);
    storage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([run]));
    expect(hasOtherData(collectExport(storage, today))).toBe(true);
  });

  it('counts a file with only activities as data', () => {
    const storage = memoryStorage();
    saveChain(storage, newChainState(plan, newId(new Date())));
    saveActivities(storage, [hike]);
    expect(hasOtherData(collectExport(storage, today))).toBe(true);
  });
});
