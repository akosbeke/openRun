import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyDocument } from '@plansays/training';
import type { TrainingDocument } from '@plansays/training';
import { addDays } from '../lib/dates';
import { launchDemo, openTab, ownPlan, stored } from '../test/demo';

const TODAY = '2026-12-23';
const AFTER_RACE = addDays(TODAY, 35);
const AFTER_RECOVERY = addDays(AFTER_RACE, 60);
const MARKER = 'plansays-demo';
const SETTINGS = {
  'plansays.format': '7',
  'plansays.theme': 'dark',
  'plansays.language': 'hu',
  'plansays.unit': 'mi',
};
type Tab = Awaited<ReturnType<typeof openTab>>;
const seed = (entries: Record<string, string>) => {
  for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
};

beforeEach(() => {
  vi.stubGlobal('localStorage', new Storage());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('demoView', () => {
  const advance = { op: 'advance', args: {} } as const;

  it('is the example through its race and the plans that follow by themselves', async () => {
    const tab = await launchDemo(TODAY);
    expect(tab.demoView(tab.load(TODAY).doc)).toBe('example');
    for (const day of [AFTER_RACE, AFTER_RECOVERY]) {
      tab.change(day, advance);
      expect(tab.demoView(tab.load(day).doc)).toBe('example');
    }
  });

  it.each([
    ['during the race plan', TODAY],
    ['during the recovery', AFTER_RACE],
    ['during the easy running after it', AFTER_RECOVERY],
  ])('is the own plan of a visitor who started one %s', async (_, day) => {
    const tab = await launchDemo(TODAY);
    tab.change(day, advance, ownPlan(day));
    expect(tab.demoView(tab.load(day).doc)).toBe('own');
  });

  it('is not the example without one', async () => {
    const tab = await openTab();
    expect(tab.demoView(emptyDocument)).toBe('own');
    expect(tab.exampleFingerprint(emptyDocument)).toBeUndefined();
  });
});

describe('exampleFingerprint', () => {
  // Only what the fingerprint reads, written out so that a new engine doesn't change it
  const beforeStartTimes = {
    chain: {
      currentId: 'demo-race',
      current: {
        plan: {
          request: { kind: 'race', startDate: '2026-11-16' },
          weeks: [{ sessions: [{ id: '2026-12-23-run-1', date: '2026-12-23', kind: 'run' }] }],
          log: [{ sessionId: '2026-12-21-run-1', date: '2026-12-21', status: 'done' }],
        },
        history: [],
      },
    },
    pastPlans: [
      {
        id: 'demo-base',
        plan: { request: { kind: 'base' }, log: [{ sessionId: '2026-10-05-run-1' }] },
        history: [],
        outcome: 'completed',
      },
    ],
    fitness: [],
    runs: [{ id: 'demo-run-1', distanceM: 8000 }],
    activities: [{ id: 'demo-strength-1', type: 'strength' }],
    unit: 'km',
    hr: { maxHr: 186, restHr: 52 },
  } as unknown as TrainingDocument;

  // The value is from the version before start times. With another one, no untouched example made
  // by an earlier version is made again
  it('of an example without start times is the one it always had', async () => {
    const tab = await openTab();
    expect(tab.exampleFingerprint(beforeStartTimes)).toBe('f1c0bc271029db77');
  });
});

describe('demoGroupView', () => {
  it('is the example or the own plan as demoView says', async () => {
    const tab = await launchDemo(TODAY);
    expect(tab.demoGroupView(tab.load(TODAY))).toBe('example');
    tab.change(TODAY, ownPlan(TODAY));
    expect(tab.demoGroupView(tab.load(TODAY))).toBe('own');
  });

  it('is no plan without any training', async () => {
    const tab = await openTab();
    expect(tab.demoGroupView(tab.load(TODAY))).toBe('noPlan');
  });

  it('is the own plan when the stored plan cannot be read', async () => {
    seed({ 'plansays.format': '7', 'plansays.plan': 'nonsense' });
    const tab = await openTab();
    expect(tab.demoGroupView(tab.load(TODAY))).toBe('own');
  });
});

describe('the note', () => {
  it('stays hidden in later launches', async () => {
    const tab = await launchDemo(TODAY);
    expect(tab.isNoteHidden()).toBe(false);
    expect(tab.hideNote()).toBe(true);
    expect((await launchDemo(TODAY)).isNoteHidden()).toBe(true);
  });

  it('can be hidden with an unreadable marker, which still keeps the data', async () => {
    await launchDemo(TODAY);
    localStorage.setItem(MARKER, 'nonsense');
    const plan = localStorage.getItem('plansays.plan');
    (await openTab()).hideNote();
    const next = await launchDemo(addDays(TODAY, 1));
    expect(next.isNoteHidden()).toBe(true);
    expect(localStorage.getItem('plansays.plan')).toBe(plan);
  });
});

describe('startOwnPlan and resetExample', () => {
  it('starts an own plan: clears the training and opens setup', async () => {
    seed(SETTINGS);
    const tab = await launchDemo(TODAY);
    seed({ 'plansays.setupDraft': '{}', 'plansays.later': 'x', 'other.app': 'x' });
    const marker = localStorage.getItem(MARKER);
    const restart = vi.fn();
    expect(await tab.startOwnPlan('example', { restart })).toBe(true);
    expect(stored()).toEqual({ ...SETTINGS, [MARKER]: marker, 'other.app': 'x' });
    expect(restart.mock.calls).toEqual([['#/setup/kind']]);
    // Nothing is saved between the delete and the reload
    expect(tab.writeStorage.setItem('plansays.plan', 'late')).toBe(false);
  });

  it('starts an own plan without a marker, and no example is made after it', async () => {
    const tab = await launchDemo(TODAY);
    localStorage.removeItem(MARKER);
    await tab.startOwnPlan('example', { restart: vi.fn() });
    const next = await launchDemo(TODAY);
    expect(next.load(TODAY).doc.chain).toBeUndefined();
  });

  it('resets the example: clears the marker too and opens Today', async () => {
    seed(SETTINGS);
    const tab = await launchDemo(TODAY);
    tab.hideNote();
    seed({ 'plansays.setupDraft': '{}', 'other.app': 'x' });
    const restart = vi.fn();
    expect(await tab.resetExample('example', { restart })).toBe(true);
    expect(stored()).toEqual({ ...SETTINGS, 'other.app': 'x' });
    expect(restart.mock.calls).toEqual([['#/today']]);
    expect((await launchDemo(TODAY)).isNoteHidden()).toBe(false);
  });

  describe.each(['startOwnPlan', 'resetExample'] as const)('%s in a tab left open', (action) => {
    it.each([
      ['an own plan', (tab: Tab) => tab.change(TODAY, ownPlan(TODAY))],
      ['a plan that cannot be read', () => seed({ 'plansays.plan': 'nonsense' })],
    ])('deletes nothing once another tab has stored %s, and shows Today', async (_, store) => {
      const stale = await launchDemo(TODAY);
      const other = await openTab();
      store(other);
      const before = stored();
      const restart = vi.fn();
      expect(await stale[action]('example', { restart })).toBe(true);
      expect(stored()).toEqual(before);
      expect(restart.mock.calls).toEqual([['#/today']]);
      // The tab saves nothing old before the reload
      expect(stale.writeStorage.setItem('plansays.plan', 'late')).toBe(false);
    });

    it('clears an example that another tab has changed', async () => {
      const stale = await launchDemo(TODAY);
      const other = await openTab();
      other.change(TODAY, { op: 'setHr', args: { setting: { maxHr: 180 } } });
      expect(await stale[action]('example', { restart: vi.fn() })).toBe(true);
      expect(localStorage.getItem('plansays.plan')).toBeNull();
    });
  });

  it('resets an own plan only where the own plan was shown', async () => {
    const tab = await launchDemo(TODAY);
    tab.change(TODAY, ownPlan(TODAY));
    const before = stored();
    await tab.resetExample('noPlan', { restart: vi.fn() });
    expect(stored()).toEqual(before);
    const next = await openTab();
    expect(await next.resetExample('own', { restart: vi.fn() })).toBe(true);
    expect(localStorage.getItem('plansays.plan')).toBeNull();
  });

  it.each(['startOwnPlan', 'resetExample'] as const)(
    '%s deletes nothing when the storage is held already or refuses',
    async (action) => {
      const tab = await launchDemo(TODAY);
      const before = stored();
      const restart = vi.fn();
      const hold = tab.holdStorage();
      expect(await tab[action]('example', { restart })).toBe(false);
      hold.release();

      const refused = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      expect(await tab[action]('example', { restart })).toBe(false);
      refused.mockRestore();
      expect(stored()).toEqual(before);
      expect(restart).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledTimes(2);
      // The app can save again
      expect(tab.storageHeld()).toBe(false);
    },
  );
});
