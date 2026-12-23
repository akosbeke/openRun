import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DistanceUnit, IsoDate } from '@openrun/engine';
import { rebuildNext } from '@openrun/training';
import { addDays, sessionsOn } from '../lib/dates';
import { launchDemo, requestFrom, stored, storedWith } from '../test/demo';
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

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
const AFTER_RACE = addDays(TODAY, 35);
const MARKER = 'openrun-demo';
const FORMAT = 'openrun.format';
const DRAFT = 'openrun.setupDraft';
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

// As the choice on the run page is stored, outside the training
const setTreadmill = (tab: Tab, ids: string[]) =>
  tab.writeStorage.setItem('openrun.watch.indoor', JSON.stringify(ids));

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
  expect(storedWith('openrun.track.').sort()).toEqual(
    [...tracks.keys()].map((id) => `openrun.track.${id}`).sort(),
  );
  expect(marker()).toMatchObject({ day: today, fingerprint: tab.exampleFingerprint(doc) });
}

beforeEach(() => {
  meanwhile.run = () => undefined;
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
      runsDropped: 0,
      runsReadable: true,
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
    if (chosen) localStorage.setItem('openrun.unit', chosen);
    expectExampleOf(await launchDemo(TODAY), TODAY, unit);
  });

  it('leaves training alone that is there without a marker', async () => {
    const first = await launchDemo(TODAY);
    first.change(TODAY, {
      op: 'startPlan',
      args: { id: 'own', unit: 'km', request: requestFrom(TODAY) },
    });
    localStorage.removeItem(MARKER);
    const before = stored();
    await launchDemo(TOMORROW, 'build-2');
    expect(stored()).toEqual(before);
  });

  it('leaves training alone that another tab saved while the example was built', async () => {
    meanwhile.run = () => localStorage.setItem('openrun.plan', 'of the other tab');
    await launchDemo(TODAY);
    expect(stored()).toEqual({ [FORMAT]: '5', 'openrun.plan': 'of the other tab' });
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
    localStorage.setItem('openrun.fitness', '[]');
    const tab = await launchDemo(TODAY, 'build-2');
    expectExampleOf(tab, TODAY);
    expect(marker()).toMatchObject({ build: 'build-2' });
  });

  it('makes it again after its race has passed and the plan has moved on', async () => {
    const first = await launchDemo(TODAY);
    first.change(AFTER_RACE, { op: 'advance', args: {} });
    expect(chainOf(first, AFTER_RACE).currentId).not.toBe(RACE_PLAN_ID);
    const later = addDays(AFTER_RACE, 60);
    first.change(later, { op: 'advance', args: {} });
    expect(chainOf(first, later).fallback).toBe(true);
    const day = addDays(later, 1);
    expectExampleOf(await launchDemo(day), day);
  });

  it('keeps the theme, language and unit, which are no changes to it', async () => {
    const first = await launchDemo(TODAY);
    first.change(TODAY, { op: 'setUnit', args: { unit: 'mi' } });
    localStorage.setItem('openrun.theme', 'dark');
    localStorage.setItem('openrun.language', 'hu');
    expectExampleOf(await launchDemo(TOMORROW), TOMORROW, 'mi');
    expect(stored()).toMatchObject({
      'openrun.theme': 'dark',
      'openrun.language': 'hu',
      'openrun.unit': 'mi',
      [FORMAT]: '5',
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
      first.change(TODAY, {
        op: 'logSession',
        args: { entry: { sessionId: today, date: TODAY, status: 'done' } },
      });
      changed = stored();
    };
    await launchDemo(TOMORROW);
    expect(changed).not.toEqual({});
    expect(stored()).toEqual(changed);
  });
});

describe('an example the visitor changed', () => {
  const changes: [string, (tab: Tab) => void][] = [
    [
      'a logged run',
      (tab) =>
        tab.change(TODAY, {
          op: 'logSession',
          args: { entry: { sessionId: runToday(tab), date: TODAY, status: 'done' } },
        }),
    ],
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
    [
      'their own plan',
      (tab) =>
        tab.change(TODAY, {
          op: 'startPlan',
          args: { id: 'own', unit: 'km', request: requestFrom(TODAY) },
        }),
    ],
    [
      'their own plan once the race has passed',
      (tab) => {
        const later = addDays(AFTER_RACE, 60);
        tab.change(
          later,
          { op: 'advance', args: {} },
          { op: 'startPlan', args: { id: 'own', unit: 'km', request: requestFrom(later) } },
        );
      },
    ],
    [
      'a run logged in the plan after the race',
      (tab) => {
        const later = addDays(AFTER_RACE, 60);
        tab.change(later, { op: 'advance', args: {} });
        const run = chainOf(tab, later)
          .current.plan.weeks.flatMap((w) => w.sessions)
          .find((s) => s.kind === 'run' && s.date <= later);
        if (!run) throw new Error('No run');
        tab.change(later, {
          op: 'logSession',
          args: { entry: { sessionId: run.id, date: run.date, status: 'done' } },
        });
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
    await launchDemo(addDays(AFTER_RACE, 61), 'build-2');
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
    await first.startOwnPlan({ restart: vi.fn() });
    const second = await launchDemo(TOMORROW, 'build-2');
    expect(second.load(TOMORROW).doc.chain).toBeUndefined();
    await second.resetExample({ restart: vi.fn() });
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
      expect(stored()).toEqual({ [FORMAT]: '5', [MARKER]: value });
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
    `openrun.track.${[...buildExample({ today: TOMORROW, unit: 'km' }).tracks.keys()][9]}`;

  it.each([
    ['a track', someTrack, 'the example was not saved'],
    ['the run list', () => 'openrun.runSummaries', 'the example was not saved'],
    ['the plan', () => 'openrun.plan', 'the example was not saved'],
    ['the fitness log', () => 'openrun.fitness', 'the example was not saved'],
    ['the marker', () => MARKER, 'the marker was not saved'],
  ])('leaves nothing half-written without room for %s', async (_, key, reason) => {
    const kept = { [FORMAT]: '5', 'openrun.theme': 'dark', [DRAFT]: DRAFT_VALUE };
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
    expect(stored()).toEqual({ ...kept, 'openrun.unit': 'km' });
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
    expect(stored()).toEqual({ ...before, [FORMAT]: '5' });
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
});
