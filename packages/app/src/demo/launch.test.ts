import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plannedId } from '@plansays/engine';
import type { DistanceUnit, IsoDate } from '@plansays/engine';
import { rebuildNext } from '@plansays/training';
import { addDays, sessionsOn } from '../lib/dates';
import { launchDemo, ownPlan, requestFrom, stored, storedWith } from '../test/demo';
import { RACE_PLAN_ID, buildExample } from './example';

// Runs while the example is built, as another tab can
const meanwhile = vi.hoisted(() => ({ run: (): void => undefined }));
vi.mock('./example', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./example')>();
  const build: typeof actual.buildExample = (options) => {
    const example = actual.buildExample(options);
    meanwhile.run();
    return example;
  };
  return { ...actual, buildExample: build };
});

// A run of the example that the app can't read
const simulated = vi.hoisted(() => ({ broken: false }));
vi.mock('./simulateRun', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./simulateRun')>();
  const simulateRun: typeof actual.simulateRun = (session, options) => {
    const made = actual.simulateRun(session, options);
    return simulated.broken ? { ...made, run: { ...made.run, distanceM: NaN } } : made;
  };
  return { ...actual, simulateRun };
});

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
const AFTER_RACE = addDays(TODAY, 35);
const AFTER_RECOVERY = addDays(AFTER_RACE, 60);
const MARKER = 'plansays-demo';
const FORMAT = 'plansays.format';
const DRAFT = 'plansays.setupDraft';
const DRAFT_VALUE = JSON.stringify({ v: 1, mode: 'first', kind: 'base' });

type Tab = Awaited<ReturnType<typeof launchDemo>>;

const marker = () => JSON.parse(localStorage.getItem(MARKER) ?? 'null') as Record<string, unknown>;

function chainOf(tab: Tab, today: IsoDate) {
  const { chain } = tab.load(today).doc;
  if (!chain) throw new Error('No plan');
  return chain;
}

function runToday(tab: Tab): string {
  const run = sessionsOn(chainOf(tab, TODAY).current.plan, TODAY).find((s) => s.kind === 'run');
  if (!run) throw new Error('No run today');
  return run.id;
}

const setTime = (plannedId: string, time?: string) =>
  ({
    op: 'setStartTime',
    args: { planId: RACE_PLAN_ID, plannedId, ...(time !== undefined && { time }) },
  }) as const;

// A session that the example gives a start time
function timedSession(tab: Tab): string {
  const { startTimes = {} } = tab.load(TODAY).doc;
  const timed = chainOf(tab, TODAY)
    .current.plan.weeks.flatMap((w) => w.sessions)
    .find((s) => plannedId(s) in startTimes);
  if (!timed) throw new Error('No session with a start time');
  return plannedId(timed);
}

const logDone = (sessionId: string, date: IsoDate) =>
  ({ op: 'logSession', args: { entry: { sessionId, date, status: 'done' } } }) as const;

// As the choice on the run page is stored, outside the training
const setTreadmill = (tab: Tab, ids: string[]) =>
  tab.writeStorage.setItem('plansays.watch.indoor', JSON.stringify(ids));

const race = (tab: Tab, today: IsoDate) => {
  const { doc } = tab.load(today);
  const past = doc.pastPlans.find((p) => p.id === RACE_PLAN_ID)?.plan;
  return doc.chain?.currentId === RACE_PLAN_ID ? doc.chain.current.plan : past;
};

// Expects the example as made on a day, and nothing of an earlier one
function expectExampleOf(tab: Tab, today: IsoDate, unit: DistanceUnit = 'km') {
  const { doc, tracks } = buildExample({ today, unit });
  if (!doc.chain) throw new Error('No plan');
  // The app builds the follower again at every launch
  const chain = rebuildNext(doc.chain, unit);
  expect(tab.load(today).doc).toEqual({ ...doc, chain });
  expect(storedWith('plansays.track.').sort()).toEqual(
    [...tracks.keys()].map((id) => `plansays.track.${id}`).sort(),
  );
  expect(marker()).toMatchObject({ day: today, fingerprint: tab.exampleFingerprint(doc) });
}

beforeEach(() => {
  meanwhile.run = () => undefined;
  simulated.broken = false;
  vi.stubGlobal('localStorage', new Storage());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a first visit', () => {
  it('makes the example, which loads with nothing dropped or repaired', async () => {
    const tab = await launchDemo(TODAY);
    expect(tab.load(TODAY)).toMatchObject({
      invalid: false,
      fitnessWritable: true,
      fitnessStored: true,
      fitnessRebuilt: false,
      archiveReadable: true,
      activitiesReadable: true,
      runsDropped: 0,
      runsReadable: true,
      startTimesReadable: true,
    });
    expectExampleOf(tab, TODAY);
    expect(marker()).toEqual({
      day: TODAY,
      build: 'build-1',
      fingerprint: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    // Capacitor warns when a fresh launch registers its plugins again
    const warnings = vi.mocked(console.warn).mock.calls.map(([warning]) => String(warning));
    expect(warnings.filter((w) => !w.startsWith('Capacitor plugin'))).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ['of the region', 'en-US', undefined, 'mi'],
    ['chosen earlier', 'en-US', 'km', 'km'],
  ] as const)('is in the unit %s', async (_, language, chosen, unit) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
    if (chosen) localStorage.setItem('plansays.unit', chosen);
    expectExampleOf(await launchDemo(TODAY), TODAY, unit);
  });

  it('leaves training alone that is there without a marker', async () => {
    const first = await launchDemo(TODAY);
    first.change(TODAY, ownPlan(TODAY));
    localStorage.removeItem(MARKER);
    const before = stored();
    await launchDemo(TOMORROW, 'build-2');
    expect(stored()).toEqual(before);
  });

  it('leaves training alone that another tab saved while the example was built', async () => {
    meanwhile.run = () => localStorage.setItem('plansays.plan', 'of the other tab');
    await launchDemo(TODAY);
    expect(stored()).toEqual({ [FORMAT]: '7', 'plansays.plan': 'of the other tab' });
  });
});

describe('a return to an untouched example', () => {
  it('writes nothing on the same day and build', async () => {
    await launchDemo(TODAY);
    const before = stored();
    meanwhile.run = () => {
      throw new Error('built again');
    };
    await launchDemo(TODAY);
    expect(stored()).toEqual(before);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('makes it again on another day', async () => {
    await launchDemo(TODAY);
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW);
  });

  it('makes it again for another build', async () => {
    await launchDemo(TODAY);
    localStorage.setItem('plansays.fitness', '[]');
    const tab = await launchDemo(TODAY, 'build-2');
    expectExampleOf(tab, TODAY);
    expect(marker()).toMatchObject({ build: 'build-2' });
  });

  it('makes it again after its race has passed and the plan has moved on', async () => {
    const first = await launchDemo(TODAY);
    first.change(AFTER_RACE, { op: 'advance', args: {} });
    expect(chainOf(first, AFTER_RACE).currentId).not.toBe(RACE_PLAN_ID);
    first.change(AFTER_RECOVERY, { op: 'advance', args: {} });
    expect(chainOf(first, AFTER_RECOVERY).fallback).toBe(true);
    const day = addDays(AFTER_RECOVERY, 1);
    expectExampleOf(await launchDemo(day), day);
  });

  it('keeps the theme, language and unit, which are no changes to it', async () => {
    const first = await launchDemo(TODAY);
    first.change(TODAY, { op: 'setUnit', args: { unit: 'mi' } });
    localStorage.setItem('plansays.theme', 'dark');
    localStorage.setItem('plansays.language', 'hu');
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW, 'mi');
    expect(stored()).toMatchObject({
      'plansays.theme': 'dark',
      'plansays.language': 'hu',
      'plansays.unit': 'mi',
      [FORMAT]: '7',
    });
  });

  it('makes it again when a treadmill choice was taken back', async () => {
    const first = await launchDemo(TODAY);
    setTreadmill(first, [runToday(first)]);
    setTreadmill(first, []);
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW);
  });

  it('keeps an unfinished setup draft', async () => {
    await launchDemo(TODAY);
    localStorage.setItem(DRAFT, DRAFT_VALUE);
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW);
    expect(localStorage.getItem(DRAFT)).toBe(DRAFT_VALUE);
  });

  it('keeps the note hidden', async () => {
    const first = await launchDemo(TODAY);
    first.hideNote();
    const next = await launchDemo(TOMORROW);
    expectExampleOf(next, TOMORROW);
    expect(next.isNoteHidden()).toBe(true);
  });

  it('leaves it alone when another tab changed it while the new one was built', async () => {
    const first = await launchDemo(TODAY);
    const today = runToday(first);
    let changed = {};
    meanwhile.run = () => {
      first.change(TODAY, logDone(today, TODAY));
      changed = stored();
    };
    await launchDemo(TOMORROW);
    expect(changed).not.toEqual({});
    expect(stored()).toEqual(changed);
  });
});

describe('an example the visitor changed', () => {
  const changes: [string, (tab: Tab) => void][] = [
    ['a logged run', (tab) => tab.change(TODAY, logDone(runToday(tab), TODAY))],
    [
      'a moved session',
      (tab) =>
        tab.change(TODAY, {
          op: 'moveSession',
          args: { sessionId: runToday(tab), toDate: TOMORROW },
          entry: {
            id: 'moved',
            note: { kind: 'movedToRunDay', session: 'easy', fromDate: TODAY, toDate: TOMORROW },
          },
        }),
    ],
    [
      'changed zones',
      (tab) => tab.change(TODAY, { op: 'setHr', args: { setting: { maxHr: 180 } } }),
    ],
    ['a run set to the treadmill', (tab) => setTreadmill(tab, [runToday(tab)])],
    ['a start time', (tab) => tab.change(TODAY, setTime(runToday(tab), '18:00'))],
    ['another start time', (tab) => tab.change(TODAY, setTime(timedSession(tab), '12:15'))],
    ['a start time removed', (tab) => tab.change(TODAY, setTime(timedSession(tab)))],
    [
      'a lined-up plan',
      (tab) =>
        tab.change(TODAY, { op: 'lineUp', args: { request: requestFrom(addDays(TODAY, 70)) } }),
    ],
    [
      'a deleted activity',
      (tab) => {
        const ids = tab
          .load(TODAY)
          .doc.activities.slice(0, 1)
          .map((a) => a.id);
        tab.change(TODAY, { op: 'deleteActivities', args: { ids } });
      },
    ],
    [
      'an unlinked run',
      (tab) => {
        const runId = race(tab, TODAY)?.log?.find((l) => l.runId)?.runId;
        if (!runId) throw new Error('No linked run');
        tab.change(TODAY, { op: 'unlinkRun', args: { runId } });
      },
    ],
    [
      'a race result given in the recovery',
      (tab) =>
        tab.change(
          AFTER_RACE,
          { op: 'advance', args: {} },
          {
            op: 'setRaceResult',
            args: { result: { distanceM: 10000, timeS: 3000, date: raceDay(tab) } },
          },
        ),
    ],
    ['their own plan', (tab) => tab.change(TODAY, ownPlan(TODAY))],
    [
      'their own plan once the race has passed',
      (tab) => tab.change(AFTER_RECOVERY, { op: 'advance', args: {} }, ownPlan(AFTER_RECOVERY)),
    ],
    [
      'a run logged in the plan after the race',
      (tab) => {
        tab.change(AFTER_RECOVERY, { op: 'advance', args: {} });
        const run = chainOf(tab, AFTER_RECOVERY)
          .current.plan.weeks.flatMap((w) => w.sessions)
          .find((s) => s.kind === 'run' && s.date <= AFTER_RECOVERY);
        if (!run) throw new Error('No run');
        tab.change(AFTER_RECOVERY, logDone(run.id, run.date));
      },
    ],
  ];

  function raceDay(tab: Tab): IsoDate {
    const request = race(tab, TODAY)?.request;
    if (request?.kind !== 'race') throw new Error('No race');
    return request.race.date;
  }

  it.each(changes)('is kept with %s', async (_, change) => {
    change(await launchDemo(TODAY));
    const before = stored();
    await launchDemo(addDays(AFTER_RECOVERY, 1), 'build-2');
    expect(stored()).toEqual(before);
  });

  it('stays empty after Delete all data', async () => {
    await launchDemo(TODAY);
    const { runWipe } = await import('../lib/wipe/run');
    expect(await runWipe()).toBe('deleted');
    await launchDemo(TOMORROW, 'build-2');
    expect(Object.keys(stored()).sort()).toEqual([MARKER, FORMAT].sort());
  });

  it('stays empty after starting an own plan, and is made again after a reset', async () => {
    const first = await launchDemo(TODAY);
    await first.startOwnPlan('example', { restart: vi.fn() });
    const second = await launchDemo(TOMORROW, 'build-2');
    expect(second.load(TOMORROW).doc.chain).toBeUndefined();
    await second.resetExample('noPlan', { restart: vi.fn() });
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW);
  });
});

describe('an unreadable marker', () => {
  it.each(['nonsense', 'null', '[]', '{}', '{"day":"2026-12-23","build":"build-1"}'])(
    'never leads to replacing or making anything: %s',
    async (value) => {
      await launchDemo(TODAY);
      localStorage.setItem(MARKER, value);
      const before = stored();
      await launchDemo(TOMORROW, 'build-2');
      expect(stored()).toEqual(before);

      localStorage.clear();
      localStorage.setItem(MARKER, value);
      await launchDemo(TOMORROW, 'build-2');
      expect(stored()).toEqual({ [FORMAT]: '7', [MARKER]: value });
    },
  );
});

describe('storage that refuses the example', () => {
  const refuse = (prefix: string) => {
    const setItem = localStorage.setItem.bind(localStorage);
    return vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key.startsWith(prefix)) throw new DOMException('full', 'QuotaExceededError');
      setItem(key, value);
    });
  };
  // The first track that is refused leaves the ones before it
  const someTrack = () =>
    `plansays.track.${[...buildExample({ today: TOMORROW, unit: 'km' }).tracks.keys()][9]}`;

  it.each([
    ['a track', someTrack, 'the example was not saved'],
    ['the run list', () => 'plansays.runSummaries', 'the example was not saved'],
    ['the plan', () => 'plansays.plan', 'the example was not saved'],
    ['the fitness log', () => 'plansays.fitness', 'the example was not saved'],
    ['the marker', () => MARKER, 'the marker was not saved'],
  ])('leaves nothing half-written without room for %s', async (_, key, reason) => {
    const kept = { [FORMAT]: '7', 'plansays.theme': 'dark', [DRAFT]: DRAFT_VALUE };
    for (const [name, value] of Object.entries(kept)) localStorage.setItem(name, value);

    let full = refuse(key());
    await launchDemo(TOMORROW);
    expect(stored()).toEqual(kept);
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [`Could not make the demo example: ${reason}`],
    ]);
    full.mockRestore();

    // Nor when it replaces an earlier example; the next launch with room makes it
    await launchDemo(TODAY);
    full = refuse(key());
    const tab = await launchDemo(TOMORROW);
    expect(stored()).toEqual({ ...kept, 'plansays.unit': 'km' });
    expect(tab.load(TOMORROW).doc.chain).toBeUndefined();
    full.mockRestore();
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW);
  });

  it('opens the app when storage is denied', async () => {
    const deny = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: deny, setItem: deny, removeItem: deny });
    const tab = await launchDemo(TODAY);
    expect(tab.load(TODAY).doc.chain).toBeUndefined();
  });

  it('changes nothing, then or later, while the format could not be saved', async () => {
    await launchDemo(TODAY);
    localStorage.removeItem(FORMAT);
    const before = stored();
    const full = refuse(FORMAT);
    const tab = await launchDemo(TOMORROW);
    expect(stored()).toEqual(before);
    full.mockRestore();
    expect(await tab.retryStoredFormat()).toBe('saved');
    expect(stored()).toEqual({ ...before, [FORMAT]: '7' });
  });

  it('leaves the earlier example when the new one cannot be built', async () => {
    await launchDemo(TODAY);
    const before = stored();
    meanwhile.run = () => {
      throw new Error('a fault');
    };
    await launchDemo(TOMORROW);
    expect(stored()).toEqual(before);
    expect(console.error).toHaveBeenCalledOnce();
  });

  it('says which step of the example failed', async () => {
    simulated.broken = true;
    await launchDemo(TODAY);
    expect(stored()).toEqual({ [FORMAT]: '7' });
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [
        expect.stringMatching(
          /^Could not make the demo example: the run of \d{4}-\d\d-\d\d was not imported cleanly$/,
        ),
      ],
    ]);
  });
});
