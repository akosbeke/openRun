import { textFor, unbroken } from '@plansays/text';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  generatePlan,
  logFor,
  plannedId,
  watchWorkout,
  logSession,
  pacedReps,
  setGoalTime,
  summarize,
  watchSchedule,
} from '@plansays/engine';
import type { Plan, RunRecord, RunSession, RunSummary } from '@plansays/engine';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from './App';
import runFixture from './test/fixtures/run.json';
import exampleExport from './lib/export/example-export.json';
import { ACTIVITIES_KEY } from './lib/activityStore';
import { ARCHIVE_KEY, archivePlan, loadArchive } from './lib/archiveStore';
import {
  applyOperation,
  fingerprint,
  followerStart,
  lineUp,
  makeOperation,
  newChainState,
  rebuildNext,
} from '@plansays/training';
import type { HistoryEntry, Operation } from '@plansays/training';
import { addDays, findSession, raceSession } from './lib/dates';
import { goToHash } from './lib/navigation';
import { FIXTURES } from './lib/planSource';
import { PLAN_KEY, REJECTED_KEY, newId, saveChain } from './lib/planStore';
import { draftToRequest, requestToDraft } from './lib/setup/draft';
import type { SetupDraft } from './lib/setup/draft';
import { DRAFT_KEY } from './lib/setup/storage';
import { FITNESS_KEY, FITNESS_REJECTED_KEY } from './lib/fitnessLog';
import { START_TIMES_KEY, START_TIMES_REJECTED_KEY } from './lib/startTimeStore';
import { HR_KEY } from './lib/hrSetting';
import { BACKFILL_KEY } from './lib/import/backfill';
import { IMPORT_KEY } from './lib/import/importState';
import { IMPORT_FAILED_KEY } from './lib/import/importStatus';
import { RUN_SUMMARIES_KEY } from './lib/runStore';
import { readStorage, readWriteStorage, writeStorage } from './lib/storage';
import { LanguageProvider } from './components/LanguageProvider';
import { appConnectFlow } from './lib/sync/appSync';
import type { ConnectFlow } from './lib/sync/appSync';
import { documentKeys } from './lib/sync/documentKeys';
import { SYNC_KEY } from './lib/sync/state';
import type { SyncState } from './lib/sync/types';
import { loadTrainingDocument } from './lib/trainingStore';
import { UNIT_KEY } from './lib/unit';
import { ON_KEY as CALENDAR_ON_KEY, REMOVE_KEY } from './lib/calendar/sync';
import { INDOOR_KEY } from './lib/watch/indoor';
import { SENT_KEY } from './lib/watch/sync';
import { OFF_KEY } from './lib/watch/useWatchSync';
import { WELCOME_KEY } from './lib/welcome';

const trackKey = (id: string) => `plansays.track.${id}`;
const storedSummaries = () =>
  JSON.parse(localStorage.getItem(RUN_SUMMARIES_KEY) ?? 'null') as RunSummary[] | null;

const writeErrorListeners = vi.hoisted(() => new Set<() => void>());
// On: every flush fails, as the file storage's does when a write did not reach the disk
const flushFails = vi.hoisted(() => ({ on: false }));
// Set: every flush waits for it, as a slow disk would
const flushGate = vi.hoisted(() => ({ wait: undefined as Promise<void> | undefined }));
// The hold of a restore that worked, released after the test as the restart would
const restoreHold = vi.hoisted(() => ({ last: undefined as { release(): void } | undefined }));
vi.mock('./lib/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/storage')>();
  return {
    ...actual,
    holdStorage: () => {
      const hold = actual.holdStorage();
      restoreHold.last = hold;
      return hold;
    },
    flushStorage: async (keys?: readonly string[]) => {
      await flushGate.wait;
      if (flushFails.on) throw new Error('Could not save the stored files');
      await actual.flushStorage(keys);
    },
    onStorageWriteError: (listener: () => void) => {
      writeErrorListeners.add(listener);
      return () => void writeErrorListeners.delete(listener);
    },
  };
});
const watchPlugin = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  replaceAll: vi.fn(),
}));
const runImport = vi.hoisted(() => ({
  status: vi.fn(),
  setEnabled: vi.fn(),
  notify: vi.fn(),
  markHandled: vi.fn(),
  deletedRuns: vi.fn(),
  confirmDeleted: vi.fn(),
  finished: vi.fn(),
  addListener: vi.fn(),
  birthDate: vi.fn(),
  requestHistoryAuthorization: vi.fn(),
  historyCount: vi.fn(),
  historyRuns: vi.fn(),
  requestAuthorization: vi.fn(),
  foundRuns: vi.fn(),
  foundActivities: vi.fn(),
  efforts: vi.fn(),
}));
const calendarPlugin = vi.hoisted(() => ({
  status: vi.fn(),
  requestAuthorization: vi.fn(),
  replaceAll: vi.fn(),
  remove: vi.fn(),
}));
const appSettings = vi.hoisted(() => ({
  region: vi.fn(),
  setLanguage: vi.fn(),
  tap: vi.fn(async () => {}),
}));
vi.mock('@plansays/capacitor-watch', () => ({
  WatchScheduler: watchPlugin,
  RunImport: runImport,
  AppSettings: appSettings,
  CalendarSync: calendarPlugin,
}));
const native = vi.hoisted(() => ({ on: false, platform: 'ios' }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: {
      ...actual.Capacitor,
      isNativePlatform: () => native.on,
      getPlatform: () => (native.on ? native.platform : 'web'),
    },
  };
});
const restart = vi.hoisted(() => ({ restartApp: vi.fn() }));
vi.mock('./lib/restart', () => restart);
const serverConnect = vi.hoisted(() => ({
  signIn: vi.fn(),
  getKey: vi.fn(),
  setKey: vi.fn(),
  deleteKey: vi.fn(),
}));
vi.mock('./lib/sync/serverConnect', () => ({ ServerConnect: serverConnect }));
const splash = vi.hoisted(() => ({ over: true }));
vi.mock('./lib/splash', () => ({ useSplashOver: () => splash.over }));
// The real flow unless a test gives its own
vi.mock('./lib/sync/appSync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/sync/appSync')>();
  return { ...actual, appConnectFlow: vi.fn(actual.appConnectFlow) };
});
import { fixturePlans, raceChain, withTreadmillLogs, withTuneUp } from './test/plans';
import type { FixtureId } from './lib/planSource';

const text = textFor('en');

const ARCHIVE_FAILED_NOTICE =
  "Your finished plan couldn't be saved under Past plans. Free up space on this device or reopen the app to try again.";
const SETUP_NOTICE = "Your saved plan couldn't be read. Start a new plan when you're ready.";

const fixture = (id: string) => {
  const f = FIXTURES.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};

const dateLabel = (text: string) => screen.findByText(text, { selector: 'p' });

const storeFixture = (id: FixtureId) =>
  saveChain(writeStorage, newChainState(fixturePlans[id], newId(new Date())));

type StoredChain = {
  currentId: string;
  plan: Plan;
  history: unknown[];
  next?: { id: string; plan: Plan };
};
// More, then the Move row of the session sheet
const openMove = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: /^Move to another day/ }));
};

const storedChain = () => JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as StoredChain;

// Noon on the local date, as Health reports the end of a workout
const noonOn = (date: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12).toISOString();
};

// Has the watch find runs of the given sessions, each sent to it under the plan id
// `plan-<workoutId>` and finished at noon on `date`, on a treadmill when `indoor`
const watchFinds = (
  ...found: { session: RunSession; workoutId: string; date?: string; indoor?: boolean }[]
) => {
  const sent: Record<string, unknown> = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}');
  const runs = found.map(({ session, workoutId, date = session.date, indoor = false }) => {
    const planId = `plan-${workoutId}`;
    sent[planId] = {
      plannedId: plannedId(session),
      workout: watchWorkout(session, indoor ? 'treadmill' : 'outdoor', 'km'),
      language: 'en',
    };
    return {
      workoutId,
      planId,
      source: { bundleId: 'com.apple.health.test', name: 'Workout' },
      start: new Date(Date.parse(noonOn(date)) - 1_800_000).toISOString(),
      end: noonOn(date),
      indoor,
      distanceM: 5000,
      movingS: 1800,
      elapsedS: 1800,
      steps: [],
      track: [],
    };
  });
  localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  runImport.foundRuns.mockResolvedValue({ runs, failed: 0, unreadable: [] });
};

// The benchmark race is on Sunday 24 January 2027
const AFTER_RACE = new Date('2027-01-25T12:00:00');

const storedRequest = () =>
  (JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan } | null)?.plan.request;

// Week numbering is one of the engine's plan checks
const storeBrokenPlan = () => {
  const [first, ...rest] = fixturePlans.benchmark.weeks;
  if (first === undefined) throw new Error('no weeks');
  const broken = { ...fixturePlans.benchmark, weeks: [{ ...first, index: 99 }, ...rest] };
  saveChain(writeStorage, newChainState(broken, newId(new Date())));
};

// What a stored plan holds beside the plan and its history
const SAVED = { version: 3, currentId: 'c1', fallback: false, goalDismissed: false };

const completeDraft = (mode: SetupDraft['mode']): SetupDraft => ({
  v: 1,
  mode,
  kind: 'race',
  race: { name: 'Spring 10K', date: '2027-02-14', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: {
    result: { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
    weeklyVolumeKm: 34,
    longestRunKm: 11,
  },
  startDate: '2026-12-14',
  strength: { mode: 'off' },
  style: { volume: 'progressive', difficulty: 'balanced' },
});

const storePastPlan = () =>
  archivePlan(readWriteStorage, {
    id: 'old',
    plan: fixturePlans.benchmark,
    history: [],
    outcome: 'abandoned',
    archivedAt: '2026-12-01T08:00:00.000Z',
  });

const storeDraft = (d: SetupDraft) => localStorage.setItem(DRAFT_KEY, JSON.stringify(d));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T12:00:00'));
  localStorage.clear();
  window.location.hash = '';
  // As the iOS UI tests do; the welcome's own tests turn it off
  window.plansaysSkipWelcome = true;
  // As the iOS app has it
  window.webkit = { messageHandlers: { swipeBack: { postMessage: vi.fn() } } };
  runImport.birthDate.mockResolvedValue({});
  runImport.deletedRuns.mockResolvedValue({ workoutIds: [], anchor: 'a0' });
  runImport.confirmDeleted.mockResolvedValue(undefined);
  runImport.historyCount.mockResolvedValue({ total: 0, before: '2026-11-11T12:00:00.000Z' });
  runImport.foundRuns.mockResolvedValue({ runs: [], failed: 0, unreadable: [] });
  runImport.foundActivities.mockResolvedValue({ activities: [] });
  runImport.efforts.mockResolvedValue({ efforts: [] });
});
afterEach(async () => {
  vi.useRealTimers();
  // A findBy can end a test before React runs the effects of what it found. They run here, and what
  // they start ends, while the mocks still answer
  cleanup();
  await new Promise((resolve) => setTimeout(resolve));
  native.on = false;
  native.platform = 'ios';
  delete window.plansaysSkipWelcome;
  delete window.webkit;
  restoreHold.last?.release();
  restoreHold.last = undefined;
  flushFails.on = false;
  flushGate.wait = undefined;
  splash.over = true;
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The words Changes shows
const labels = (history: readonly HistoryEntry[]) =>
  history.map((e) => textFor('en').change(e.note, { unit: 'km', today: '2026-12-11' }));

// From Plan
async function openChanges() {
  fireEvent.click(screen.getByRole('link', { name: /^Changes / }));
  await screen.findByRole('heading', { level: 1, name: 'Changes' });
}

// Storage refuses every archive write, as on a full device
function fullArchive() {
  const setItem = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key.startsWith(ARCHIVE_KEY)) throw new DOMException('full', 'QuotaExceededError');
    setItem(key, value);
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
}

describe('App', () => {
  it('shows the plan screen for #/plan', () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy();
  });

  it('does not call the watch plugin on the web', async () => {
    storeFixture('benchmark');
    render(<App />);
    await dateLabel('Friday 11 December');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(watchPlugin.status).not.toHaveBeenCalled();
    expect(watchPlugin.requestAuthorization).not.toHaveBeenCalled();
    expect(watchPlugin.replaceAll).not.toHaveBeenCalled();
  });

  describe('with the calendar switch on', () => {
    beforeEach(() => {
      native.on = true;
      localStorage.setItem(CALENDAR_ON_KEY, '1');
      watchPlugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
      runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
      runImport.finished.mockResolvedValue(undefined);
      runImport.addListener.mockResolvedValue({ remove: async () => undefined });
      appSettings.region.mockResolvedValue({ region: 'DE' });
      calendarPlugin.replaceAll.mockResolvedValue(undefined);
      calendarPlugin.remove.mockResolvedValue(undefined);
    });
    const lastSent = () =>
      (calendarPlugin.replaceAll.mock.lastCall?.[0] as { events: { id: string; title: string }[] })
        .events;

    it('sends the training to the iPhone calendar', async () => {
      storeFixture('benchmark');
      const { chain } = loadTrainingDocument(readWriteStorage, '2026-12-11').doc;
      render(<App />);
      await waitFor(() => expect(calendarPlugin.replaceAll).toHaveBeenCalled());
      expect(lastSent().map((e) => e.id)).toContain(`${chain?.currentId}/2026-12-08-run-1`);
    });

    it('sends nothing while the stored plan cannot be read, which would empty the calendar', async () => {
      localStorage.setItem(PLAN_KEY, 'garbage');
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      render(<App />);
      expect(await screen.findByText(SETUP_NOTICE)).toBeTruthy();
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(calendarPlugin.replaceAll).not.toHaveBeenCalled();
      expect(calendarPlugin.remove).not.toHaveBeenCalled();
    });

    it.each([ARCHIVE_KEY, RUN_SUMMARIES_KEY, ACTIVITIES_KEY, START_TIMES_KEY])(
      'sends nothing while the whole of %s cannot be read',
      async (key) => {
        storeFixture('benchmark');
        localStorage.setItem(key, 'garbage');
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        render(<App />);
        await dateLabel('Friday 11 December');
        await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
        expect(calendarPlugin.replaceAll).not.toHaveBeenCalled();
        expect(calendarPlugin.remove).not.toHaveBeenCalled();
      },
    );

    it('sends nothing when a stored file could not be read at launch, and says what helps', async () => {
      vi.spyOn(readStorage, 'loaded').mockReturnValue(false);
      storeFixture('benchmark');
      window.location.hash = '#/settings/calendar?date=2026-12-11';
      render(<App />);
      expect(await screen.findByText(/^Some of your saved training couldn't be read/)).toBeTruthy();
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(calendarPlugin.replaceAll).not.toHaveBeenCalled();
    });

    it('sends again once a new plan takes the place of one that cannot be read', async () => {
      localStorage.setItem(PLAN_KEY, 'garbage');
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      storeDraft(completeDraft('first'));
      window.location.hash = '#/setup/preview';
      render(<App />);
      const create = await screen.findByRole('button', { name: 'Create plan' });
      expect(calendarPlugin.replaceAll).not.toHaveBeenCalled();
      fireEvent.click(create);
      await waitFor(() => expect(calendarPlugin.replaceAll).toHaveBeenCalled());
      expect(lastSent().length).toBeGreaterThan(20);
    });

    it('sends again once a start time is set after some that cannot be read', async () => {
      const id = '2026-12-26-run-1';
      storeFixture('benchmark');
      localStorage.setItem(START_TIMES_KEY, 'garbage');
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      window.location.hash = `#/workout/${id}?date=2026-12-11`;
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: 'More' }));
      fireEvent.click(screen.getByRole('button', { name: /^Start time/ }));
      fireEvent.change(screen.getByLabelText('Time'), { target: { value: '18:00' } });
      expect(calendarPlugin.replaceAll).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(calendarPlugin.replaceAll).toHaveBeenCalled());
      expect(lastSent().find((e) => e.id.endsWith(`/${id}`))).toMatchObject({
        when: { kind: 'local', time: '18:00' },
      });
    });

    it.each([ARCHIVE_KEY, RUN_SUMMARIES_KEY, ACTIVITIES_KEY])(
      'still sends when one record of %s cannot be read',
      async (key) => {
        storeFixture('benchmark');
        localStorage.setItem(key, '["gone"]');
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        render(<App />);
        await waitFor(() => expect(calendarPlugin.replaceAll).toHaveBeenCalled());
        expect(lastSent().length).toBeGreaterThan(20);
      },
    );

    const calendarRow = () =>
      screen.findByRole<HTMLInputElement>('switch', { name: 'Sessions in a calendar' });

    it('says on its page how it stands, and turns it off there', async () => {
      calendarPlugin.replaceAll.mockRejectedValue(
        Object.assign(new Error('private details'), { code: 'noAccount' }),
      );
      storeFixture('benchmark');
      window.location.hash = '#/settings/calendar?date=2026-12-11';
      render(<App />);
      const row = await calendarRow();
      expect(row.checked).toBe(true);
      expect(await screen.findByText(/^No account on this iPhone/)).toBeTruthy();
      fireEvent.click(row);
      await waitFor(() => expect(calendarPlugin.remove).toHaveBeenCalledTimes(1));
      expect((await calendarRow()).checked).toBe(false);
      expect(localStorage.getItem(CALENDAR_ON_KEY)).toBeNull();
    });

    it.each([
      [[PLAN_KEY], /^Your saved plan couldn't be read.* Start a new plan/],
      [
        [START_TIMES_KEY],
        /^Your saved start times couldn't be read, so .* Set them again in your plan/,
      ],
      [[ARCHIVE_KEY], /^Some of your saved training couldn't be read/],
      [[RUN_SUMMARIES_KEY], /^Some of your saved training couldn't be read/],
      [[ACTIVITIES_KEY], /^Some of your saved training couldn't be read/],
      [[PLAN_KEY, ACTIVITIES_KEY], /^Some of your saved training couldn't be read/],
      [[START_TIMES_KEY, RUN_SUMMARIES_KEY], /^Some of your saved training couldn't be read/],
    ])('says on its page what helps while %j cannot be read', async (keys, said) => {
      storeFixture('benchmark');
      for (const key of keys) localStorage.setItem(key, 'garbage');
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      window.location.hash = '#/settings/calendar?date=2026-12-11';
      render(<App />);
      const row = await calendarRow();
      await waitFor(() => {
        const sub = document.getElementById(row.getAttribute('aria-describedby') ?? '');
        expect(sub?.textContent).toMatch(said);
      });
    });

    const STOPPED = "The calendar isn't being updated. Tap to see why.";
    it.each(['notAuthorized', 'noAccount', 'failed', 'calendarGone'])(
      'says on Today that it is not updated after %s, until it is',
      async (code) => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        calendarPlugin.status.mockResolvedValue({ authorization: 'denied' });
        calendarPlugin.replaceAll.mockRejectedValue(Object.assign(new Error('private'), { code }));
        storeFixture('benchmark');
        render(<App />);
        expect(await screen.findByText(STOPPED)).toBeTruthy();
        calendarPlugin.replaceAll.mockResolvedValue(undefined);
        await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
        await waitFor(() => expect(screen.queryByText(STOPPED)).toBeNull());
      },
    );

    it('says on Today without a plan that it is not updated', async () => {
      calendarPlugin.status.mockResolvedValue({ authorization: 'denied' });
      calendarPlugin.replaceAll.mockRejectedValue(
        Object.assign(new Error('private'), { code: 'notAuthorized' }),
      );
      render(<App />);
      expect(await screen.findByText(STOPPED)).toBeTruthy();
    });

    it('says on Today and in Settings that the access to intervals.icu ended', async () => {
      localStorage.setItem('plansays.intervals', JSON.stringify({ name: 'Anna', settings: true }));
      serverConnect.getKey.mockResolvedValue({});
      storeFixture('benchmark');
      render(<App />);
      const row = await screen.findByRole('link', {
        name: "Your runs aren't reaching your watch. Tap to see why.",
      });
      expect(row.getAttribute('href')).toMatch(/^#\/settings\/garmin\?date=/);
      window.location.hash = '#/settings?date=2026-12-11';
      expect(
        await screen.findByRole('link', {
          name: "Garmin, COROS and Suunto Isn't being updated On",
        }),
      ).toBeTruthy();
      window.location.hash = '#/settings/garmin?date=2026-12-11';
      expect(await screen.findByText('Access ended')).toBeTruthy();
    });

    it('offers to connect Garmin, COROS and Suunto', async () => {
      storeFixture('benchmark');
      window.location.hash = '#/settings/garmin?date=2026-12-11';
      render(<App />);
      expect(await screen.findByRole('button', { name: /Connect intervals\.icu/ })).toBeTruthy();
    });

    it.each(['#/settings', '#/settings/calendar', '#/settings/garmin'])(
      'has neither a row nor a page on Android: %s',
      async (hash) => {
        native.platform = 'android';
        storeFixture('benchmark');
        window.location.hash = `${hash}?date=2026-12-11`;
        render(<App />);
        expect(await screen.findByText('Watch and Health')).toBeTruthy();
        expect(screen.queryByText('Calendar')).toBeNull();
        expect(screen.queryByText('Garmin, COROS and Suunto')).toBeNull();
        expect(screen.queryByRole('switch', { name: 'Sessions in a calendar' })).toBeNull();
        await waitFor(() => expect(window.location.hash).toBe('#/settings?date=2026-12-11'));
      },
    );

    it('removes a calendar that a delete had to leave', async () => {
      localStorage.clear();
      localStorage.setItem(REMOVE_KEY, '1');
      render(<App wiped="doneExceptCalendar" />);
      await waitFor(() => expect(localStorage.getItem(REMOVE_KEY)).toBeNull());
      expect(calendarPlugin.remove).toHaveBeenCalledTimes(1);
    });
  });

  it('logs a watch run moved to the day it was run as a change that can be undone', async () => {
    native.on = true;
    storeFixture('benchmark');
    const run = findSession(fixturePlans.benchmark, '2026-12-08-run-1');
    if (run?.kind !== 'run') throw new Error('expected a run');
    // Run a day late, on a day with no run
    watchFinds({ session: run, workoutId: 'w1', date: '2026-12-09' });
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    render(<App />);
    await waitFor(() => expect(runImport.markHandled).toHaveBeenCalled());
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
      plan: Plan;
      history: HistoryEntry[];
    };
    const moved = stored.plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date === '2026-12-09');
    expect(moved && logFor(stored.plan, moved.id)).toMatchObject({ status: 'done', runId: 'w1' });
    expect(labels(stored.history)).toEqual(['Moved Easy run to the day you ran it']);
  });

  it('keeps the run records an import pass makes', async () => {
    native.on = true;
    storeFixture('benchmark');
    const record: RunRecord = {
      id: 'w1',
      source: { bundleId: 'com.apple.health.test' },
      start: new Date(Date.parse(noonOn('2026-12-10')) - 1_800_000).toISOString(),
      end: noonOn('2026-12-10'),
      date: '2026-12-10',
      location: 'outdoor',
      distanceM: 5000,
      movingS: 1800,
      elapsedS: 1800,
      track: [],
    };
    // Started in the Workout app, so it has no plan
    runImport.foundRuns.mockResolvedValue({
      runs: [
        {
          workoutId: record.id,
          source: { bundleId: record.source.bundleId, name: 'Workout' },
          start: record.start,
          end: record.end,
          indoor: false,
          distanceM: record.distanceM,
          movingS: record.movingS,
          elapsedS: record.elapsedS,
          steps: [],
          track: [],
        },
      ],
      failed: 0,
      unreadable: [],
    });
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    render(<App />);
    await waitFor(() => expect(runImport.markHandled).toHaveBeenCalled());
    await waitFor(() => expect(storedSummaries()).toEqual([summarize(record)]));
    expect(JSON.parse(localStorage.getItem(trackKey('w1')) ?? 'null')).toEqual([]);
  });

  it('removes a run deleted from Health and unlinks its log', async () => {
    native.on = true;
    const { benchmark } = fixturePlans;
    const run = benchmark.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('expected a run');
    const linked = logSession(
      benchmark,
      { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors', runId: 'w1' },
      '2026-12-11',
    );
    saveChain(writeStorage, newChainState(linked, newId(new Date())));
    const stored: RunRecord = {
      id: 'w1',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-12-10T10:00:00.000Z',
      end: '2026-12-10T10:30:00.000Z',
      date: '2026-12-10',
      location: 'outdoor',
      distanceM: 5000,
      movingS: 1800,
      elapsedS: 1800,
      track: [],
    };
    localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([summarize(stored)]));
    localStorage.setItem(trackKey('w1'), '[]');
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    runImport.deletedRuns.mockResolvedValue({ workoutIds: ['w1'], anchor: 'a1' });
    render(<App />);
    await waitFor(() => expect(runImport.confirmDeleted).toHaveBeenCalledWith({ anchor: 'a1' }));
    expect(storedSummaries()).toEqual([]);
    expect(localStorage.getItem(trackKey('w1'))).toBeNull();
    const kept = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan };
    expect(logFor(kept.plan, run.id)).toMatchObject({ status: 'done' });
    expect(logFor(kept.plan, run.id)).not.toHaveProperty('runId');
  });

  it('undoing an imported move keeps the run logged', async () => {
    native.on = true;
    storeFixture('benchmark');
    const run = findSession(fixturePlans.benchmark, '2026-12-08-run-1');
    if (run?.kind !== 'run') throw new Error('expected a run');
    watchFinds({ session: run, workoutId: 'w1', date: '2026-12-09' });
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    window.location.hash = '#/changes?date=2026-12-01';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan };
    expect(logFor(stored.plan, run.id)).toMatchObject({ date: run.date, status: 'done' });
  });

  it('sends nothing to the watch again after a pass that imported nothing', async () => {
    native.on = true;
    storeFixture('benchmark');
    const listeners = new Map<string, () => void>();
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockImplementation(async (event: string, fn: () => void) => {
      listeners.set(event, fn);
      return { remove: async () => undefined };
    });
    render(<App />);
    await waitFor(() => expect(runImport.finished).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(watchPlugin.replaceAll).toHaveBeenCalledTimes(1));
    act(() => listeners.get('runsChanged')?.());
    await waitFor(() => expect(runImport.finished).toHaveBeenCalledTimes(2));
    await act(() => Promise.resolve());
    expect(watchPlugin.replaceAll).toHaveBeenCalledTimes(1);
  });

  it('does not send a treadmill run still waiting for its speeds to the watch', async () => {
    native.on = true;
    storeFixture('benchmark');
    const [pending, other] = watchSchedule([fixturePlans.benchmark], '2026-12-11', [], 'km');
    if (!pending || !other) throw new Error('expected two workouts to send');
    localStorage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: [
          { planId: storedChain().currentId, plannedId: pending.sessionId, date: pending.date },
        ],
      }),
    );
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    render(<App />);
    await waitFor(() => expect(watchPlugin.replaceAll).toHaveBeenCalled());
    for (const [{ workouts }] of watchPlugin.replaceAll.mock.calls as [
      { workouts: { sessionId: string }[] },
    ][]) {
      const sent = workouts.map((w) => w.sessionId);
      expect(sent).not.toContain(pending.sessionId);
      expect(sent).toContain(other.sessionId);
    }
  });

  it.each([
    ['denied', 'Plan Says Run reads back the runs you finish to log them in your plan.'],
    ['notDetermined', /^Plan Says Run puts your next week of runs on your Apple Watch/],
  ])('asks to read back runs with the watch permission %s', async (authorization, text) => {
    native.on = true;
    storeFixture('benchmark');
    watchPlugin.status.mockResolvedValue({ supported: true, authorization });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    render(<App />);
    const sheet = await screen.findByRole('dialog', { name: 'Runs on your Apple Watch' });
    expect(within(sheet).getByText(text)).toBeTruthy();
  });

  it('asks about the Apple Watch only once the loading screen is over', async () => {
    native.on = true;
    splash.over = false;
    storeFixture('benchmark');
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    const { rerender } = render(<App />);
    await waitFor(() => expect(watchPlugin.status).toHaveBeenCalled());
    // What the watch answered is in the page
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const title = { name: 'Runs on your Apple Watch' };
    expect(screen.queryByRole('dialog', title)).toBeNull();
    splash.over = true;
    rerender(<App />);
    expect(screen.getByRole('dialog', title)).toBeTruthy();
  });

  it('asks about the Apple Watch only once there is a plan', async () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    appSettings.region.mockResolvedValue({ region: 'DE' });
    render(<App />);
    await waitFor(() => expect(watchPlugin.status).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Runs on your Apple Watch' })).toBeNull();
  });

  it('without a plan, asks about the Apple Watch once it is turned on in Settings', async () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    runImport.setEnabled.mockResolvedValue(undefined);
    appSettings.region.mockResolvedValue({ region: 'DE' });
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
    await waitFor(() => expect(watchPlugin.status).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const title = { name: 'Runs on your Apple Watch' };
    expect(screen.queryByRole('dialog', title)).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Workouts on your Watch' }));
    expect(await screen.findByRole('dialog', title)).toBeTruthy();
  });

  it('opens Your server on the phone app', async () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    appSettings.region.mockResolvedValue({ region: 'DE' });
    window.location.hash = '#/settings/server?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your server' })).toBeTruthy();
    expect(window.location.hash).toBe('#/settings/server?date=2026-12-11');
  });

  it('shows Settings for Your server in the browser and moves the address to Settings', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/settings/server?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#/settings?date=2026-12-11'));
  });

  it('asks about the Apple Watch after the first plan is created', async () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    appSettings.region.mockResolvedValue({ region: 'DE' });
    storeDraft(completeDraft('first'));
    window.location.hash = '#/setup/preview';
    render(<App />);
    await waitFor(() => expect(watchPlugin.status).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const title = { name: 'Runs on your Apple Watch' };
    expect(screen.queryByRole('dialog', title)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    expect(await screen.findByRole('dialog', title)).toBeTruthy();
  });

  it('keeps the treadmill choice of a past run and drops it once another changes', async () => {
    storeFixture('benchmark');
    const runs = fixturePlans.benchmark.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'run');
    const past = runs.filter((s) => s.date < '2026-12-11').at(-1);
    const next = runs.find((s) => s.date >= '2026-12-11');
    if (!past || !next) throw new Error('expected runs around today');
    const open = (id: string, date: string) => {
      cleanup();
      window.location.hash = `#/workout/${encodeURIComponent(id)}?date=${date}`;
      render(<App />);
      return screen.findByRole('button', { name: 'Treadmill' });
    };
    fireEvent.click(await open(past.id, past.date));
    expect((await open(past.id, past.date)).getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem(INDOOR_KEY) ?? '[]')).toEqual([past.id]);
    fireEvent.click(await open(next.id, next.date));
    expect(JSON.parse(localStorage.getItem(INDOOR_KEY) ?? '[]')).toEqual([next.id]);
  });

  it('shows Today for an unknown route', () => {
    storeFixture('benchmark');
    window.location.hash = '#/nope';
    render(<App />);
    expect(screen.getByRole('group', { name: 'Week' })).toBeTruthy();
  });

  it('opens on today when today is inside the plan', async () => {
    storeFixture('benchmark');
    render(<App />);
    expect(await dateLabel('Friday 11 December')).toBeTruthy();
  });

  it('keeps the date when switching tabs', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/today?date=2026-12-01';
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/plan?date=2026-12-01'));
    expect(await screen.findByRole('group', { name: 'Weeks' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plan' }).getAttribute('aria-current')).toBe('page');
  });

  it('still starts the first plan when it cannot be saved', async () => {
    const draft = JSON.stringify(completeDraft('first'));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === DRAFT_KEY ? draft : null),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => undefined,
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/setup/preview';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await dateLabel('Monday 14 December')).toBeTruthy();
    expect(
      screen.getByText(
        "Couldn't save on this device. This change will be lost when you close the app.",
      ),
    ).toBeTruthy();
  });

  it('with no plan the app opens on Today with Start a plan', async () => {
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Today');
    expect(screen.getByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Train for a race/ })).toBeNull();
    expect(screen.queryByText(SETUP_NOTICE)).toBeNull();
    await act(async () => undefined);
    expect(window.location.hash).toBe('#/today?date=2026-12-11');
  });

  // Without a plan no pass runs, so the failure is the one stored before the plan was lost
  it('with no plan Today says when the last Health import failed', async () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    appSettings.region.mockResolvedValue({ region: 'DE' });
    localStorage.setItem(IMPORT_FAILED_KEY, JSON.stringify({ at: '2026-12-11T09:30:00.000Z' }));
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    expect(
      await screen.findByText(/^Your runs couldn't be imported\. The last try was at /),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start a plan' })).toBeTruthy();
  });

  it("with no plan Today lists today's runs under Done today whatever day is in the address", async () => {
    localStorage.setItem(
      RUN_SUMMARIES_KEY,
      JSON.stringify([
        summarize({ ...runFixture, id: 'w1', date: '2026-12-11' } as RunRecord),
        summarize({ ...runFixture, id: 'w0', date: '2026-12-10' } as RunRecord),
      ]),
    );
    window.location.hash = '#/today?date=2026-12-10';
    render(<App />);
    const done = await screen.findByRole('region', { name: 'Done today' });
    expect(within(done).getAllByRole('listitem')).toHaveLength(1);
    expect(within(done).getByRole('link').getAttribute('href')).toMatch(/^#\/run\/w1/);
  });

  it('Start a plan opens setup at its first step', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    expect(await screen.findByRole('button', { name: /Train for a race/ })).toBeTruthy();
  });

  it('Start a plan on the empty Plan tab opens setup', async () => {
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('lists past plans on the empty Plan tab', async () => {
    storePastPlan();
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    const past = await screen.findByRole('region', { name: 'Past plans' });
    expect(within(past).getAllByRole('link')).toHaveLength(1);
  });

  it.each([
    ['#/activity?date=2026-12-11', 'Activity'],
    ['#/fitness?date=2026-12-11', 'Fitness'],
    ['#/settings?date=2026-12-11', 'Settings'],
  ])('with no plan, %s opens', async (hash, heading) => {
    window.location.hash = hash;
    render(<App />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(heading);
    await act(async () => undefined);
    expect(window.location.hash).toBe(hash);
  });

  it.each([
    '#/workout/x',
    '#/insights',
    '#/next',
    '#/weeks',
    '#/plans',
    '#/paces',
    '#/changes',
    '#/past/next/workout/x',
  ])('a link that needs a plan opens Today without one (%s)', async (path) => {
    window.location.hash = `${path}?date=2026-12-11`;
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-11'));
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
  });

  it('starts an example plan from the developer view without a plan', async () => {
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: 'Developer' }));
    fireEvent.click(await screen.findByRole('button', { name: /Marathon, 3:15/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedRequest()).toEqual(fixture('marathon315').request);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/today/));
  });

  it('has no developer view in the demo', async () => {
    vi.stubGlobal('__DEMO__', true);
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Developer' })).toBeNull();
  });

  it('opens a past plan without a current plan', async () => {
    storePastPlan();
    window.location.hash = '#/past/old?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('group', { name: 'Weeks' })).toBeTruthy();
    expect(window.location.hash).toBe('#/past/old?date=2026-12-11');
  });

  it('a training document without a chain from the server opens on the empty Plan tab', async () => {
    storeFixture('benchmark');
    const { chain, ...rest } = loadTrainingDocument(readWriteStorage, '2026-12-11').doc;
    expect(chain).toBeDefined();
    localStorage.clear();
    // As the server's replace writes it before the app restarts
    for (const [key, value] of documentKeys({
      ...rest,
      runs: [summarize(runFixture as RunRecord)],
    })) {
      localStorage.setItem(key, value);
    }
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(window.location.hash).toBe('#/plan?date=2026-12-11');
    fireEvent.click(screen.getByRole('link', { name: 'Activity' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Activity' })).toBeTruthy();
  });

  it.each([
    [false, 'done', 'Your data is deleted from this browser.'],
    [true, 'done', 'Your data is deleted from this iPhone.'],
    [
      true,
      'doneExceptWatch',
      'Your data is deleted from this iPhone. Workouts may still be on your Watch. Plan Says Run will keep trying to remove them.',
    ],
    [
      true,
      'doneExceptCalendar',
      "Your data is deleted from this iPhone. The calendar with your sessions may still be there, and so may the app's list of its entries. Plan Says Run will keep trying to remove both.",
    ],
    [
      true,
      'doneExceptWatchAndCalendar',
      "Your data is deleted from this iPhone. Workouts may still be on your Watch. The calendar with your sessions may still be on this iPhone, and so may the app's list of its entries. Plan Says Run will keep trying to remove them.",
    ],
  ] as const)(
    'after Delete my data Today says the data is deleted (native: %s, %s)',
    async (on, wiped, text) => {
      native.on = on;
      watchPlugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
      runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
      runImport.finished.mockResolvedValue(undefined);
      runImport.addListener.mockResolvedValue({ remove: async () => undefined });
      appSettings.region.mockResolvedValue({ region: 'DE' });
      render(<App wiped={wiped} />);
      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Start a plan' })).toBeTruthy();
      expect(window.location.hash).toBe('');
    },
  );

  it('after Delete my data also says that runs may still be at intervals.icu', async () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
    runImport.status.mockResolvedValue({ available: true, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    appSettings.region.mockResolvedValue({ region: 'DE' });
    // Without an access they can't be removed any more
    serverConnect.getKey.mockResolvedValue({});
    localStorage.setItem('plansays.intervals.removePending', '1');
    render(<App wiped="done" />);
    expect(
      await screen.findByText(
        'Your data is deleted from this iPhone. Runs of the next 14 days may still be in intervals.icu. You can delete them there.',
      ),
    ).toBeTruthy();
  });

  it.each(['#/plan?date=2026-12-11', '#/settings?date=2026-12-11', '#/activity?date=2026-12-11'])(
    'an unreadable plan shows its notice on every page without a plan (%s)',
    async (hash) => {
      localStorage.setItem(PLAN_KEY, 'garbage');
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      window.location.hash = hash;
      render(<App />);
      expect(await screen.findByText(SETUP_NOTICE)).toBeTruthy();
    },
  );

  it.each(['#/plan?date=2026-12-11', '#/settings?date=2026-12-11'])(
    'after Delete my data the notice shows once on every page without a plan (%s)',
    async (hash) => {
      window.location.hash = hash;
      render(<App wiped="done" />);
      expect(await screen.findAllByText('Your data is deleted from this browser.')).toHaveLength(1);
    },
  );

  it('shows the deleted notice once on Today', async () => {
    render(<App wiped="done" />);
    expect(await screen.findAllByText('Your data is deleted from this browser.')).toHaveLength(1);
  });

  it('says the data is deleted before it says a plan cannot be read', async () => {
    localStorage.setItem(PLAN_KEY, 'garbage');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<App wiped="done" />);
    expect(await screen.findByText('Your data is deleted from this browser.')).toBeTruthy();
    expect(screen.queryByText(SETUP_NOTICE)).toBeNull();
  });

  it('shows only that a delete could not be finished, and starts nothing', async () => {
    native.on = true;
    storeFixture('benchmark');
    window.location.hash = '#/setup/kind';
    render(<App wiped="failed" />);
    await act(async () => undefined);
    const notice = screen.getByRole('status');
    expect(notice.className).toBe('panel notice');
    within(notice).getByRole('heading', {
      level: 1,
      name: "Couldn't finish deleting your data. Reopen Plan Says Run to try again.",
    });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(window.location.hash).toBe('#/setup/kind');
    for (const plugin of [watchPlugin, runImport, appSettings]) {
      for (const method of Object.values(plugin)) expect(method).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['corrupt', PLAN_KEY, 'garbage'],
    [
      'a plan with an empty request',
      PLAN_KEY,
      JSON.stringify({ ...SAVED, plan: { ...fixturePlans.benchmark, request: {} }, history: [] }),
    ],
    [
      'a plan with a malformed session',
      PLAN_KEY,
      JSON.stringify({
        ...SAVED,
        plan: {
          ...fixturePlans.benchmark,
          weeks: fixturePlans.benchmark.weeks.map((w) => ({ ...w, sessions: [null] })),
        },
        history: [],
      }),
    ],
    ['not an object', PLAN_KEY, 'null'],
  ])('an unreadable plan shows its notice on Today (%s)', async (_case, key, stored) => {
    localStorage.setItem(key, stored);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText(SETUP_NOTICE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(window.location.hash).toBe('#/today?date=2026-12-11');
  });

  // The export has no place for a plan it cannot read: it lists it as missing. The plan stays on
  // the device, kept aside, also once a new plan replaces it
  it('with an unreadable plan Export everything keeps the runs and lists the plan as missing', async () => {
    localStorage.setItem(PLAN_KEY, '{broken');
    localStorage.setItem(
      RUN_SUMMARIES_KEY,
      JSON.stringify([summarize({ ...runFixture, id: 'w1' } as RunRecord)]),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:export';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    window.location.hash = '#/settings/data?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Export everything/ }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const [blob] = blobs;
    if (blob === undefined) throw new Error('expected the export');
    const exported = JSON.parse(await blob.text()) as {
      training: unknown;
      runs: { id: string }[];
      missing: { kind: string }[];
    };
    expect(exported.runs.map((r) => r.id)).toEqual(['w1']);
    expect(exported.training).toBeNull();
    expect(exported.missing).toContainEqual({ kind: 'plan' });
    expect(localStorage.getItem(REJECTED_KEY)).toBe('{broken');

    cleanup();
    storeDraft(completeDraft('first'));
    window.location.hash = '#/setup/preview';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/today/));
    expect(storedRequest()).toBeDefined();
    expect(localStorage.getItem(REJECTED_KEY)).toBe('{broken');
  });

  it('prefills setup from a stored plan that fails the engine checks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storeBrokenPlan();
    render(<App />);
    expect(await screen.findByText(SETUP_NOTICE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start a plan' }));
    // Setup saves its mode in an effect that can run after the notice appears
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toEqual({
        ...requestToDraft(fixture('benchmark').request),
        mode: 'first',
      }),
    );
    const race = await screen.findByRole('button', { name: /Train for a race/ });
    expect(race.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps an in-progress draft when the stored plan fails the engine checks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storeBrokenPlan();
    const draft = { v: 1, mode: 'first', kind: 'base' } as const;
    storeDraft(draft);
    render(<App />);
    expect(await screen.findByText(SETUP_NOTICE)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toEqual(draft);
  });

  it('reload keeps an applied change', async () => {
    const before = fixturePlans.benchmark;
    const after = fixturePlans.marathon315;
    localStorage.setItem(
      PLAN_KEY,
      JSON.stringify({
        ...SAVED,
        plan: after,
        history: [
          { id: 'e1', note: { kind: 'easeBackIn' }, appliedAt: '2026-12-10T08:00:00.000Z', before },
        ],
      }),
    );
    render(<App />);
    expect(await dateLabel('Monday 14 December')).toBeTruthy();
    expect(storedRequest()).toEqual(after.request);
  });

  it('undoing a change saves the plan from before it', async () => {
    const before = fixturePlans.benchmark;
    const after = fixturePlans.marathon315;
    localStorage.setItem(
      PLAN_KEY,
      JSON.stringify({
        ...SAVED,
        plan: after,
        history: [
          { id: 'e1', note: { kind: 'easeBackIn' }, appliedAt: '2026-12-10T08:00:00.000Z', before },
        ],
      }),
    );
    window.location.hash = '#/changes?date=2026-12-01';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(storedRequest()).toEqual(before.request);
    expect(
      (JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { history: unknown[] }).history,
    ).toEqual([]);
    expect(screen.getByText('No changes to undo.')).toBeTruthy();
  });

  it('opening the app after race day shows the recovery on Today', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    render(<App />);
    expect(await dateLabel('Monday 25 January')).toBeTruthy();
    expect(storedRequest()?.kind).toBe('recovery');
    const { entries } = loadArchive(localStorage);
    expect(entries.map((e) => [e.plan.request.kind, e.outcome])).toEqual([['race', 'completed']]);
  });

  it('switches to the recovery when the app comes back after race day', async () => {
    storeFixture('benchmark');
    render(<App />);
    expect(await dateLabel('Friday 11 December')).toBeTruthy();
    vi.setSystemTime(AFTER_RACE);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(storedRequest()?.kind).toBe('recovery');
  });

  describe('when the day changes with the app open', () => {
    const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
    const comeBack = (at: string) => {
      vi.setSystemTime(new Date(at));
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
    };

    it.each([
      ['opened without a date', '', ''],
      ['on the date of the day before', '#/today?date=2026-12-11', '#/today?date=2026-12-12'],
    ])('Today %s moves to the new day, without a step in the history', async (_, from, to) => {
      storeFixture('benchmark');
      window.location.hash = from;
      render(<App />);
      await dateLabel('Friday 11 December');
      const { length } = window.history;
      comeBack('2026-12-12T07:00:00');
      expect(heading()).toBe('Today');
      expect(await dateLabel('Saturday 12 December')).toBeTruthy();
      expect(window.location.hash).toBe(to);
      expect(window.history.length).toBe(length);
    });

    it('a chosen day stays, and is named from the new day', async () => {
      storeFixture('benchmark');
      window.location.hash = '#/today?date=2026-12-13';
      render(<App />);
      await waitFor(() => expect(heading()).toBe('Sunday'));
      comeBack('2026-12-12T07:00:00');
      expect(heading()).toBe('Tomorrow');
      expect(window.location.hash).toBe('#/today?date=2026-12-13');
    });

    it('another tab takes the new day along to Today', async () => {
      storeFixture('benchmark');
      window.location.hash = '#/plan?date=2026-12-11';
      render(<App />);
      comeBack('2026-12-12T07:00:00');
      expect(window.location.hash).toBe('#/plan?date=2026-12-12');
      fireEvent.click(screen.getByRole('link', { name: 'Today' }));
      await waitFor(() => expect(heading()).toBe('Today'));
    });

    it('keeps a page that was just opened and is not on screen yet', async () => {
      storeFixture('benchmark');
      window.location.hash = '#/today?date=2026-12-11';
      render(<App />);
      await dateLabel('Friday 11 December');
      // A view transition that never gets to its update, so the old page stays rendered
      const startViewTransition = vi.fn(() => ({
        ready: Promise.resolve(),
        skipTransition: () => undefined,
      }));
      Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        value: startViewTransition,
      });
      try {
        act(() => goToHash('#/workout/2026-12-12-run-1?date=2026-12-11'));
        expect(startViewTransition).toHaveBeenCalledOnce();
        expect(heading()).toBe('Today');
        comeBack('2026-12-12T07:00:00');
        expect(window.location.hash).toBe('#/workout/2026-12-12-run-1?date=2026-12-12');
        expect(screen.getByText('Sat 12 Dec 2026')).toBeTruthy();
      } finally {
        Reflect.deleteProperty(document, 'startViewTransition');
      }
    });

    it('moves on at midnight while it stays open, and to the recovery after race day', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2027-01-24T23:59:00'));
      storeFixture('benchmark');
      window.location.hash = '#/today?date=2027-01-24';
      render(<App />);
      expect(heading()).toBe('Today');
      act(() => void vi.advanceTimersByTime(60_000));
      expect(heading()).toBe('Today');
      expect(window.location.hash).toBe('#/today?date=2027-01-25');
      expect(storedRequest()?.kind).toBe('recovery');
      expect(screen.queryByText(/^This day is outside this plan/)).toBeNull();
    });

    it('shows the current week of the plan that takes over at midnight, not the one picked', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2027-01-03T23:59:00'));
      const { baseOpenEnded, half205Hilly } = fixturePlans;
      const base = newChainState(baseOpenEnded, newId(new Date()));
      const half = { ...half205Hilly.request, startDate: '2027-01-04' };
      saveChain(writeStorage, lineUp(base, half, '2027-01-03', 'km'));
      window.location.hash = '#/plan?date=2027-01-03';
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /^Week 2, / }));
      expect(screen.getByRole('list', { name: 'Week 2 days' })).toBeTruthy();
      act(() => void vi.advanceTimersByTime(60_000));
      expect(storedRequest()?.kind).toBe('race');
      expect(screen.getByRole('list', { name: 'Week 1 days' })).toBeTruthy();
    });

    it('closes a sheet of Plan as the next plan takes over at midnight', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2027-01-24T23:59:00'));
      storeFixture('benchmark');
      window.location.hash = '#/plan?date=2027-01-24';
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /^More ways to adjust/ }));
      fireEvent.click(screen.getByRole('button', { name: /^Tune-up race/ }));
      expect(screen.getByRole('dialog', { name: 'Add a tune-up race' })).toBeTruthy();
      act(() => void vi.advanceTimersByTime(60_000));
      expect(storedRequest()?.kind).toBe('recovery');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: 'Plan' })).toBeTruthy();
    });
  });

  it('the switch waits for the first import pass on native', async () => {
    vi.setSystemTime(AFTER_RACE);
    native.on = true;
    storeFixture('benchmark');
    const { benchmark } = fixturePlans;
    const run = benchmark.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'run' && s.date < '2027-01-24')
      .at(-1);
    if (run?.kind !== 'run') throw new Error('expected a run before the race');
    watchFinds({ session: run, workoutId: 'w1' });
    const found = await runImport.foundRuns();
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    let release: () => void = () => undefined;
    runImport.foundRuns.mockImplementation(
      () => new Promise((resolve) => (release = () => resolve(found))),
    );
    render(<App />);
    await waitFor(() => expect(runImport.foundRuns).toHaveBeenCalledOnce());
    expect(storedRequest()?.kind).toBe('race');
    expect(loadArchive(localStorage).entries).toEqual([]);

    release();
    await waitFor(() => expect(storedRequest()?.kind).toBe('recovery'));
    const [archived] = loadArchive(localStorage).entries;
    expect(archived && logFor(archived.plan, run.id)).toBeDefined();
  });

  it('sends the recovery workouts of the coming week to the watch on race day', async () => {
    vi.setSystemTime(new Date('2027-01-24T12:00:00'));
    native.on = true;
    storeFixture('benchmark');
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    render(<App />);
    await waitFor(() => expect(watchPlugin.replaceAll).toHaveBeenCalled());
    const { recovery } = raceChain();
    const first = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (first === undefined) throw new Error('expected a recovery run');
    const sent = watchPlugin.replaceAll.mock.calls.at(-1)?.[0] as {
      workouts: { sessionId: string }[];
    };
    expect(sent.workouts.map((w) => w.sessionId)).toContain(first.id);
  });

  it('keeps a watch run logged in the recovery before the race plan ends', async () => {
    const { recovery } = raceChain();
    const run = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('expected a recovery run');
    vi.setSystemTime(new Date(`${run.date}T18:00:00`));
    native.on = true;
    storeFixture('benchmark');
    watchFinds({ session: run, workoutId: 'w1' });
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    render(<App />);
    await waitFor(() => expect(runImport.markHandled).toHaveBeenCalled());
    // The pass logs the run in the follower, then the chain moves on to it
    await waitFor(() => expect(storedChain().plan.request.kind).toBe('recovery'));
    const stored = storedChain();
    expect(logFor(stored.plan, run.id)).toMatchObject({ status: 'done', runId: 'w1' });
    expect(stored.history).toEqual([]);
  });

  it('an Adjust change rebuilds the recovery that follows the race', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Race time/ }));
    fireEvent.click(screen.getByRole('button', { name: '10K' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '48:30' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    const next = storedChain().next?.plan;
    expect(next?.request.kind).toBe('recovery');
    expect(next?.request.startDate).toBe('2027-01-25');
    expect(next?.request.fitness.results).toEqual([
      { distanceM: 10000, timeS: 2910, date: '2026-12-06' },
    ]);
  });

  it('a late ease back in with a goal time links its preview to Change goal time', async () => {
    // Nothing done since the plan started on 23 Nov: 19 days off
    const withGoal = setGoalTime(fixturePlans.benchmark, 3000).proposed;
    saveChain(writeStorage, newChainState(withGoal, newId(new Date())));
    render(<App />);
    await dateLabel('Friday 11 December');
    fireEvent.click(screen.getByRole('button', { name: 'Ease back in' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    expect(
      within(preview).getByText(
        'This leaves little time before race day. Consider a slower goal time.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(preview).getByRole('button', { name: 'Change goal time' }));
    expect(screen.queryByRole('dialog', { name: 'Proposed change' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Goal time' })).toBeTruthy();
  });

  it.each([
    [
      'another screen',
      '#/plan?date=2026-12-11',
      '#/today?date=2026-12-11',
      ['Not feeling 100%', 'Preview change'],
    ],
    [
      'another workout',
      '#/workout/2026-12-26-run-1?date=2026-12-11',
      '#/workout/2026-12-12-run-1?date=2026-12-11',
      ['More', /^Move to another day/, /^Friday 25 Dec/],
    ],
  ])('a notification that opens %s closes the change preview', async (_, from, to, presses) => {
    storeFixture('benchmark');
    window.location.hash = from;
    render(<App />);
    for (const name of presses) fireEvent.click(await screen.findByRole('button', { name }));
    expect(screen.getByRole('dialog', { name: 'Proposed change' })).toBeTruthy();
    act(() => goToHash(to));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Nor does it come back with the page it was made on
    act(() => goToHash(from));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedChain().history).toHaveLength(0);
  });

  it('a notification that opens another screen closes the goal time sheet', async () => {
    const withGoal = setGoalTime(fixturePlans.benchmark, 3000).proposed;
    saveChain(writeStorage, newChainState(withGoal, newId(new Date())));
    render(<App />);
    await dateLabel('Friday 11 December');
    fireEvent.click(screen.getByRole('button', { name: 'Ease back in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change goal time' }));
    expect(screen.getByRole('dialog', { name: 'Goal time' })).toBeTruthy();
    act(() => goToHash('#/workout/2026-12-12-run-1'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a late ease back in without a goal time expects a slower race', async () => {
    storeFixture('benchmark');
    render(<App />);
    await dateLabel('Friday 11 December');
    fireEvent.click(screen.getByRole('button', { name: 'Ease back in' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    expect(
      within(preview).getByText(
        'This leaves little time before race day. Expect a slower race than planned.',
      ),
    ).toBeTruthy();
    expect(within(preview).queryByRole('button', { name: 'Change goal time' })).toBeNull();
  });

  it('offers to ease back in only once the launch Health import has ended', async () => {
    // Nothing done since the plan started on 23 Nov: 19 days off
    native.on = true;
    storeFixture('benchmark');
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    let release: () => void = () => undefined;
    runImport.foundRuns.mockImplementation(
      () =>
        new Promise(
          (resolve) => (release = () => resolve({ runs: [], failed: 0, unreadable: [] })),
        ),
    );
    render(<App />);
    await dateLabel('Friday 11 December');
    await waitFor(() => expect(runImport.foundRuns).toHaveBeenCalledOnce());
    expect(screen.queryByText('Ease back in?')).toBeNull();
    release();
    expect(await screen.findByText('Ease back in?')).toBeTruthy();
  });

  it('undo rebuilds the follower', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Race time/ }));
    fireEvent.click(screen.getByRole('button', { name: '10K' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '48:30' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    await openChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(storedChain().next?.plan.request.fitness).toEqual(
      fixturePlans.benchmark.nextPlan?.fitness,
    );
  });

  it('has no developer view while the stored plan could not be read, until a new plan', async () => {
    localStorage.setItem(PLAN_KEY, 'garbage');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storeDraft(completeDraft('first'));
    window.location.hash = '#/settings/developer';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Developer' })).toBeNull();
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/settings\?/));
    expect(localStorage.getItem(PLAN_KEY)).toBe('garbage');

    act(() => goToHash('#/setup/preview'));
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    act(() => goToHash('#/settings'));
    expect(await screen.findByRole('link', { name: 'Developer' })).toBeTruthy();
  });

  it('picking another plan archives the current one as abandoned', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/settings/developer';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new plan' }));
    expect(storedRequest()).toEqual(fixture('marathon315').request);
    const { entries } = loadArchive(localStorage);
    expect(entries.map((e) => [e.plan.request, e.outcome])).toEqual([
      [fixture('benchmark').request, 'abandoned'],
    ]);
    expect(storedChain().next?.plan.request.kind).toBe('recovery');
  });

  it('keeps the current plan when the replace is not confirmed', async () => {
    storeFixture('benchmark');
    const stored = localStorage.getItem(PLAN_KEY);
    window.location.hash = '#/settings/developer';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    const confirm = screen.getByRole('dialog', { name: 'Start a new plan?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(PLAN_KEY)).toBe(stored);
    expect(loadArchive(localStorage).entries).toEqual([]);
  });

  it('keeps the current plan when it cannot be archived', async () => {
    storeFixture('benchmark');
    fullArchive();
    window.location.hash = '#/settings/developer';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new plan' }));
    expect(storedRequest()).toEqual(fixture('benchmark').request);
    // The new plan opens, kept in memory until the archive can be written
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(screen.getAllByRole('status').map((n) => n.textContent)).toContain(
      ARCHIVE_FAILED_NOTICE,
    );
  });

  it('says when the finished race plan cannot be archived and keeps it', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    fullArchive();
    render(<App />);
    expect((await screen.findByRole('status')).textContent).toBe(ARCHIVE_FAILED_NOTICE);
    expect(storedRequest()?.kind).toBe('race');
  });

  it('an unreadable archive list does not hold back the switch after the race', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    localStorage.setItem(ARCHIVE_KEY, 'not json');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<App />);
    await waitFor(() => expect(storedRequest()?.kind).toBe('recovery'));
    expect(screen.queryByText(ARCHIVE_FAILED_NOTICE)).toBeNull();
    expect(loadArchive(localStorage).entries.map((e) => e.plan.request.kind)).toEqual(['race']);
  });

  it('lists the finished race under Your plans and opens it and its workouts read-only', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    window.location.hash = '#/plans';
    render(<App />);
    const past = await screen.findByRole('region', { name: 'Past' });
    const [row] = within(past).getAllByRole('link');
    if (!row) throw new Error('expected a past plan');
    expect(row.textContent).toContain('Completed');
    fireEvent.click(row);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/past\//));
    expect(await screen.findByRole('heading', { level: 1, name: '10\u00a0km race' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More ways to adjust' })).toBeNull();
    const pastHash = window.location.hash;
    const first = fixturePlans.benchmark.weeks[0]?.sessions[0];
    if (!first) throw new Error('expected a session');
    const session = screen
      .getAllByRole('link')
      .find((a) => a.getAttribute('href')?.includes(`/workout/${first.id}?`));
    if (!session) throw new Error('expected a link to the first session');
    fireEvent.click(session);
    await waitFor(() => expect(window.location.hash).toContain('/workout/'));
    const back = await screen.findByRole('link', { name: 'Back to Past plan' });
    expect(screen.queryByRole('button', { name: /^(Log run|Edit)$/ })).toBeNull();
    expect(back.getAttribute('href')).toBe(pastHash);
  });

  it('a past plan stopped halfway shows no missed run after that day', () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('baseOpenEnded');
    archivePlan(readWriteStorage, {
      id: 'old',
      plan: fixturePlans.benchmark,
      history: [],
      outcome: 'abandoned',
      archivedAt: new Date(2026, 11, 10, 18).toISOString(),
      raceResult: { distanceM: 10_000, timeS: 2980, date: '2027-01-24' },
    });
    window.location.hash = '#/past/old';
    render(<App />);
    expect(screen.getByRole('link', { name: /^Tuesday 8 December, .*, missed$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Saturday 12 December, .*, planned$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('a past plan shows its runs that wait for treadmill speeds, not those of the plan after it', () => {
    storeFixture('baseOpenEnded');
    archivePlan(readWriteStorage, {
      id: 'old',
      plan: fixturePlans.benchmark,
      history: [],
      outcome: 'abandoned',
      archivedAt: new Date(2026, 11, 10, 18).toISOString(),
    });
    // Plans give the runs of a day the same id
    const treadmill = [
      { planId: 'old', plannedId: '2026-12-08-run-1', date: '2026-12-08' },
      {
        planId: storedChain().currentId,
        plannedId: '2026-12-12-run-1',
        date: '2026-12-12',
      },
    ];
    localStorage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill }));
    window.location.hash = '#/past/old';
    render(<App />);
    expect(screen.getByRole('link', { name: /^Tuesday 8 December, .*, recorded$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Saturday 12 December, .*, planned$/ })).toBeTruthy();
  });

  it('the row of the next plan opens the recovery read-only', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plans?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: 'Recovery, 1 week' }));
    await waitFor(() => expect(window.location.hash).toBe('#/next?date=2026-12-11'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Recovery plan' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More ways to adjust' })).toBeNull();
  });

  it('says when a past plan or the next plan is not there', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storeFixture('baseOpenEnded');
    window.location.hash = '#/past/nope';
    const { unmount } = render(<App />);
    const missing = screen
      .getByRole('heading', { level: 1, name: "This plan isn't in Past plans." })
      .closest('section');
    expect(missing?.className).toBe('panel notice');
    const link = within(missing ?? document.body).getByRole('link', { name: 'Plan' });
    expect(link.className).toBe('button button-primary');
    expect(link.getAttribute('href')).toBe('#/plan?date=2026-12-14');
    unmount();
    window.location.hash = '#/next';
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'No plan follows this one yet.' }),
    ).toBeTruthy();
  });

  it('says when a past plan is there but cannot be read', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storeFixture('baseOpenEnded');
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(['old']));
    localStorage.setItem(`${ARCHIVE_KEY}.old`, '{"id":"old"');
    window.location.hash = '#/past/old';
    render(<App />);
    expect(screen.getByText("This plan couldn't be read.")).toBeTruthy();
  });

  it('says on Your plans, and on its row on Plan, when past plans could not be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    storeFixture('baseOpenEnded');
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(['old']));
    window.location.hash = '#/plan';
    const { unmount } = render(<App />);
    fireEvent.click(
      screen.getByRole('link', { name: "Your plans Some past plans couldn't be read." }),
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Your plans' })).toBeTruthy();
    expect(screen.getByText("Some past plans couldn't be read.")).toBeTruthy();
    unmount();
    localStorage.setItem(ARCHIVE_KEY, 'not json');
    render(<App />);
    expect(await screen.findByText("Past plans couldn't be read.")).toBeTruthy();
  });

  it('says when the lined-up plan could not be restored', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lined = { ...draftToRequest(completeDraft('next')), startDate: '2027-13-01' };
    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      lined,
    });
    window.location.hash = '#/today';
    render(<App />);
    expect(screen.getByRole('status').textContent).toBe(
      "Your lined-up plan couldn't be restored. The start date isn't valid. Pick another one.",
    );
  });

  it('removes the lined-up plan from Your plans', async () => {
    const { runWalkFirstTimer } = fixturePlans;
    const chain = lineUp(
      rebuildNext(newChainState(fixturePlans.benchmark, newId(new Date())), 'km'),
      {
        ...runWalkFirstTimer.request,
        startDate: '2027-02-01',
      },
      '2026-12-11',
      'km',
    );
    saveChain(writeStorage, chain);
    window.location.hash = '#/plans?date=2026-12-11';
    render(<App />);
    const next = await screen.findByRole('region', { name: 'Next' });
    fireEvent.click(within(next).getByRole('button', { name: 'Remove' }));
    expect((JSON.parse(localStorage.getItem(PLAN_KEY) ?? '{}') as { lined?: unknown }).lined).toBe(
      undefined,
    );
    expect(within(next).getByRole('button', { name: 'Set up next plan' })).toBeTruthy();
  });

  it('Change opens setup prefilled from the lined-up plan', async () => {
    const { runWalkFirstTimer } = fixturePlans;
    const chain = lineUp(
      rebuildNext(newChainState(fixturePlans.benchmark, newId(new Date())), 'km'),
      {
        ...runWalkFirstTimer.request,
        startDate: '2027-02-01',
      },
      '2026-12-11',
      'km',
    );
    saveChain(writeStorage, chain);
    window.location.hash = '#/plans?date=2026-12-11';
    render(<App />);
    const next = await screen.findByRole('region', { name: 'Next' });
    fireEvent.click(within(next).getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as SetupDraft;
    expect(draft.kind).toBe('runWalk');
    expect(draft.mode).toBe('next');
  });

  it('Set up next plan opens setup', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plans?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up next plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it.each(['New plan', 'Set up next plan'])(
    'closing setup opened with %s on Your plans goes back there',
    async (name) => {
      storeFixture('benchmark');
      window.location.hash = '#/plans?date=2026-12-11';
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name }));
      fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'Your plans' })).toBeTruthy();
      expect(window.location.hash).toBe('#/plans?date=2026-12-11');
      expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    },
  );

  it.each(['#/plan', '#/weeks'])('shows start times and the race result on %s', async (hash) => {
    const { benchmark } = fixturePlans;
    const run = benchmark.weeks.at(-1)?.sessions.find((x) => x.kind === 'run');
    if (!run) throw new Error('expected a run in the last week');
    saveChain(writeStorage, {
      ...newChainState(benchmark, newId(new Date())),
      raceResult: { distanceM: 10_000, timeS: 2980, date: '2027-01-24' },
    });
    localStorage.setItem(START_TIMES_KEY, JSON.stringify({ [run.id]: '18:00' }));
    window.location.hash = hash;
    render(<App />);
    if (hash === '#/plan') fireEvent.click(screen.getByRole('button', { name: /^Week 9, / }));
    expect(await screen.findByRole('link', { name: /, 18:00, planned$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('closing setup opened on Plan goes back to the week picked', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Week 8, / }));
    fireEvent.click(screen.getByRole('button', { name: 'New plan' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('list', { name: 'Week 8 days' })).toBeTruthy();
  });

  it('redirects a step the draft cannot open to the first incomplete step', async () => {
    window.location.hash = '#/setup/preview';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('resumes a stored draft', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, mode: 'first', kind: 'race' }));
    window.location.hash = '#/setup/preview';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
  });

  it('discards a stored draft of another version and starts at kind', async () => {
    localStorage.setItem(DRAFT_KEY, '{ "v": 2, "kind": "race" }');
    window.location.hash = '#/setup/race';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('discards a stored draft of the right version but the wrong shape', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, mode: 'first', kind: 'bogus' }));
    window.location.hash = '#/setup/race';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    expect(await screen.findByRole('button', { name: /Train for a race/ })).toBeTruthy();
  });

  it('asks for the start date again when a resumed draft starts in the past', async () => {
    storeDraft({ ...completeDraft('first'), startDate: '2026-12-07' });
    window.location.hash = '#/setup/preview';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/start'));
    expect(await screen.findByRole('group', { name: 'Start date' })).toBeTruthy();
    expect(localStorage.getItem(PLAN_KEY)).toBeNull();
  });

  it('offers Close on a stored first-plan draft when a plan exists', async () => {
    storeFixture('benchmark');
    storeDraft({ v: 1, mode: 'first', kind: 'base' });
    window.location.hash = '#/setup/base';
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('offers Close on a stored new-plan draft when no plan exists', async () => {
    storeDraft({ v: 1, mode: 'new', kind: 'base' });
    window.location.hash = '#/setup/base';
    render(<App />);
    expect(await screen.findByRole('group', { name: 'Length' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('advances from the kind step and saves the draft', async () => {
    window.location.hash = '#/setup/kind';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Train for a race/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toMatchObject({ kind: 'race' });
  });

  it('discards a new plan draft on Close and keeps the stored plan', async () => {
    storeFixture('benchmark');
    const stored = localStorage.getItem(PLAN_KEY);
    window.location.hash = '#/setup/kind';
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Build a base/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/base'));
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy());
    expect(window.location.hash).toBe('#/plan');
    expect(localStorage.getItem(PLAN_KEY)).toBe(stored);
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    unmount();

    window.location.hash = '#/setup/base';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    const base = await screen.findByRole('button', { name: /Build a base/ });
    expect(base.getAttribute('aria-pressed')).toBe('false');
  });

  it('still advances from the kind step when the draft cannot be saved', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/setup/kind';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Train for a race/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Which race?'),
    );
  });

  it('shows Plan without a plan when storage cannot be read', async () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(window.location.hash).toBe('#/plan?date=2026-12-01');
  });

  it('uses the default date when the date is malformed', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/today?date=abc';
    render(<App />);
    expect(await dateLabel('Friday 11 December')).toBeTruthy();
  });

  it('says a session is not in the plan, with an impossible date replaced by the default', () => {
    storeFixture('benchmark');
    window.location.hash = '#/workout/nope?date=2027-02-30';
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 1, name: "This session isn't in the current plan." }),
    ).toBeTruthy();
    const page = within(screen.getByRole('main'));
    expect(page.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe(
      '#/today?date=2026-12-11',
    );
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });

  it('walks a complete draft from kind to Create and lands on Today', async () => {
    const draft = completeDraft('first');
    storeDraft(draft);
    window.location.hash = '#/setup/kind';
    render(<App />);
    const steps = ['race', 'you', 'week', 'fitness', 'start', 'strength', 'style', 'preview'];
    for (const [i, step] of steps.entries()) {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      await waitFor(() => expect(window.location.hash).toBe(`#/setup/${step}`));
      await waitFor(() =>
        expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(String(i + 2)),
      );
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await dateLabel('Monday 14 December')).toBeTruthy();
    expect(storedRequest()).toEqual(draftToRequest(draft));
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  });

  it('New plan asks before archiving the current plan as abandoned', async () => {
    storeFixture('benchmark');
    const stored = localStorage.getItem(PLAN_KEY);
    const draft = completeDraft('new');
    storeDraft(draft);
    window.location.hash = '#/setup/preview';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    const confirm = screen.getByRole('dialog', { name: 'Start a new plan?' });
    expect(confirm.textContent).toContain(
      'Your current plan will be kept under Past plans as abandoned.',
    );
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.hash).toBe('#/setup/preview');
    expect(localStorage.getItem(PLAN_KEY)).toBe(stored);
    expect(loadArchive(localStorage).entries).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Create plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await dateLabel('Monday 14 December')).toBeTruthy();
    expect(storedRequest()).toEqual(draftToRequest(draft));
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    const { entries } = loadArchive(localStorage);
    expect(entries.map((e) => [e.plan.request, e.outcome])).toEqual([
      [fixture('benchmark').request, 'abandoned'],
    ]);
  });

  it('a treadmill run waiting for its speeds stays with the plan it was run in', async () => {
    vi.setSystemTime(new Date('2026-12-14T12:00:00'));
    storeFixture('benchmark');
    const oldId = storedChain().currentId;
    const todays = fixturePlans.benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date === '2026-12-14');
    if (!todays) throw new Error('expected a run today');
    localStorage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: [{ planId: oldId, plannedId: todays.id, date: todays.date }],
      }),
    );
    storeDraft(completeDraft('new'));
    window.location.hash = '#/setup/preview';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start new plan' }));
    expect(await dateLabel('Monday 14 December')).toBeTruthy();
    const { plan } = storedChain();
    expect(findSession(plan, todays.id)?.kind).toBe('run');
    expect(screen.queryByRole('button', { name: 'Add your treadmill speeds' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Log run' })).toBeTruthy();
    cleanup();

    window.location.hash = `#/past/${oldId}`;
    render(<App />);
    expect(screen.getByRole('link', { name: /^Monday 14 December, .*, recorded$/ })).toBeTruthy();
  });

  it('replaces a fallback base without asking, as it is kept as completed', async () => {
    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    });
    window.location.hash = '#/settings/developer';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedRequest()).toEqual(fixture('marathon315').request);
    expect(loadArchive(localStorage).entries.map((e) => e.outcome)).toEqual(['completed']);
  });

  it('lining up during a race plan fixes its start after the recovery', async () => {
    storeFixture('benchmark');
    const stored = storedChain();
    const built = rebuildNext(newChainState(fixturePlans.benchmark, newId(new Date())), 'km');
    const start = followerStart(built.current.plan, built.next?.plan);
    if (start === undefined) throw new Error('expected a follower start');
    window.location.hash = '#/plans';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Set up next plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toEqual({
      ...requestToDraft(fixture('benchmark').request),
      mode: 'next',
      startDate: start,
    });
    cleanup();
    // As between tests (setup.ts): happy-dom would copy this entry's state to the next one
    history.replaceState(null, '');

    // A draft finished with another start date still starts after the recovery
    const draft: SetupDraft = {
      ...completeDraft('next'),
      race: { name: 'Summer 10K', date: '2027-04-25', distance: '10k', elevation: 'flat' },
    };
    storeDraft(draft);
    window.location.hash = '#/setup/start';
    render(<App />);
    expect(await screen.findByText(text.format.date(start, 'long'))).toBeTruthy();
    window.location.hash = '#/setup/preview';
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const chain = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
      plan: Plan;
      lined?: { startDate: string; race?: { name?: string } };
    };
    expect(chain.plan).toEqual(stored.plan);
    expect(chain.lined?.startDate).toBe(start);
    expect(chain.lined?.race?.name).toBe('Summer 10K');
    expect(loadArchive(localStorage).entries).toEqual([]);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/plan/));
  });

  it('a plan lined up on a fallback base from tomorrow takes over then and completes the base', async () => {
    vi.setSystemTime(new Date('2026-12-21T12:00:00'));
    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    });
    const draft: SetupDraft = { ...completeDraft('next'), startDate: '2026-12-22' };
    storeDraft(draft);
    window.location.hash = '#/setup/preview';
    const { unmount } = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedRequest()?.kind).toBe('base');
    unmount();

    vi.setSystemTime(new Date('2026-12-22T08:00:00'));
    window.location.hash = '#/today';
    render(<App />);
    await waitFor(() => expect(storedRequest()).toEqual(draftToRequest(draft)));
    expect(loadArchive(localStorage).entries.map((e) => [e.plan.request.kind, e.outcome])).toEqual([
      ['base', 'completed'],
    ]);
  });

  it('lining up a plan on easy running drops treadmill choices on base days it takes over', async () => {
    vi.setSystemTime(new Date('2026-12-21T12:00:00'));
    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    });
    // The lined-up plan runs on Mondays too, so its first Monday has the base session's id
    localStorage.setItem(INDOOR_KEY, JSON.stringify(['2026-12-21-run-1', '2026-12-28-run-1']));
    storeDraft({ ...completeDraft('next'), startDate: '2026-12-24' });
    window.location.hash = '#/setup/preview';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/plan/));
    expect(storedChain().next?.plan.weeks[1]?.sessions[0]?.id).toBe('2026-12-28-run-1');
    expect(JSON.parse(localStorage.getItem(INDOOR_KEY) ?? 'null')).toEqual(['2026-12-21-run-1']);
  });

  it('asks for the start again when midnight passes before a plan lined up for tomorrow is created', async () => {
    vi.setSystemTime(new Date('2026-12-21T23:50:00'));
    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    });
    storeDraft({ ...completeDraft('next'), startDate: '2026-12-22' });
    window.location.hash = '#/setup/preview';
    render(<App />);
    const create = await screen.findByRole('button', { name: 'Create plan' });
    vi.setSystemTime(new Date('2026-12-22T00:10:00'));
    const { length } = history;
    fireEvent.click(create);
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/setup\/start/));
    // As any redirect: at once, and not a page to go back from
    expect(history.length).toBe(length);
    expect(await screen.findByRole('heading', { name: 'When do you start?' })).toBeTruthy();
    expect((storedChain() as StoredChain & { lined?: unknown }).lined).toBeUndefined();
  });

  it('a run logged today on easy running stays on the base after lining up a plan', async () => {
    const base = fixturePlans.baseOpenEnded;
    const run = base.weeks
      .flatMap((w) => w.sessions)
      .find((s): s is RunSession => s.kind === 'run' && s.date >= '2026-12-21');
    if (!run) throw new Error('expected a run');
    vi.setSystemTime(new Date(`${run.date}T12:00:00`));
    const logged = logSession(
      base,
      { sessionId: run.id, date: run.date, status: 'done' },
      run.date,
    );
    saveChain(writeStorage, { ...newChainState(logged, newId(new Date())), fallback: true });
    const tomorrow = addDays(run.date, 1);
    storeDraft({
      ...completeDraft('next'),
      race: { name: 'Spring 10K', date: '2027-03-14', distance: '10k', elevation: 'flat' },
      startDate: tomorrow,
    });
    window.location.hash = '#/setup/preview';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/plan/));
    const stored = storedChain();
    expect(stored.plan.request.kind).toBe('base');
    expect(logFor(stored.plan, run.id)?.status).toBe('done');
    expect(stored.next?.plan.request.startDate).toBe(tomorrow);
    act(() => {
      window.location.hash = `#/today?date=${run.date}`;
    });
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: `${text.runName(run.nameId)}\n${unbroken(text.plan.session.size(run, 'km'))}`,
      }),
    ).toBeTruthy();
  });

  it('the goal card shows only on a fallback base and stays dismissed', async () => {
    saveChain(writeStorage, newChainState(fixturePlans.baseOpenEnded, newId(new Date())));
    window.location.hash = '#/today';
    const { unmount } = render(<App />);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('region', { name: 'Pick your next goal' })).toBeNull();
    unmount();

    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    });
    render(<App />);
    const card = await screen.findByRole('region', { name: 'Pick your next goal' });
    fireEvent.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'Pick your next goal' })).toBeNull();
    expect(
      (JSON.parse(localStorage.getItem(PLAN_KEY) ?? '{}') as { goalDismissed: boolean })
        .goalDismissed,
    ).toBe(true);
    cleanup();
    render(<App />);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('region', { name: 'Pick your next goal' })).toBeNull();
  });

  it('the goal card opens setup for the next plan', async () => {
    saveChain(writeStorage, {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    });
    window.location.hash = '#/today';
    render(<App />);
    const card = await screen.findByRole('region', { name: 'Pick your next goal' });
    fireEvent.click(within(card).getByRole('button', { name: 'Set up next plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    const stored = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as SetupDraft;
    expect(stored.mode).toBe('next');
    expect(stored.startDate).toBeUndefined();
  });

  it("a goal-race result entered on race day reaches the recovery's follower", async () => {
    vi.setSystemTime(new Date('2027-01-24T20:00:00'));
    storeFixture('benchmark');
    const race = raceSession(fixturePlans.benchmark);
    if (!race) throw new Error('expected a race');
    window.location.hash = `#/workout/${race.id}`;
    const { unmount } = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    const result = { distanceM: race.distanceM, timeS: 2970, date: race.date };
    const onRace = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as StoredChain & {
      raceResult?: unknown;
    };
    expect(onRace.raceResult).toEqual(result);
    expect(onRace.next?.plan.request.fitness.results).toContainEqual(result);
    act(() => {
      window.location.hash = `#/today?date=${race.date}`;
    });
    expect(await screen.findByRole('button', { name: /^Sunday 24 January.*, done$/ })).toBeTruthy();
    unmount();

    vi.setSystemTime(AFTER_RACE);
    window.location.hash = '#/today';
    render(<App />);
    await screen.findByRole('navigation', { name: 'Main' });
    const onRecovery = storedChain();
    expect(onRecovery.plan.request.kind).toBe('recovery');
    expect(onRecovery.next?.plan.request.fitness.results).toContainEqual(result);
    expect(screen.queryByRole('button', { name: 'Add your race result' })).toBeNull();
  });

  it('during recovery Today asks for the race result once', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    window.location.hash = '#/today';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your race result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    expect((within(sheet).getByLabelText('Date') as HTMLInputElement).value).toBe('2027-01-24');
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    const result = { distanceM: 10000, timeS: 2970, date: '2027-01-24' };
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as StoredChain & {
      raceResult?: unknown;
    };
    expect(stored.raceResult).toEqual(result);
    expect(stored.next?.plan.request.fitness.results).toContainEqual(result);
    expect(screen.queryByRole('button', { name: 'Add your race result' })).toBeNull();
  });

  it('a race result entered during recovery shows on the race plan under Your plans', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    window.location.hash = '#/today';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your race result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    act(() => {
      window.location.hash = '#/plans';
    });
    const past = await screen.findByRole('region', { name: 'Past' });
    const [row] = within(past).getAllByRole('link');
    expect(row?.textContent).toContain(`Race ${text.format.raceTime(2970)}`);
  });

  const RESULT_UNARCHIVED =
    "Your result is saved on your plan but couldn't be added to Past plans.";
  const enterRaceResult = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add your race result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
  };

  it('says when a result given during a recovery with no race plan behind it misses Past plans', async () => {
    vi.setSystemTime(AFTER_RACE);
    saveChain(writeStorage, newChainState(raceChain().recovery, newId(new Date())));
    window.location.hash = '#/today';
    render(<App />);
    await enterRaceResult();
    expect(screen.getByRole('status').textContent).toBe(RESULT_UNARCHIVED);
    expect((storedChain() as StoredChain & { raceResult?: unknown }).raceResult).toBeDefined();
  });

  it('drops the missed Past plans notice once the recovery is over', async () => {
    vi.setSystemTime(AFTER_RACE);
    saveChain(writeStorage, newChainState(raceChain().recovery, newId(new Date())));
    window.location.hash = '#/today';
    render(<App />);
    await enterRaceResult();
    expect(screen.getByRole('status').textContent).toBe(RESULT_UNARCHIVED);
    vi.setSystemTime(new Date(AFTER_RACE.getTime() + 60 * 24 * 3600 * 1000));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(storedChain().plan.request.kind).toBe('base'));
    expect(screen.queryByText(RESULT_UNARCHIVED)).toBeNull();
  });

  it('says when a result given during the recovery cannot be added to the archived race plan', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    window.location.hash = '#/today';
    render(<App />);
    await screen.findByRole('button', { name: 'Add your race result' });
    expect(loadArchive(localStorage).entries).toHaveLength(1);
    fullArchive();
    await enterRaceResult();
    expect(screen.getByRole('status').textContent).toBe(RESULT_UNARCHIVED);
  });

  it('says a result given during the recovery is unsaved when its plan cannot be written either', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    window.location.hash = '#/today';
    render(<App />);
    await screen.findByRole('button', { name: 'Add your race result' });
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key.startsWith(ARCHIVE_KEY) || key === PLAN_KEY) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      setItem(key, value);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await enterRaceResult();
    const statuses = screen.getAllByRole('status').map((n) => n.textContent);
    expect(statuses).toContain(
      "Couldn't save on this device. This change will be lost when you close the app.",
    );
    expect(statuses).not.toContain(RESULT_UNARCHIVED);
  });

  it('keeps the archive notice for a result given while the race plan is not archived yet', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    const stored = localStorage.getItem(PLAN_KEY);
    fullArchive();
    window.location.hash = '#/today';
    render(<App />);
    const statuses = () => screen.getAllByRole('status').map((n) => n.textContent);
    await waitFor(() => expect(statuses()).toContain(ARCHIVE_FAILED_NOTICE));
    const shown = statuses();
    await enterRaceResult();
    expect(statuses()).toEqual(shown);
    expect(screen.queryByText(RESULT_UNARCHIVED)).toBeNull();
    expect(localStorage.getItem(PLAN_KEY)).toBe(stored);
  });

  it('clears the archive notice once a race result saves the plan held back behind it', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    fullArchive();
    window.location.hash = '#/today';
    render(<App />);
    await waitFor(() =>
      expect(screen.getAllByRole('status').map((n) => n.textContent)).toContain(
        ARCHIVE_FAILED_NOTICE,
      ),
    );
    vi.mocked(localStorage.setItem).mockRestore();
    await enterRaceResult();
    expect(screen.queryByText(ARCHIVE_FAILED_NOTICE)).toBeNull();
    expect(loadArchive(localStorage).entries).toHaveLength(1);
    expect(storedChain().plan.request.kind).toBe('recovery');
  });

  it('opens New plan prefilled without dates and keeps the plan on Close', async () => {
    storeFixture('benchmark');
    const stored = localStorage.getItem(PLAN_KEY);
    storeDraft({ v: 1, mode: 'first', kind: 'base' });
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'New plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toEqual(
      requestToDraft(fixture('benchmark').request),
    );
    const race = await screen.findByRole('button', { name: /Train for a race/ });
    expect(race.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
    expect(((await screen.findByLabelText('Date')) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '10K' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy());
    expect(localStorage.getItem(PLAN_KEY)).toBe(stored);
  });
  describe('with a preview open when an import pass ends', () => {
    const day = '2026-12-12';
    const run = findSession(fixturePlans.benchmark, `${day}-run-1`);
    if (run?.kind !== 'run') throw new Error('expected a run');
    const preview = () => within(screen.getByRole('dialog', { name: 'Proposed change' }));
    const button = (name: string) => preview().queryByRole('button', { name });

    // Eases off from today, then lets a second import pass end with the preview open, after
    // `meanwhile` set what it finds
    const easeThenImport = async (meanwhile?: () => void) => {
      vi.setSystemTime(new Date(`${day}T12:00:00`));
      native.on = true;
      storeFixture('benchmark');
      watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
      watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
      runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
      runImport.markHandled.mockResolvedValue(undefined);
      runImport.finished.mockResolvedValue(undefined);
      runImport.addListener.mockResolvedValue({ remove: async () => undefined });
      window.location.hash = `#/plan?date=${day}`;
      render(<App />);
      await waitFor(() => expect(runImport.finished).toHaveBeenCalledOnce());
      fireEvent.click(screen.getByRole('button', { name: /^Not feeling 100%/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
      expect(button('Apply')).toBeTruthy();
      meanwhile?.();
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(runImport.finished).toHaveBeenCalledTimes(2));
    };

    it('keeps a run logged meanwhile and asks to make the change again', async () => {
      await easeThenImport(() => watchFinds({ session: run, workoutId: 'w1' }));
      await waitFor(() => expect(button('Apply')).toBeNull());
      const imported = storedChain().plan.log;
      expect(logFor(storedChain().plan, run.id)).toMatchObject({ status: 'done', runId: 'w1' });
      expect(preview().getByRole('alert').textContent).toMatch(/make the change again/);
      fireEvent.click(preview().getByRole('button', { name: 'Close' }));
      fireEvent.click(screen.getByRole('button', { name: /^Not feeling 100%/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
      fireEvent.click(preview().getByRole('button', { name: 'Apply' }));
      const { plan } = storedChain();
      expect(plan.adjustments).toHaveLength(1);
      expect(plan.log).toEqual(imported);
      expect(findSession(plan, run.id)).toEqual(run);
    });

    it('asks to make the change again for a treadmill run waiting for its speeds', async () => {
      await easeThenImport(() => watchFinds({ session: run, workoutId: 'w1', indoor: true }));
      await waitFor(() => expect(button('Apply')).toBeNull());
      expect(JSON.parse(localStorage.getItem(IMPORT_KEY) ?? '{}').treadmill).toEqual([
        expect.objectContaining({ plannedId: plannedId(run), workoutId: 'w1' }),
      ]);
    });

    it('still applies after a pass that found nothing new', async () => {
      await easeThenImport();
      fireEvent.click(preview().getByRole('button', { name: 'Apply' }));
      expect(storedChain().plan.adjustments).toHaveLength(1);
    });
  });

  it('undoing a days change restores the plan without a days record', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Running days/ }));
    const available = within(screen.getByRole('group', { name: 'Days you can run' }));
    fireEvent.click(available.getByRole('button', { name: 'Wednesday' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Proposed change' })).getByRole('button', {
        name: 'Apply',
      }),
    );
    const saved = () =>
      JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
        plan: Plan;
        history: unknown[];
      };
    expect(saved().plan.adjustments).toEqual([expect.objectContaining({ kind: 'days' })]);
    await openChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(saved().plan).toEqual(fixturePlans.benchmark);
    expect(saved().plan.adjustments).toBeUndefined();
    expect(saved().history).toEqual([]);
  });

  it('applies an updated race time from Plan and lists it under Changes', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    const fitness = () => screen.getByText(/^Fitness today: /).textContent;
    const fitnessBefore = fitness();
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Race time/ }));
    fireEvent.click(screen.getByRole('button', { name: '10K' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '48:30' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    const label = 'Update race time: 10 km in 48:30';
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fitness()).not.toBe(fitnessBefore);
    await openChanges();
    expect(screen.getByText(label)).toBeTruthy();
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
      plan: Plan;
      history: HistoryEntry[];
    };
    expect(labels(stored.history)).toEqual([label]);
    expect(stored.history[0]?.before).toEqual(fixturePlans.benchmark);
    expect(stored.plan.profile.vdot).toBeGreaterThan(fixturePlans.benchmark.profile.vdot ?? 0);
  });

  it.each([
    ['Going away', 'Going away 23–29 Dec'],
    ['Not feeling 100%', 'Not feeling 100% · 5 days from 11 Dec'],
  ])('applies %s from Plan and lists it under Changes', async (option, label) => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: option }));
    if (option === 'Going away') {
      fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-23' } });
      fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-29' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await openChanges();
    expect(screen.getByText(label)).toBeTruthy();
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
      history: HistoryEntry[];
    };
    expect(labels(stored.history)).toEqual([label]);
  });

  it('applies a tune-up race from Plan, shows it in its week and lists it under Changes', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Tune-up race/ }));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-19' } });
    fireEvent.click(screen.getByRole('radio', { name: '5K' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    const label = 'Tune-up race: Tune-up 5K, 19 Dec';
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(screen.getAllByText(/^Tune-up · Predicted /)).toHaveLength(1);
    await openChanges();
    expect(screen.getByText(label)).toBeTruthy();
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
      history: HistoryEntry[];
    };
    expect(labels(stored.history)).toEqual([label]);
  });

  it('adds a result to a past tune-up from Workout and keeps one tune-up', async () => {
    const tuned = withTuneUp(fixturePlans.benchmark, {
      date: '2026-12-19',
      distanceM: 5000,
      name: 'Parkrun',
    });
    saveChain(writeStorage, newChainState(tuned, newId(new Date())));
    vi.setSystemTime(new Date('2026-12-20T12:00:00'));
    window.location.hash = '#/workout/2026-12-19-tuneUp-1?date=2026-12-19';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your result' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '22:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as {
      plan: Plan;
      history: HistoryEntry[];
    };
    const tuneUps = stored.plan.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'tuneUp');
    expect(tuneUps).toHaveLength(1);
    expect(stored.history).toHaveLength(1);
    expect(labels(stored.history)[0]).toMatch(/^Update race time: /);
  });

  it('shows a change the engine refuses at Apply as outdated, and applies nothing', async () => {
    vi.setSystemTime(new Date('2026-12-12T23:59:00'));
    storeFixture('benchmark');
    const stored = localStorage.getItem(PLAN_KEY);
    window.location.hash = '#/plan?date=2026-12-12';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Not feeling 100%/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    // Midnight passes with the preview open: the eased days start in the past now
    vi.setSystemTime(new Date('2026-12-13T00:01:00'));
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    expect(within(preview).getByRole('alert').textContent).toMatch(/make the change again/);
    expect(within(preview).queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(localStorage.getItem(PLAN_KEY)).toBe(stored);
  });

  it('moves a session from Workout and shows it on its new day after Apply', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/workout/2026-12-26-run-1?date=2026-12-11';
    render(<App />);
    await openMove();
    fireEvent.click(screen.getByRole('button', { name: /^Friday 25 Dec/ }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    expect(within(preview).getByText('Move Split tempo to Friday')).toBeTruthy();
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.hash).toBe('#/workout/2026-12-25-run-1?date=2026-12-11');
    expect(screen.getByText('Fri 25 Dec 2026')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Split tempo/);
  });

  it('gives the focus back to a tapped button that did not take it, as in Safari', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/workout/2026-12-26-run-1?date=2026-12-11';
    render(<App />);
    const more = await screen.findByRole('button', { name: 'More' });
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(more);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(more);

    more.blur();
    fireEvent.click(more);
    fireEvent.click(screen.getByRole('button', { name: /^Move to another day/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Friday 25 Dec/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it('a moved session takes the place of the old page, so Back returns to Plan', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    const next = await screen.findByRole('button', { name: 'Next week' });
    fireEvent.click(next);
    fireEvent.click(next);
    const row = screen
      .getAllByRole('link')
      .find((a) => a.getAttribute('href')?.startsWith('#/workout/2026-12-26-run-1?'));
    if (!row) throw new Error('expected the session on Plan');
    fireEvent.click(row);
    await openMove();
    const { length } = window.history;
    fireEvent.click(screen.getByRole('button', { name: /^Friday 25 Dec/ }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    expect(screen.getByText('Fri 25 Dec 2026')).toBeTruthy();
    expect(window.history.length).toBe(length);

    fireEvent.click(screen.getByRole('link', { name: 'Back to Plan' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Plan' })).toBeTruthy();
    expect(window.location.hash).toBe('#/plan?date=2026-12-11');
    // Still in the week it was picked from
    const days = within(screen.getByRole('list', { name: 'Week 5 days' }));
    expect(days.getByRole('link', { name: /^Friday 25 December, Split tempo, / })).toBeTruthy();
  });

  it('a move on easy running stays before the day a lined-up plan takes over, and the plan still follows', async () => {
    vi.setSystemTime(new Date('2026-12-21T12:00:00'));
    const base = {
      ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
      fallback: true,
    };
    const lined = draftToRequest({ ...completeDraft('next'), startDate: '2026-12-24' });
    saveChain(writeStorage, lineUp(rebuildNext(base, 'km'), lined, '2026-12-21', 'km'));
    window.location.hash = '#/workout/2026-12-21-run-1?date=2026-12-21';
    render(<App />);
    await openMove();
    const sheet = screen.getByRole('dialog', { name: 'Move to another day' });
    const offered = within(sheet)
      .getAllByRole('listitem')
      .map((day) => within(day).getByRole('button') as HTMLButtonElement)
      .filter((b) => !b.disabled);
    expect(offered).toHaveLength(2);
    expect(offered[0]?.textContent).toMatch(/^Tuesday 22 Dec/);
    expect(offered[1]?.textContent).toMatch(/^Wednesday 23 Dec/);

    fireEvent.click(within(sheet).getByRole('button', { name: /^Wednesday 23 Dec/ }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as StoredChain & {
      nextError?: unknown;
    };
    expect(stored.plan.weeks[1]?.sessions.find((s) => s.date === '2026-12-23')).toMatchObject({
      movedFrom: '2026-12-21',
    });
    expect(stored.nextError).toBeUndefined();
    expect(stored.next?.plan.request.startDate).toBe('2026-12-24');
  });

  it('says when an applied change could not be saved, until the next save succeeds', async () => {
    storeFixture('benchmark');
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/workout/2026-12-26-run-1?date=2026-12-11';
    render(<App />);
    const moveTo = async (day: RegExp) => {
      await openMove();
      fireEvent.click(screen.getByRole('button', { name: day }));
      const preview = screen.getByRole('dialog', { name: 'Proposed change' });
      fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    };
    await moveTo(/^Friday 25 Dec/);
    expect(window.location.hash).toBe('#/workout/2026-12-25-run-1?date=2026-12-11');
    expect(screen.getByRole('status').textContent).toBe(
      "Couldn't save on this device. This change will be lost when you close the app.",
    );

    setItem.mockRestore();
    await moveTo(/^Sunday 27 Dec/);
    expect(window.location.hash).toBe('#/workout/2026-12-27-run-1?date=2026-12-11');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the unsaved notice after a late write failure, even when a later save succeeds', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/workout/2026-12-26-run-1?date=2026-12-11';
    render(<App />);
    await openMove();
    act(() => writeErrorListeners.forEach((listener) => listener()));
    expect(screen.getByRole('status').textContent).toContain("Couldn't save on this device");

    fireEvent.click(screen.getByRole('button', { name: /^Friday 25 Dec/ }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    expect(window.location.hash).toBe('#/workout/2026-12-25-run-1?date=2026-12-11');
    expect(screen.getByRole('status').textContent).toContain("Couldn't save on this device");
  });

  it.each([
    [
      'a run onto a day with a run and strength',
      '2026-12-26-run-1',
      /^Thursday 24 Dec/,
      '2026-12-24-run-1',
      'Thu 24 Dec 2026',
    ],
    [
      'a run onto a day with a run',
      '2026-12-22-run-1',
      /^Monday 21 Dec/,
      '2026-12-21-run-1',
      'Mon 21 Dec 2026',
    ],
    [
      'strength onto a day with strength',
      '2026-12-23-strength-1',
      /^Thursday 24 Dec/,
      '2026-12-24-strength-1',
      'Thu 24 Dec 2026',
    ],
  ])('lands on the moved session after swapping %s', async (_case, id, day, movedId, dayText) => {
    storeFixture('benchmark');
    window.location.hash = `#/workout/${id}?date=2026-12-11`;
    render(<App />);
    const heading = (await screen.findByRole('heading', { level: 1 })).textContent;
    await openMove();
    fireEvent.click(screen.getByRole('button', { name: day }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));

    expect(window.location.hash).toBe(`#/workout/${movedId}?date=2026-12-11`);
    expect(await screen.findByText(dayText)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(heading);
  });

  it('after accepting a pace suggestion and then undoing, the card is back', async () => {
    const { plan } = withTreadmillLogs(fixturePlans.benchmark, [4, 4, 6]);
    saveChain(writeStorage, newChainState(plan, newId(new Date())));
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    const card = /^Your last sessions look easier than planned\./;
    expect(screen.getByText(card)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    expect(screen.queryByText(card)).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    await screen.findByRole('heading', { level: 1, name: 'Plan' });
    await openChanges();
    expect(screen.getByText('Update paces from training')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('link', { name: 'Back to Plan' }));
    await screen.findByRole('heading', { level: 1, name: 'Plan' });
    fireEvent.click(screen.getByRole('link', { name: 'Today' }));
    expect(await screen.findByText(card)).toBeTruthy();
  });

  it('shows the pace insights page for the insights route', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/insights?date=2026-12-11';
    render(<App />);
    expect((await screen.findByRole('status')).textContent).toBe('No paced runs since 15 Nov');
  });
});

describe('App when a notification opens another page of the same kind', () => {
  const [A, B] = ['2026-12-08-run-1', '2026-12-10-run-1'];

  it('closes the log sheet of a workout, so nothing is logged on the other', async () => {
    storeFixture('benchmark');
    window.location.hash = `#/workout/${A}?date=2026-12-11`;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Log run' }));
    const save = screen.getByRole('button', { name: 'Save' });
    act(() => goToHash(`#/workout/${B}?date=2026-12-11`));
    expect(screen.getByText('Thu 10 Dec 2026')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(save);
    expect(storedChain().plan.log ?? []).toEqual([]);
  });

  it('closes the move sheet of a workout', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/workout/2026-12-12-run-1?date=2026-12-11';
    render(<App />);
    await openMove();
    act(() => goToHash('#/workout/2026-12-26-run-1?date=2026-12-11'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the delete sheet of a run, so the other run is not deleted', async () => {
    storeFixture('benchmark');
    const run = summarize(runFixture as RunRecord);
    const ids = ['w1', 'w2'];
    localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify(ids.map((id) => ({ ...run, id }))));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    const confirm = screen.getByRole('button', { name: 'Delete' });
    act(() => goToHash('#/run/w2?date=2026-12-11'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(confirm);
    await act(() => Promise.resolve());
    expect(storedSummaries()?.map((r) => r.id)).toEqual(ids);
  });
});

describe('App run screen', () => {
  const CRUISE = '2026-11-26-run-1';
  const cruise = (): RunSession => {
    const s = fixturePlans.benchmark.weeks.flatMap((w) => w.sessions).find((x) => x.id === CRUISE);
    if (s?.kind !== 'run') throw new Error(`expected run ${CRUISE}`);
    return s;
  };
  const record = (withPlanned: boolean): RunRecord => ({
    id: 'w1',
    source: { bundleId: 'com.apple.health.test' },
    start: '2026-11-26T07:00:00.000Z',
    end: '2026-11-26T07:45:00.000Z',
    date: '2026-11-26',
    location: 'indoor',
    distanceM: 8000,
    movingS: 2700,
    elapsedS: 2700,
    ...(withPlanned && {
      planned: {
        nameId: cruise().nameId,
        where: 'outdoors' as const,
        reps: pacedReps(cruise(), 'km').map((r) => ({ band: r.band })),
      },
    }),
    track: [
      { t: 0, d: 0, hr: 120 },
      { t: 5, d: 15, hr: 150 },
      { t: 10, d: 30, hr: 170 },
    ],
  });
  const storeRun = (run: RunRecord) => {
    localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([summarize(run)]));
    localStorage.setItem(trackKey(run.id), JSON.stringify(run.track));
  };
  const storedRun = () => storedSummaries()?.find((r) => r.id === 'w1');
  const linkedPlan = () =>
    logSession(
      fixturePlans.benchmark,
      { sessionId: CRUISE, date: '2026-11-26', status: 'done', where: 'outdoors', runId: 'w1' },
      '2026-12-11',
    );
  // Native, with an import pass that changes nothing
  const quietNative = () => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
  };

  it('saving treadmill speeds writes them into the run’s snapshot', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    localStorage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: [
          {
            planId: storedChain().currentId,
            plannedId: CRUISE,
            date: '2026-11-26',
            workoutId: 'w1',
            effort: 7,
          },
        ],
      }),
    );
    window.location.hash = `#/workout/${CRUISE}?date=2026-11-26`;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your treadmill speeds' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const speeds = pacedReps(cruise(), 'km').map((r) => r.plannedKph);
    await waitFor(() =>
      expect(storedRun()?.planned).toMatchObject({
        where: 'treadmill',
        reps: speeds.map((kph) => ({ kph })),
      }),
    );
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan };
    expect(logFor(stored.plan, CRUISE)).toMatchObject({ runId: 'w1', repKph: speeds });
    expect(screen.getByRole('link', { name: 'View run' })).toBeTruthy();
  });

  it('logs the speeds from Today and links and completes the recorded run', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    localStorage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: [
          {
            planId: storedChain().currentId,
            plannedId: CRUISE,
            date: '2026-11-26',
            workoutId: 'w1',
            effort: 7,
          },
        ],
      }),
    );
    window.location.hash = '#/today?date=2026-11-26';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your treadmill speeds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Done')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add your treadmill speeds' })).toBeNull();
    const speeds = pacedReps(cruise(), 'km').map((r) => r.plannedKph);
    await waitFor(() =>
      expect(storedRun()?.planned?.reps).toMatchObject(speeds.map((kph) => ({ kph }))),
    );
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan };
    expect(logFor(stored.plan, CRUISE)).toMatchObject({ runId: 'w1', effort: 7 });
  });

  it('writes the unit of speeds typed in mph into the run’s snapshot', async () => {
    const repKph = pacedReps(cruise(), 'mi').map((r) => r.plannedKph);
    const plan = logSession(
      fixturePlans.benchmark,
      {
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'done',
        where: 'treadmill',
        effort: 6,
        repKph,
        repUnit: 'mi',
        runId: 'w1',
      },
      '2026-12-11',
    );
    saveChain(writeStorage, newChainState(plan, newId(new Date())));
    storeRun(record(true));
    window.location.hash = `#/workout/${CRUISE}?date=2026-11-26`;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(storedRun()?.planned).toMatchObject({
        where: 'treadmill',
        reps: repKph.map((kph) => ({ kph })),
        repUnit: 'mi',
      }),
    );
  });

  it('leaves a run without a snapshot alone when its speeds are saved', async () => {
    storeFixture('benchmark');
    storeRun(record(false));
    localStorage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: [
          {
            planId: storedChain().currentId,
            plannedId: CRUISE,
            date: '2026-11-26',
            workoutId: 'w1',
            effort: 7,
          },
        ],
      }),
    );
    window.location.hash = `#/workout/${CRUISE}?date=2026-11-26`;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your treadmill speeds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('link', { name: 'View run' })).toBeTruthy();
    expect(storedRun()).toEqual(summarize(record(false)));
  });

  it('shows a stored run for its route', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    expect(
      await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Set your max heart rate' })).toBeTruthy();
  });

  it('says a run that is gone is no longer here and links to Activity', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/run/w9?date=2026-12-11';
    render(<App />);
    const notice = await screen.findByText('This run is no longer here.');
    expect(notice.closest('.panel')).toBeTruthy();
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: 'Back to Activity' }).getAttribute('href')).toBe(
      '#/activity?date=2026-12-11',
    );
  });

  const first = (links: HTMLElement[]) => {
    const [link] = links;
    if (!link) throw new Error('no link');
    return link;
  };
  const runBack = () => first(within(screen.getByRole('main')).getAllByRole('link'));

  it('goes back to Records from a run opened there', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/records?date=2026-12-11';
    render(<App />);
    fireEvent.click(
      first(screen.getAllByRole('link', { name: new RegExp(text.runName(cruise().nameId)) })),
    );
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    expect(runBack().getAttribute('aria-label')).toBe('Back to Records');
    expect(runBack().getAttribute('href')).toBe('#/records?date=2026-12-11');
  });

  it('keeps Records as the way back after visiting Zones', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/records?date=2026-12-11';
    render(<App />);
    fireEvent.click(
      first(screen.getAllByRole('link', { name: new RegExp(text.runName(cruise().nameId)) })),
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Set your max heart rate' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Back to Run' }));
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    expect(runBack().getAttribute('aria-label')).toBe('Back to Records');
  });

  it('Zones opened from Settings goes back to Settings', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: 'Settings' }));
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    fireEvent.click(screen.getByRole('link', { name: /^Heart rate zones/ }));
    await screen.findByRole('heading', { level: 1, name: 'Heart rate zones' });
    expect(runBack().getAttribute('aria-label')).toBe('Back to Settings');
    expect(runBack().getAttribute('href')).toBe('#/settings?date=2026-12-11');
  });

  it('Zones opened from a run still goes back to the run', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('link', { name: /^Heart rate zones/ }));
    await screen.findByRole('heading', { level: 1, name: 'Heart rate zones' });
    window.location.hash = '#/run/w1?date=2026-12-11';
    fireEvent.click(await screen.findByRole('link', { name: 'Set your max heart rate' }));
    await screen.findByRole('heading', { level: 1, name: 'Heart rate zones' });
    expect(runBack().getAttribute('aria-label')).toBe('Back to Run');
    expect(runBack().getAttribute('href')).toBe('#/run/w1?date=2026-12-11');
  });

  it('goes back to Activity from a run opened there after visiting Records', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/records?date=2026-12-11';
    render(<App />);
    fireEvent.click(
      first(screen.getAllByRole('link', { name: new RegExp(text.runName(cruise().nameId)) })),
    );
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    fireEvent.click(runBack());
    await screen.findByRole('heading', { level: 1, name: 'Records' });
    fireEvent.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Back to Activity' }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Activity' });
    fireEvent.click(
      first(screen.getAllByRole('link', { name: new RegExp(text.runName(cruise().nameId)) })),
    );
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    expect(runBack().getAttribute('aria-label')).toBe('Back to Activity');
  });

  it('goes back to Activity from a run opened by a direct link', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    expect(runBack().getAttribute('aria-label')).toBe('Back to Activity');
    expect(runBack().getAttribute('href')).toBe('#/activity?date=2026-12-11');
  });

  it('deletes a run, unlinks its log and returns to Activity', async () => {
    saveChain(writeStorage, newChainState(linkedPlan(), newId(new Date())));
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(storedSummaries()).toEqual([]);
    const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan };
    expect(logFor(stored.plan, CRUISE)).toMatchObject({ status: 'done' });
    expect(logFor(stored.plan, CRUISE)).not.toHaveProperty('runId');
    expect(screen.getByText('No runs yet.')).toBeTruthy();
  });

  const LINK = 'Link to a planned run';
  const outdoorOn = (date: string): RunRecord => ({
    ...record(false),
    location: 'outdoor',
    date,
    start: `${date}T07:00:00.000Z`,
    end: `${date}T07:45:00.000Z`,
  });
  const openRun = async (run: RunRecord, plan: Plan = fixturePlans.benchmark) => {
    saveChain(writeStorage, newChainState(plan, 'p1'));
    storeRun(run);
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    await screen.findByRole('heading', { level: 1 });
  };
  const pickCruise = () => {
    fireEvent.click(screen.getByRole('button', { name: LINK }));
    const sheet = screen.getByRole('dialog', { name: LINK });
    fireEvent.click(within(sheet).getByRole('button', { name: /Thu 26 Nov/ }));
  };
  const unlinkCruise = () => {
    fireEvent.click(
      screen.getByRole('button', { name: `Unlink from ${text.runName(cruise().nameId)}` }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Unlink' }));
  };

  it('links a run from its page, then unlinks it', async () => {
    await openRun(outdoorOn('2026-11-26'));
    pickCruise();
    expect(
      screen.getByRole('heading', { level: 1, name: text.runName(cruise().nameId) }),
    ).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    // No recorded steps, so no rep has a speed
    expect(screen.queryByRole('region', { name: 'Plan vs actual' })).toBeNull();
    expect(logFor(storedChain().plan, CRUISE)).toMatchObject({ status: 'done', runId: 'w1' });
    expect(storedRun()?.planned?.nameId).toBe(cruise().nameId);
    unlinkCruise();
    expect(screen.getByRole('heading', { level: 1, name: 'Run' })).toBeTruthy();
    expect(screen.getByRole('button', { name: LINK })).toBeTruthy();
    expect(storedChain().plan).not.toHaveProperty('log');
    expect(storedRun()).not.toHaveProperty('planned');
  });

  it('offers a run no session of easy running after a lined-up plan takes over', async () => {
    vi.setSystemTime(new Date('2026-12-21T12:00:00'));
    const base = { ...newChainState(fixturePlans.baseOpenEnded, 'p1'), fallback: true };
    const lined = draftToRequest({ ...completeDraft('next'), startDate: '2026-12-24' });
    saveChain(writeStorage, lineUp(rebuildNext(base, 'km'), lined, '2026-12-21', 'km'));
    storeRun(outdoorOn('2026-12-21'));
    window.location.hash = '#/run/w1?date=2026-12-21';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: LINK }));
    const sheet = screen.getByRole('dialog', { name: LINK });
    const ran = (from: string, to: string) =>
      fixturePlans.baseOpenEnded.weeks
        .flatMap((w) => w.sessions)
        .filter((s) => s.kind === 'run' && s.date >= from && s.date <= to);
    expect(ran('2026-12-24', '2027-01-03').length).toBeGreaterThan(0);
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(
      ran('2026-12-14', '2026-12-23').length,
    );
  });

  it('moves the session to the day of the run, as a change that can be undone', async () => {
    await openRun(outdoorOn('2026-11-27'));
    pickCruise();
    expect(
      screen.getByRole('button', { name: `Unlink from ${text.runName(cruise().nameId)}` }),
    ).toBeTruthy();
    expect(storedChain().plan.log).toMatchObject([{ date: '2026-11-27', runId: 'w1' }]);
    expect(storedChain().history).toHaveLength(1);
  });

  it('does not offer a run linked in the plan a new one replaced', async () => {
    archivePlan(readWriteStorage, {
      id: 'old',
      plan: linkedPlan(),
      history: [],
      outcome: 'abandoned',
      archivedAt: '2026-11-27T08:00:00.000Z',
    });
    await openRun(outdoorOn('2026-11-26'));
    expect(screen.queryByRole('button', { name: LINK })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Unlink/ })).toBeNull();
  });

  it('links an indoor run with the speeds typed for it, and nothing when cancelled', async () => {
    await openRun({ ...record(false), effort: 7 });
    pickCruise();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(storedChain().plan).not.toHaveProperty('log');
    pickCruise();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const speeds = pacedReps(cruise(), 'km').map((r) => r.plannedKph);
    expect(logFor(storedChain().plan, CRUISE)).toMatchObject({
      where: 'treadmill',
      effort: 7,
      repKph: speeds,
      runId: 'w1',
    });
    expect(screen.getByRole('region', { name: 'Plan vs actual' })).toBeTruthy();
  });

  it('opens the session again when a treadmill run that waited for its speeds is unlinked', async () => {
    const plan = logSession(
      fixturePlans.benchmark,
      {
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'done',
        where: 'treadmill',
        effort: 7,
        repKph: pacedReps(cruise(), 'km').map((r) => r.plannedKph),
        runId: 'w1',
      },
      '2026-12-11',
    );
    // The import has not run since the speeds were saved
    const item = { planId: 'p1', plannedId: CRUISE, date: '2026-11-26', workoutId: 'w1' };
    localStorage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill: [item] }));
    await openRun(record(true), plan);
    unlinkCruise();
    expect(JSON.parse(localStorage.getItem(IMPORT_KEY) ?? '{}').treadmill).toEqual([]);
    expect(screen.getByRole('button', { name: LINK })).toBeTruthy();
    act(() => goToHash(`#/workout/${CRUISE}?date=2026-11-26`));
    expect(await screen.findByRole('button', { name: 'Log run' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add your treadmill speeds' })).toBeNull();
  });

  const openAhead = async (run: RunRecord, plan: Plan = fixturePlans.benchmark) => {
    saveChain(writeStorage, newChainState(plan, 'p1'));
    storeRun(run);
    window.location.hash = '#/?date=2026-12-12';
    render(<App />);
    await screen.findByRole('navigation');
    act(() => goToHash('#/workout/2026-12-12-run-1?date=2026-12-12'));
    fireEvent.click(await screen.findByRole('button', { name: 'Link a run' }));
    const sheet = screen.getByRole('dialog', { name: 'Link a run' });
    fireEvent.click(within(sheet).getByRole('button', { name: /^(Thu|Fri) 1\d Dec/ }));
  };

  it('links a run from a session planned later, and the page follows the session to its new day', async () => {
    await openAhead(outdoorOn('2026-12-11'));
    expect(window.location.hash).toBe('#/workout/2026-12-11-run-1?date=2026-12-12');
    expect(screen.queryByText("This session isn't in the current plan.")).toBeNull();
    expect(screen.getByRole('link', { name: 'View run' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Link a run' })).toBeNull();
    expect(logFor(storedChain().plan, '2026-12-11-run-1')).toMatchObject({ runId: 'w1' });
    fireEvent.click(screen.getByRole('link', { name: 'Back to Today' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/(\?|today)/));
  });

  it('stays on a session whose run day cannot take it, and shows its log', async () => {
    const other = '2026-12-10-run-1';
    const plan = logSession(
      fixturePlans.benchmark,
      { sessionId: other, date: '2026-12-10', status: 'done', where: 'outdoors' },
      '2026-12-11',
    );
    await openAhead(outdoorOn('2026-12-10'), plan);
    expect(window.location.hash).toBe('#/workout/2026-12-12-run-1?date=2026-12-12');
    expect(screen.getByRole('link', { name: 'View run' })).toBeTruthy();
  });

  describe('a run written to Health by two apps', () => {
    const FARTLEK = '2026-11-28-run-1';
    const copy = (): RunRecord => ({
      ...outdoorOn('2026-11-26'),
      id: 'w2',
      source: { bundleId: 'com.strava.run', app: 'Strava' },
    });
    const openCopies = async (hash: string, plan: Plan = fixturePlans.benchmark) => {
      saveChain(writeStorage, newChainState(plan, 'p1'));
      const list = [outdoorOn('2026-11-26'), copy()];
      localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify(list.map(summarize)));
      for (const r of list) localStorage.setItem(trackKey(r.id), JSON.stringify(r.track));
      window.location.hash = hash;
      render(<App />);
      await screen.findByRole('heading', { level: 1 });
    };
    const storeWaiting = () => {
      const item = { planId: 'p1', plannedId: CRUISE, date: '2026-11-26', workoutId: 'w1' };
      localStorage.setItem(IMPORT_KEY, JSON.stringify({ fromWatch: [], treadmill: [item] }));
    };

    it('offers nothing on another session for a copy of a linked run', async () => {
      await openCopies(`#/workout/${FARTLEK}?date=2026-11-28`, linkedPlan());
      expect(screen.queryByRole('button', { name: /^(Link|Unlink)/ })).toBeNull();
    });

    it('unlinks the linked copy from the page of the other one', async () => {
      await openCopies('#/run/w2?date=2026-12-11', linkedPlan());
      expect(screen.queryByRole('button', { name: LINK })).toBeNull();
      unlinkCruise();
      expect(screen.getByRole('button', { name: LINK })).toBeTruthy();
      const stored = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { plan: Plan };
      expect(logFor(stored.plan, CRUISE)).toBeUndefined();
    });

    it.each([
      ['the run page', '#/run/w2?date=2026-12-11'],
      ['another session', `#/workout/${FARTLEK}?date=2026-11-28`],
    ])('offers nothing on %s for a copy of a run that waits for its speeds', async (_, hash) => {
      storeWaiting();
      await openCopies(hash);
      expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
    });

    it('offers nothing on the page of a run that waits for its speeds', async () => {
      storeWaiting();
      await openCopies('#/run/w1?date=2026-12-11');
      expect(screen.queryByRole('button', { name: LINK })).toBeNull();
    });

    it('unlinks from the run the log names', async () => {
      await openCopies('#/run/w1?date=2026-12-11', linkedPlan());
      expect(
        screen.getByRole('button', { name: `Unlink from ${text.runName(cruise().nameId)}` }),
      ).toBeTruthy();
    });

    it('offers one of two copies on a session, the counted one', async () => {
      await openCopies(`#/workout/${CRUISE}?date=2026-11-26`);
      fireEvent.click(screen.getByRole('button', { name: 'Link a run' }));
      const rows = within(
        within(screen.getByRole('dialog', { name: 'Link a run' })).getByRole('list'),
      ).getAllByRole('button');
      expect(rows.map((r) => r.textContent)).toEqual(['Thu 26 Nov 45:00 8.00\u00a0km']);
    });
  });

  it('offers no run linked in the plan a new one replaced on a session', async () => {
    archivePlan(readWriteStorage, {
      id: 'old',
      plan: linkedPlan(),
      history: [],
      outcome: 'abandoned',
      archivedAt: '2026-11-27T08:00:00.000Z',
    });
    storeFixture('benchmark');
    storeRun(outdoorOn('2026-11-26'));
    window.location.hash = `#/workout/${CRUISE}?date=2026-11-26`;
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Log run' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Link a run' })).toBeNull();
  });

  it('without a plan shows a stored run, and Delete run returns to Activity', async () => {
    storeRun(record(false));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Run' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(storedSummaries()).toEqual([]);
    expect(localStorage.getItem(trackKey('w1'))).toBeNull();
    expect(localStorage.getItem(PLAN_KEY)).toBeNull();
    expect(screen.getByText('No runs yet.')).toBeTruthy();
  });

  it('deletes a run and its track', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(localStorage.getItem(trackKey('w1'))).toBeNull();
  });

  it('a deleted run leaves no page behind', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    const { length } = window.history;
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(window.history.length).toBe(length);
  });

  it.each([
    ['Activity', '#/activity?date=2026-12-11'],
    ['Records', '#/records?date=2026-12-11'],
  ])('goes back to where a deleted run was opened: %s', async (name, from) => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
    act(() => goToHash(from));
    fireEvent.click(
      first(screen.getAllByRole('link', { name: new RegExp(text.runName(cruise().nameId)) })),
    );
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    const { length } = window.history;
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByRole('heading', { level: 1, name });
    expect(window.location.hash).toBe(from);
    expect(window.history.length).toBe(length);

    act(() => window.history.back());
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
  });

  it('goes back to the workout a deleted run was opened from, once', async () => {
    saveChain(writeStorage, newChainState(linkedPlan(), newId(new Date())));
    storeRun(record(true));
    window.location.hash = '#/settings?date=2026-11-26';
    render(<App />);
    const workout = `#/workout/${CRUISE}?date=2026-11-26`;
    act(() => goToHash(workout));
    fireEvent.click(await screen.findByRole('link', { name: 'View run' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    const { length } = window.history;
    // Held back, so what the page shows between the delete and the way back stays on screen
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(back).toHaveBeenCalledOnce());
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByText('This run is no longer here.')).toBeNull();
    back.mockRestore();
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe(workout));
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'View run' })).toBeNull();
    expect(window.history.length).toBe(length);

    act(() => window.history.back());
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
  });

  it('stays on the page the runner went to while the run was deleted', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/records?date=2026-12-11';
    render(<App />);
    fireEvent.click(
      first(screen.getAllByRole('link', { name: new RegExp(text.runName(cruise().nameId)) })),
    );
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    act(() => goToHash('#/settings?date=2026-12-11'));
    await waitFor(() => expect(storedSummaries()).toEqual([]));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(window.location.hash).toBe('#/settings?date=2026-12-11');
  });

  it('keeps the chosen period after opening a run', async () => {
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/activity?date=2026-12-11';
    render(<App />);
    const period = () => within(screen.getByRole('group', { name: 'Period' }));
    fireEvent.click(period().getByRole('button', { name: 'Year' }));
    fireEvent.click(screen.getByRole('link', { name: new RegExp(text.runName(cruise().nameId)) }));
    await screen.findByRole('heading', { level: 1, name: text.runName(cruise().nameId) });
    fireEvent.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Back to Activity' }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Activity' });
    expect(period().getByRole('button', { name: 'Year' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('says on Activity how many saved runs could not be read', async () => {
    storeFixture('benchmark');
    localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([{ id: 'w1' }]));
    window.location.hash = '#/activity?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText("1 saved run couldn't be read.")).toBeTruthy();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  // A change storage refuses stays in the app until a later save writes it
  const UNSAVED_NOTICE =
    "Couldn't save on this device. This change will be lost when you close the app.";

  it('leaves the run screen and says so when the run list cannot be saved', async () => {
    saveChain(writeStorage, newChainState(linkedPlan(), newId(new Date())));
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    localStorage.setItem(RUN_SUMMARIES_KEY, 'not json');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(await screen.findByText(UNSAVED_NOTICE)).toBeTruthy();
    // The track goes only after the run list no longer names it
    expect(localStorage.getItem(trackKey('w1'))).not.toBeNull();
    expect(logFor(storedChain().plan, CRUISE)).toMatchObject({ runId: 'w1' });
  });

  it('leaves the run screen and says so when the delete does not reach the disk', async () => {
    saveChain(writeStorage, newChainState(linkedPlan(), newId(new Date())));
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    flushFails.on = true;
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(await screen.findByText(UNSAVED_NOTICE)).toBeTruthy();
    expect(error).toHaveBeenCalledWith('Could not delete the run', expect.any(Error));
  });

  it('leaves the run screen and says so when the unlinked plan cannot be saved', async () => {
    saveChain(writeStorage, newChainState(linkedPlan(), newId(new Date())));
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete run' }));
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === PLAN_KEY) throw new DOMException('full', 'QuotaExceededError');
      setItem(key, value);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(window.location.hash).toBe('#/activity?date=2026-12-11'));
    expect(await screen.findByText(UNSAVED_NOTICE)).toBeTruthy();
    expect(storedSummaries()).toEqual([]);
    expect(logFor(storedChain().plan, CRUISE)).toMatchObject({ runId: 'w1' });
  });

  it('works out the zones from the birth date in Health', async () => {
    quietNative();
    runImport.birthDate.mockResolvedValue({ birthDate: '1990-06-01' });
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Edit zones' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Set your max heart rate' })).toBeNull();
  });

  it('ignores a Health birth date out of range, with a warning', async () => {
    quietNative();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    runImport.birthDate.mockResolvedValue({ birthDate: '1800-01-01' });
    storeFixture('benchmark');
    storeRun(record(true));
    window.location.hash = '#/run/w1?date=2026-12-11';
    render(<App />);
    await waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringMatching(/birth date/)));
    expect(screen.getByRole('link', { name: 'Set your max heart rate' })).toBeTruthy();
    expect(warn.mock.calls.filter(([m]) => /Health birth date/.test(String(m)))).toHaveLength(1);
  });

  describe('Today after a big activity', () => {
    const gentleHike = {
      id: 'h1',
      source: { bundleId: 'com.apple.health' },
      start: '2026-12-06T08:00:00Z',
      end: '2026-12-06T11:00:00Z',
      date: '2026-12-06',
      type: 'hike',
      durationS: 3 * 3600,
      avgHr: 70,
    };
    const openToday = () => {
      vi.setSystemTime(new Date('2026-12-07T12:00:00'));
      storeFixture('benchmark');
      localStorage.setItem(ACTIVITIES_KEY, JSON.stringify([gentleHike]));
      window.location.hash = '#/';
      render(<App />);
    };
    const card = () => screen.queryByRole('region', { name: 'Big activity' });

    it('shows the card when no max heart rate is known', async () => {
      openToday();
      expect(await screen.findByRole('region', { name: 'Big activity' })).toBeTruthy();
    });

    it('measures the hike with the saved max heart rate, so a gentle one gives no card', async () => {
      localStorage.setItem(HR_KEY, JSON.stringify({ maxHr: 190 }));
      openToday();
      await screen.findByRole('heading', { level: 1 });
      expect(card()).toBeNull();
    });

    it('measures the hike with the max heart rate from the Health birth date', async () => {
      quietNative();
      runImport.birthDate.mockResolvedValue({ birthDate: '1990-06-01' });
      openToday();
      await waitFor(() => expect(runImport.birthDate).toHaveBeenCalled());
      await screen.findByRole('heading', { level: 1 });
      await waitFor(() => expect(card()).toBeNull());
    });
  });
});

describe('fitness log', () => {
  const UNSAVED = "Couldn't save on this device. This change will be lost when you close the app.";
  const LOG_UNSAVED = "Your fitness history couldn't be saved. It will be rebuilt from your plan.";
  const REBUILT =
    "Your earlier fitness history couldn't be read, so it was rebuilt from your plans.";
  const planVdot = () => fixturePlans.benchmark.profile.vdot;
  const storeLog = (log: unknown) => localStorage.setItem(FITNESS_KEY, JSON.stringify(log));
  const olderEntry = {
    date: '2026-09-01',
    vdot: 30,
    cause: { kind: 'plan', planKind: 'race' },
    seeded: true,
  };
  // Storage refuses writes to key, as on a full device
  const refuse = (refused: string) => {
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === refused) throw new DOMException('full', 'QuotaExceededError');
      setItem(key, value);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  };
  const LABEL = 'Update race time: 10 km in 52:01';
  const storedLog = () => JSON.parse(localStorage.getItem(FITNESS_KEY) ?? 'null') as unknown[];
  const tenK = () => screen.getByText('10K').parentElement?.textContent;

  const updateRaceTime = () => {
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Race time/ }));
    fireEvent.click(screen.getByRole('button', { name: '10K' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '52:01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
  };

  const tabBar = () => within(screen.getByRole('navigation', { name: 'Main' }));

  // The screen follows the hash on the async hashchange, so wait for its heading
  const open = async (link: () => HTMLElement, heading: string) => {
    fireEvent.click(link());
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
  };
  const openPlan = () => open(() => tabBar().getByRole('link', { name: 'Plan' }), 'Plan');
  const openActivity = () =>
    open(() => tabBar().getByRole('link', { name: 'Activity' }), 'Activity');
  const openFitness = () =>
    open(() => screen.getByRole('link', { name: 'If you raced today' }), 'Fitness');

  it('seeds the fitness log on first load', async () => {
    storeFixture('benchmark');
    render(<App />);
    await waitFor(() => expect(storedLog()).toHaveLength(1));
    expect(storedLog()[0]).toMatchObject({ seeded: true, cause: { kind: 'plan' } });
  });

  it('logs an updated race time and removes it on undo', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/activity?date=2026-12-11';
    render(<App />);
    const before = tenK();
    expect(before).not.toContain('52:01');

    await openPlan();
    updateRaceTime();
    await openActivity();
    expect(tenK()).toContain('52:01');
    await openFitness();
    expect(screen.getByText(new RegExp(LABEL))).toBeTruthy();
    await waitFor(() => expect(storedLog()).toHaveLength(2));

    await open(() => screen.getByRole('link', { name: 'Back to Activity' }), 'Activity');
    await openPlan();
    await openChanges();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await open(() => screen.getByRole('link', { name: 'Back to Plan' }), 'Plan');
    await openActivity();
    expect(tenK()).toBe(before);
    await openFitness();
    expect(screen.queryByText(LABEL)).toBeNull();
    await waitFor(() => expect(storedLog()).toHaveLength(1));
  });

  it('keeps the plan when the fitness log cannot be written', async () => {
    storeFixture('benchmark');
    refuse(FITNESS_KEY);
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText(LOG_UNSAVED)).toBeTruthy();
    updateRaceTime();
    expect(storedChain().history).toHaveLength(1);
    expect(screen.queryByText(UNSAVED)).toBeNull();
    expect(screen.getByText(LOG_UNSAVED)).toBeTruthy();
    expect(localStorage.getItem(FITNESS_KEY)).toBeNull();
    await openActivity();
    expect(tenK()).toContain('52:01');
  });

  it('brings a stored log up to the plan at launch and writes it', async () => {
    storeFixture('benchmark');
    storeLog([olderEntry]);
    render(<App />);
    await waitFor(() => expect(storedLog()).toHaveLength(2));
    expect(storedLog()[0]).toEqual(olderEntry);
    expect(storedLog()[1]).toMatchObject({ vdot: planVdot(), cause: { kind: 'plan' } });
  });

  it('uses a stored log that matches the plan as it is', async () => {
    storeFixture('benchmark');
    const log = [
      olderEntry,
      {
        date: '2026-11-20',
        vdot: planVdot(),
        cause: { kind: 'change', note: { kind: 'pacesFromTraining' }, changeId: 'c1' },
      },
    ];
    storeLog(log);
    const stored = localStorage.getItem(FITNESS_KEY);
    window.location.hash = '#/fitness?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText('Update paces from training')).toBeTruthy();
    expect(screen.queryByText(REBUILT)).toBeNull();
    expect(screen.queryByText(LOG_UNSAVED)).toBeNull();
    expect(localStorage.getItem(FITNESS_KEY)).toBe(stored);
  });

  it('rebuilds an unreadable log it could copy aside and says so', async () => {
    storeFixture('benchmark');
    localStorage.setItem(FITNESS_KEY, '{"x":1}');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/fitness?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText(REBUILT)).toBeTruthy();
    await waitFor(() => expect(storedLog()).toHaveLength(1));
    expect(localStorage.getItem(FITNESS_REJECTED_KEY)).toBe('{"x":1}');
    expect(screen.queryByText(LOG_UNSAVED)).toBeNull();
  });

  it('never overwrites an unreadable log it could not copy aside', async () => {
    storeFixture('benchmark');
    localStorage.setItem(FITNESS_KEY, '{"x":1}');
    refuse(FITNESS_REJECTED_KEY);
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText(LOG_UNSAVED)).toBeTruthy();
    updateRaceTime();
    expect(storedChain().history).toHaveLength(1);
    expect(localStorage.getItem(FITNESS_KEY)).toBe('{"x":1}');
    expect(screen.getByText(LOG_UNSAVED)).toBeTruthy();
    await openActivity();
    expect(tenK()).toContain('52:01');
    await openFitness();
    expect(screen.getByText(REBUILT)).toBeTruthy();
  });

  it('writes a fitness log that failed to save at the next plan change', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-11';
    render(<App />);
    await waitFor(() => expect(storedLog()).toHaveLength(1));
    const setItem = localStorage.setItem.bind(localStorage);
    let refuse = true;
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === FITNESS_KEY && refuse) {
        refuse = false;
        throw new DOMException('full', 'QuotaExceededError');
      }
      setItem(key, value);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    updateRaceTime();
    expect(screen.getByText(LOG_UNSAVED)).toBeTruthy();
    expect(screen.queryByText(UNSAVED)).toBeNull();
    expect(storedLog()).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /^Going away/ }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-23' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-29' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    fireEvent.click(within(preview).getByRole('button', { name: 'Apply' }));
    expect(storedLog()).toHaveLength(2);
    expect(screen.queryByText(LOG_UNSAVED)).toBeNull();
  });
});

describe('App Health history', () => {
  const ASK = 'See your past runs';
  const READING = 'Reading your runs from Apple Health';
  const NONE_FOUND = /^No runs were found in Apple Health/;
  const FAILED =
    "Some past runs couldn't be read. Plan Says Run tries again next time you open it.";

  // Native with the watch allowed and an import pass that changes nothing
  const onPhone = (historyAsked: boolean) => {
    native.on = true;
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked });
    runImport.setEnabled.mockResolvedValue(undefined);
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    storeFixture('benchmark');
    window.location.hash = '#/activity?date=2026-12-11';
  };
  const storeBackfill = (state: object) =>
    localStorage.setItem(
      BACKFILL_KEY,
      JSON.stringify({ before: '2025-05-20T07:00:00.000Z', excluding: [], ...state }),
    );

  it('asks to read past runs until Health access is asked, then reads them', async () => {
    onPhone(false);
    runImport.requestHistoryAuthorization.mockResolvedValue({
      available: true,
      asked: true,
      historyAsked: true,
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: ASK })).toBeTruthy();
    expect(runImport.historyCount).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Read my runs' }));
    await waitFor(() => expect(runImport.historyCount).toHaveBeenCalled());
    expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: true });
    expect(screen.queryByRole('heading', { name: ASK })).toBeNull();
  });

  it('shows how far reading past runs has got while it runs', async () => {
    onPhone(true);
    storeBackfill({ total: 262, read: 118, at: '2025-05-20T07:00:00.000Z', done: false });
    runImport.historyRuns.mockReturnValue(new Promise(() => undefined));
    render(<App />);
    expect(await screen.findByText(READING)).toBeTruthy();
    expect(screen.getByText('118/262')).toBeTruthy();
  });

  it('shows reading as soon as Health access is asked, before any page is read', async () => {
    onPhone(false);
    runImport.requestHistoryAuthorization.mockResolvedValue({
      available: true,
      asked: true,
      historyAsked: true,
    });
    runImport.historyCount.mockReturnValue(new Promise(() => undefined));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read my runs' }));
    expect(await screen.findByText(READING)).toBeTruthy();
    expect(
      screen.getByText("Runs fill in as they're read; you can keep using Plan Says Run."),
    ).toBeTruthy();
  });

  it('reads past runs once the watch sheet has asked Health', async () => {
    onPhone(false);
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'notDetermined' });
    watchPlugin.requestAuthorization.mockResolvedValue({
      supported: true,
      authorization: 'authorized',
    });
    runImport.requestAuthorization.mockImplementation(async () => {
      runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
      return { available: true, asked: true, historyAsked: true };
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: ASK })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(runImport.historyCount).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: ASK })).toBeNull();
  });

  it('says no runs were found when Health has none and none are stored', async () => {
    onPhone(true);
    render(<App />);
    expect(await screen.findByText(NONE_FOUND)).toBeTruthy();
  });

  it('says past runs could not be read when the backfill fails', async () => {
    onPhone(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    runImport.historyCount.mockRejectedValue(new Error('no'));
    render(<App />);
    expect(await screen.findByText(FAILED)).toBeTruthy();
  });

  const openRun = () => {
    const run = summarize(runFixture as RunRecord);
    localStorage.setItem(RUN_SUMMARIES_KEY, JSON.stringify([{ ...run, id: 'w1' }]));
    window.location.hash = '#/run/w1?date=2026-12-11';
  };

  it('marks no record on a run while past runs are still read', async () => {
    onPhone(true);
    runImport.historyCount.mockReturnValue(new Promise(() => undefined));
    openRun();
    render(<App />);
    const bests = await screen.findByRole('region', { name: 'Best efforts' });
    expect(within(bests).getAllByRole('listitem')).toHaveLength(3);
    expect(within(bests).queryByText('Your record')).toBeNull();
  });

  it('marks the records on a run once every past run is read', async () => {
    onPhone(true);
    storeBackfill({ total: 5, read: 5, done: true });
    openRun();
    render(<App />);
    const bests = await screen.findByRole('region', { name: 'Best efforts' });
    expect(within(bests).getAllByText('Your record')).toHaveLength(3);
  });

  it('shows no card once every past run is read', async () => {
    onPhone(true);
    storeBackfill({ total: 5, read: 5, done: true });
    render(<App />);
    await screen.findByRole('heading', { name: 'Activity', level: 1 });
    await waitFor(() => expect(runImport.foundRuns).toHaveBeenCalled());
    expect(screen.queryByText(/Apple Health/)).toBeNull();
    expect(runImport.historyCount).not.toHaveBeenCalled();
  });

  it('shows no card on the web', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/activity?date=2026-12-11';
    render(<App />);
    await screen.findByRole('heading', { name: 'Activity', level: 1 });
    expect(screen.queryByText(/Apple Health/)).toBeNull();
    expect(runImport.status).not.toHaveBeenCalled();
  });

  it('keeps recording runs with the watch loop off once Health access is asked', async () => {
    onPhone(true);
    localStorage.setItem(OFF_KEY, '1');
    const run = findSession(fixturePlans.benchmark, '2026-12-10-run-1');
    if (run?.kind !== 'run') throw new Error('expected a run');
    watchFinds({ session: run, workoutId: 'w1' });
    render(<App />);
    await waitFor(() => expect(runImport.markHandled).toHaveBeenCalled());
    // Recorded, not logged
    await waitFor(() => expect(storedSummaries()?.map((r) => r.id)).toEqual(['w1']));
    expect(logFor(storedChain().plan, run.id)).toBeUndefined();
    expect(runImport.efforts).not.toHaveBeenCalled();
    expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: true });
    expect(runImport.setEnabled).not.toHaveBeenCalledWith({ enabled: false });
  });

  it('reads no runs with the watch loop off before Health access is asked', async () => {
    onPhone(false);
    localStorage.setItem(OFF_KEY, '1');
    render(<App />);
    expect(await screen.findByRole('heading', { name: ASK })).toBeTruthy();
    // Called by an effect, which can run after the heading shows
    await waitFor(() => expect(runImport.setEnabled).toHaveBeenCalledWith({ enabled: false }));
    expect(runImport.foundRuns).not.toHaveBeenCalled();
  });
});

describe('App units', () => {
  const openSettings = () => {
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
  };
  const unit = (name: 'km' | 'miles') =>
    within(screen.getByRole('group', { name: 'Units' })).getByRole('button', { name });
  const chosen = (name: 'km' | 'miles') => unit(name).getAttribute('aria-pressed') === 'true';
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const apply = () =>
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Proposed change' })).getByRole('button', {
        name: 'Apply',
      }),
    );
  const open = async (hash: string) => {
    act(() => {
      window.location.hash = hash;
    });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull());
  };
  const language = (value: string) => vi.spyOn(navigator, 'language', 'get').mockReturnValue(value);

  const createFirstPlan = async () => {
    storeDraft(completeDraft('first'));
    window.location.hash = '#/setup/preview';
    render(<App />);
    // The region arrives in an effect
    await act(() => Promise.resolve());
    fireEvent.click(await screen.findByRole('button', { name: 'Create plan' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/today/));
  };
  const onPhoneWithRegion = (region: Promise<{ region: string }>) => {
    native.on = true;
    appSettings.region.mockReturnValue(region);
    watchPlugin.status.mockResolvedValue({ supported: false, authorization: 'denied' });
    runImport.status.mockResolvedValue({ available: false, asked: false, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
  };

  it('makes the first plan in the unit of the region and keeps it', async () => {
    language('en-US');
    await createFirstPlan();
    expect(storedRequest()?.unit).toBe('mi');
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
  });

  it('makes the first plan in the unit picked in Settings, whatever the region', async () => {
    language('de-DE');
    localStorage.setItem(UNIT_KEY, 'mi');
    await createFirstPlan();
    expect(storedRequest()?.unit).toBe('mi');
  });

  it('makes the first plan in km while the region of the phone is still to come, and keeps it', async () => {
    let arrive: (r: { region: string }) => void = () => undefined;
    onPhoneWithRegion(new Promise((resolve) => (arrive = resolve)));
    await createFirstPlan();
    // A request in km has no unit
    expect(storedRequest()?.unit).toBeUndefined();
    expect(localStorage.getItem(UNIT_KEY)).toBe('km');
    await act(async () => arrive({ region: 'US' }));
    expect(storedRequest()?.unit).toBeUndefined();
    expect(localStorage.getItem(UNIT_KEY)).toBe('km');
  });

  it('keeps a unit picked without a plan when the region of the phone arrives later', async () => {
    let arrive: (r: { region: string }) => void = () => undefined;
    onPhoneWithRegion(new Promise((resolve) => (arrive = resolve)));
    openSettings();
    fireEvent.click(unit('miles'));
    await act(async () => arrive({ region: 'DE' }));
    expect(chosen('miles')).toBe(true);
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
  });

  it('opens a stored plan without a stored unit in km, whatever the region', async () => {
    language('en-US');
    storeFixture('benchmark');
    openSettings();
    await act(() => Promise.resolve());
    expect(chosen('km')).toBe(true);
    expect(storedRequest()?.unit).toBeUndefined();
    expect(localStorage.getItem(UNIT_KEY)).toBeNull();
  });

  it('picking miles changes the labels, keeps the choice and leaves the plan alone', async () => {
    storeFixture('benchmark');
    openSettings();
    fireEvent.click(unit('miles'));
    screen.getByRole('dialog', { name: 'Plan in miles too?' });
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
    press('Not now');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storedChain().plan).toEqual(fixturePlans.benchmark);
    await open('#/workout/2026-12-12-run-1?date=2026-12-11');
    const text = () => document.body.textContent;
    await waitFor(() => expect(text()).toMatch(/\d\smi(?!n)/));
    expect(text()).not.toMatch(/\d\skm/);
    cleanup();
    openSettings();
    expect(chosen('miles')).toBe(true);
  });

  it('builds the plan that follows in miles at once', () => {
    storeFixture('benchmark');
    openSettings();
    fireEvent.click(unit('miles'));
    expect(storedChain().next?.plan.request.unit).toBe('mi');
    press('Not now');
    fireEvent.click(unit('km'));
    expect(storedChain().next?.plan.request.unit).toBeUndefined();
  });

  it('re-plans in miles after Apply; Undo brings the km plan back and keeps the labels', async () => {
    storeFixture('benchmark');
    openSettings();
    fireEvent.click(unit('miles'));
    press('Preview change');
    const preview = screen.getByRole('dialog', { name: 'Proposed change' });
    within(preview).getByText('Plan in miles: from 14 Dec');
    expect(storedChain().plan).toEqual(fixturePlans.benchmark);
    apply();
    expect(storedChain().plan.adjustments).toEqual([
      { kind: 'unit', from: '2026-12-14', unit: 'mi' },
    ]);
    expect(screen.queryByRole('button', { name: /^Your plan is still/ })).toBeNull();

    await open('#/changes?date=2026-12-11');
    await screen.findByText('Plan in miles: from 14 Dec');
    press('Undo');
    expect(storedChain().plan).toEqual(fixturePlans.benchmark);
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
    act(() => {
      window.location.hash = '#/settings?date=2026-12-11';
    });
    await screen.findByRole('button', { name: 'Your plan is still in km Change' });
    expect(chosen('miles')).toBe(true);
  });

  it('after Not now the row opens the sheet again, and going back to km opens none', () => {
    storeFixture('benchmark');
    openSettings();
    fireEvent.click(unit('miles'));
    press('Not now');
    press('Your plan is still in km Change');
    screen.getByRole('dialog', { name: 'Plan in miles too?' });
    press('Not now');
    fireEvent.click(unit('km'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Your plan is still/ })).toBeNull();
    expect(localStorage.getItem(UNIT_KEY)).toBe('km');
  });

  it('after a switch from a later Monday no row shows, and km can be planned again', () => {
    storeFixture('benchmark');
    openSettings();
    fireEvent.click(unit('miles'));
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2026-12-28' } });
    press('Preview change');
    apply();
    expect(screen.queryByRole('button', { name: /^Your plan is still/ })).toBeNull();
    fireEvent.click(unit('km'));
    screen.getByRole('dialog', { name: 'Plan in kilometres too?' });
    press('Preview change');
    apply();
    expect(storedChain().plan.weeks).toEqual(fixturePlans.benchmark.weeks);
  });

  it('a plan by time takes the unit without asking', () => {
    storeFixture('runWalkFirstTimer');
    openSettings();
    fireEvent.click(unit('miles'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Your plan is still/ })).toBeNull();
    expect(storedRequest()?.unit).toBe('mi');
    expect(storedChain().plan.weeks).toEqual(fixturePlans.runWalkFirstTimer.weeks);
  });

  it('asks nothing when no Monday is left', () => {
    vi.setSystemTime(new Date('2027-01-19T12:00:00'));
    storeFixture('benchmark');
    openSettings();
    fireEvent.click(unit('miles'));
    expect(chosen('miles')).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Your plan is still/ })).toBeNull();
  });

  it('keeps a run logged this week through a switch', () => {
    vi.setSystemTime(new Date('2026-12-14T12:00:00'));
    const { benchmark } = fixturePlans;
    const run = benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date === '2026-12-14');
    if (run === undefined) throw new Error('no run today');
    const logged = logSession(
      benchmark,
      { sessionId: run.id, date: run.date, status: 'done', effort: 3 },
      '2026-12-14',
    );
    saveChain(writeStorage, newChainState(logged, newId(new Date())));
    openSettings();
    fireEvent.click(unit('miles'));
    press('Preview change');
    apply();
    expect(storedChain().plan.adjustments).toEqual([
      { kind: 'unit', from: '2026-12-21', unit: 'mi' },
    ]);
    expect(storedChain().plan.log).toEqual(logged.log);
  });

  it('keeps the week of a treadmill run waiting for its speeds through a switch', async () => {
    vi.setSystemTime(new Date('2026-11-23T12:00:00'));
    const { request } = fixturePlans.benchmark;
    const plan = generatePlan({
      ...request,
      runner: { ...request.runner, availableDays: ['mon', 'wed', 'fri', 'sat'] },
    });
    // Planned for Wednesday and run on Monday
    const cruise = findSession(plan, '2026-11-25-run-1');
    if (cruise?.kind !== 'run') throw new Error('expected a run');
    expect(text.runName(cruise.nameId)).toBe('Cruise kilometres');
    saveChain(writeStorage, newChainState(plan, newId(new Date())));
    localStorage.setItem(
      IMPORT_KEY,
      JSON.stringify({
        fromWatch: [],
        treadmill: [{ planId: storedChain().currentId, plannedId: cruise.id, date: '2026-11-23' }],
      }),
    );
    openSettings();
    fireEvent.click(unit('miles'));
    press('Preview change');
    apply();
    expect(storedChain().plan.adjustments).toEqual([
      { kind: 'unit', from: '2026-11-30', unit: 'mi' },
    ]);
    expect(findSession(storedChain().plan, cruise.id)).toEqual(cruise);
    vi.setSystemTime(new Date('2026-11-25T12:00:00'));
    await open(`#/workout/${cruise.id}?date=2026-11-25`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add your treadmill speeds' }));
    expect(screen.getAllByRole('group', { name: /^Rep \d$/ })).toHaveLength(3);
  });

  it.each([
    ['mi', 'mi'],
    ['km', undefined],
  ] as const)('a launch in %s builds the plan that follows again in that unit', (stored, built) => {
    vi.setSystemTime(AFTER_RACE);
    const other = stored === 'mi' ? 'km' : 'mi';
    saveChain(
      writeStorage,
      rebuildNext(newChainState(fixturePlans.benchmark, newId(new Date())), other),
    );
    localStorage.setItem(UNIT_KEY, stored);
    openSettings();
    // The race is over, so the launch stores the follower it built as the current plan
    expect(storedRequest()?.kind).toBe('recovery');
    expect(storedRequest()?.unit).toBe(built);
  });

  // Storage refuses the unit until the returned spy is restored
  const refuseUnit = () => {
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    return vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === UNIT_KEY) throw new DOMException('full', 'QuotaExceededError');
      setItem(key, value);
    });
  };

  it('keeps the unsaved notice through a treadmill choice until the unit is saved', async () => {
    storeFixture('benchmark');
    const full = refuseUnit();
    openSettings();
    fireEvent.click(unit('miles'));
    press('Not now');
    await open('#/workout/2026-12-12-run-1?date=2026-12-11');
    fireEvent.click(await screen.findByRole('button', { name: 'Treadmill' }));
    expect(screen.getByRole('status').textContent).toContain("Couldn't save on this device.");
    full.mockRestore();
    press('Outdoor');
    expect(screen.queryByRole('status')).toBeNull();
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
  });

  it('says when the choice could not be saved', () => {
    storeFixture('benchmark');
    const full = refuseUnit();
    openSettings();
    fireEvent.click(unit('miles'));
    expect(chosen('miles')).toBe(true);
    const lost = "Couldn't save on this device. This change will be lost when you close the app.";
    expect(screen.getByText(lost).closest('[role="status"]')).toBeTruthy();
    full.mockRestore();
    press('Preview change');
    apply();
    expect(screen.queryByText(lost)).toBeNull();
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
  });

  it('sends the watch its workouts again in the new unit', async () => {
    native.on = true;
    const run = fixturePlans.benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.quality && s.date >= '2026-12-11');
    if (run === undefined) throw new Error('no hard run');
    vi.setSystemTime(new Date(`${run.date}T06:00:00`));
    localStorage.setItem(INDOOR_KEY, JSON.stringify([run.id]));
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: false });
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    storeFixture('benchmark');
    openSettings();
    const sent = () => JSON.stringify(watchPlugin.replaceAll.mock.lastCall);
    await waitFor(() => expect(sent()).toContain('km/h'));
    fireEvent.click(unit('miles'));
    await waitFor(() => expect(sent()).toContain('mph'));
    expect(sent()).not.toContain('km/h');
  });
});

describe('App tab bar and warnings', () => {
  const bar = () => screen.queryByRole('navigation', { name: 'Main' });
  const WORKOUT = '#/workout/2026-12-26-run-1?date=2026-12-11';

  it.each(['#/today', '#/plan', '#/activity'])('shows the tab bar on %s', (hash) => {
    storeFixture('benchmark');
    window.location.hash = `${hash}?date=2026-12-11`;
    render(<App />);
    expect(bar()).not.toBeNull();
  });

  it('marks the open tab as the current page', () => {
    storeFixture('benchmark');
    window.location.hash = '#/activity?date=2026-12-11';
    render(<App />);
    const main = bar();
    if (main === null) throw new Error('no tab bar');
    const links = within(main).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Today', null],
      ['Plan', null],
      ['Activity', 'page'],
    ]);
  });

  it.each([
    ['a workout', WORKOUT],
    ['a missing workout', '#/workout/nope?date=2026-12-11'],
    ['Settings', '#/settings?date=2026-12-11'],
    ['Fitness', '#/fitness?date=2026-12-11'],
    ['Records', '#/records?date=2026-12-11'],
    ['a run', '#/run/nope?date=2026-12-11'],
    ['zones', '#/zones?date=2026-12-11'],
    ['insights', '#/insights?date=2026-12-11'],
    ['all weeks', '#/weeks?date=2026-12-11'],
    ['Your plans', '#/plans?date=2026-12-11'],
    ['the paces', '#/paces?date=2026-12-11'],
    ['the changes', '#/changes?date=2026-12-11'],
    ['the developer view', '#/settings/developer?date=2026-12-11'],
    ['a past plan', '#/past/nope?date=2026-12-11'],
    ['the next plan', '#/next?date=2026-12-11'],
    ['a past workout', '#/past/nope/workout/nope?date=2026-12-11'],
    ['setup', '#/setup/kind'],
  ])('hides the tab bar on %s', (_name, hash) => {
    storeFixture('benchmark');
    window.location.hash = hash;
    render(<App />);
    expect(bar()).toBeNull();
  });

  it.each([
    ['a workout', WORKOUT, true],
    ['Settings', '#/settings?date=2026-12-11', true],
    ['setup', '#/setup/kind', false],
  ])('in a wide window has the right tabs on %s', (_name, hash, shown) => {
    const phone = window.innerWidth;
    Object.assign(window, { innerWidth: 1280 });
    storeFixture('benchmark');
    window.location.hash = hash;
    render(<App />);
    expect(bar() !== null).toBe(shown);
    Object.assign(window, { innerWidth: phone });
  });

  it.each([
    ['#/weeks', 'All weeks', 'Back to Plan', '#/plan'],
    ['#/plans', 'Your plans', 'Back to Plan', '#/plan'],
    ['#/paces', 'Paces and zones', 'Back to Plan', '#/plan'],
    ['#/changes', 'Changes', 'Back to Plan', '#/plan'],
    ['#/settings/developer', 'Developer', 'Back to Settings', '#/settings'],
  ])('%s opened on its own goes back to its parent', (hash, title, back, parent) => {
    storeFixture('benchmark');
    window.location.hash = `${hash}?date=2026-12-11`;
    render(<App />);
    const page = within(screen.getByRole('main'));
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(title);
    expect(page.getByRole('link', { name: back }).getAttribute('href')).toBe(
      `${parent}?date=2026-12-11`,
    );
  });

  it('a past plan opened from Your plans goes back there', async () => {
    vi.setSystemTime(AFTER_RACE);
    storeFixture('benchmark');
    window.location.hash = '#/plans';
    render(<App />);
    const past = await screen.findByRole('region', { name: 'Past' });
    fireEvent.click(within(past).getByRole('link'));
    expect(await screen.findByRole('link', { name: 'Back to Your plans' })).toBeTruthy();
  });

  describe('the five warnings', () => {
    const UNSAVED =
      "Couldn't save on this device. This change will be lost when you close the app.";
    const LOG_UNSAVED =
      "Your fitness history couldn't be saved. It will be rebuilt from your plan.";
    const RESULT_UNARCHIVED =
      "Your result is saved on your plan but couldn't be added to Past plans.";
    const LINED_DROPPED =
      "Your lined-up plan couldn't be restored. The start date isn't valid. Pick another one.";
    const warnings = () => screen.queryAllByRole('status').map((n) => n.textContent);
    const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    type Warning = { text: string; arrange: () => void; trigger?: () => void };
    const unsaved: Warning = {
      text: UNSAVED,
      arrange: () => storeFixture('benchmark'),
      trigger: () => act(() => writeErrorListeners.forEach((listener) => listener())),
    };
    const logUnsaved: Warning = {
      text: LOG_UNSAVED,
      arrange: () => {
        storeFixture('benchmark');
        silence();
        const setItem = localStorage.setItem.bind(localStorage);
        vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
          if (key === FITNESS_KEY) throw new DOMException('full', 'QuotaExceededError');
          setItem(key, value);
        });
      },
    };
    const linedDropped: Warning = {
      text: LINED_DROPPED,
      arrange: () => {
        silence();
        const lined = { ...draftToRequest(completeDraft('next')), startDate: '2027-13-01' };
        saveChain(writeStorage, {
          ...newChainState(fixturePlans.baseOpenEnded, newId(new Date())),
          lined,
        });
      },
    };
    const archiveFailed: Warning = {
      text: ARCHIVE_FAILED_NOTICE,
      arrange: () => {
        vi.setSystemTime(AFTER_RACE);
        storeFixture('benchmark');
        fullArchive();
      },
    };

    it.each([
      ['the save warning', unsaved],
      ['the fitness history warning', logUnsaved],
      ['the lined-up plan warning', linedDropped],
      ['the archive warning', archiveFailed],
    ])('shows %s on Today and on a workout', async (_name, w) => {
      w.arrange();
      window.location.hash = '#/today?date=2026-12-11';
      const { unmount } = render(<App />);
      w.trigger?.();
      await waitFor(() => expect(warnings()).toContain(w.text));
      unmount();

      window.location.hash = WORKOUT;
      render(<App />);
      w.trigger?.();
      await waitFor(() => expect(warnings()).toContain(w.text));
    });

    it('shows a warning on a workout once, under its hero', async () => {
      unsaved.arrange();
      window.location.hash = WORKOUT;
      render(<App />);
      unsaved.trigger?.();
      await waitFor(() => expect(warnings()).toEqual([UNSAVED]));
      const hero = screen.getByRole('heading', { level: 1 }).closest('.effort-hero');
      const notice = screen.getByText(UNSAVED);
      expect(hero?.compareDocumentPosition(notice)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it.each([
      ['a missing workout', '#/workout/nope?date=2026-12-11'],
      ['a workout of a missing plan', '#/past/nope/workout/nope?date=2026-12-11'],
      ['Plan', '#/plan?date=2026-12-11'],
    ])('shows a warning once on %s', async (_name, hash) => {
      unsaved.arrange();
      window.location.hash = hash;
      render(<App />);
      unsaved.trigger?.();
      await waitFor(() => expect(warnings()).toEqual([UNSAVED]));
    });

    it('shows the unarchived result warning on Today and on a workout', async () => {
      vi.setSystemTime(AFTER_RACE);
      const { recovery } = raceChain();
      saveChain(writeStorage, newChainState(recovery, newId(new Date())));
      window.location.hash = '#/today';
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: 'Add your race result' }));
      const sheet = screen.getByRole('dialog', { name: 'Your race result' });
      fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:30' } });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('status').textContent).toBe(RESULT_UNARCHIVED);

      const session = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
      window.location.hash = `#/workout/${session?.id}`;
      await waitFor(() => expect(bar()).toBeNull());
      expect(screen.getByRole('status').textContent).toBe(RESULT_UNARCHIVED);
    });
  });
});

const START_TIMES_UNREADABLE = "Your saved start times couldn't be read. Set them again.";

describe('App with start times it cannot read', () => {
  it('says so and leaves them stored', async () => {
    storeFixture('benchmark');
    localStorage.setItem(START_TIMES_KEY, 'not json');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    expect(await screen.findByText(START_TIMES_UNREADABLE)).toBeTruthy();
    expect(localStorage.getItem(START_TIMES_KEY)).toBe('not json');
  });

  it('says nothing without a plan to set them in', async () => {
    localStorage.setItem(START_TIMES_KEY, 'not json');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    await screen.findByRole('navigation');
    expect(screen.queryByText(START_TIMES_UNREADABLE)).toBeNull();
  });

  it('says nothing when it can read them', async () => {
    storeFixture('benchmark');
    localStorage.setItem(START_TIMES_KEY, '{"2026-12-14-run-1":"18:00"}');
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    await screen.findByRole('navigation');
    expect(screen.queryByText(START_TIMES_UNREADABLE)).toBeNull();
  });
});

describe('App start times', () => {
  const RUN = '2026-12-26-run-1';
  const openTime = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start time/ }));
  };
  const stored = () => JSON.parse(localStorage.getItem(START_TIMES_KEY) ?? 'null') as unknown;

  it('a time saves at once, is no plan change, and stays with a moved session until removed', async () => {
    storeFixture('benchmark');
    window.location.hash = `#/workout/${RUN}?date=2026-12-11`;
    render(<App />);
    await openTime();
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '18:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await dateLabel('Sat 26 Dec 2026 · 18:00')).toBeTruthy();
    expect(stored()).toEqual({ [RUN]: '18:00' });
    expect(storedChain().history).toEqual([]);

    await openMove();
    fireEvent.click(screen.getByRole('button', { name: /^Friday 25 Dec/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await dateLabel('Fri 25 Dec 2026 · 18:00')).toBeTruthy();

    await openTime();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the time' }));
    expect(await dateLabel('Fri 25 Dec 2026')).toBeTruthy();
    expect(stored()).toBeNull();
  });

  it('shows no time on the pages of the next plan', async () => {
    const chain = rebuildNext(newChainState(fixturePlans.benchmark, newId(new Date())), 'km');
    saveChain(writeStorage, chain);
    const next = chain.next?.plan.weeks[0]?.sessions[0];
    if (next === undefined) throw new Error('expected a next plan');
    localStorage.setItem(START_TIMES_KEY, JSON.stringify({ [next.id]: '18:00' }));
    window.location.hash = `#/past/next/workout/${next.id}?date=2026-12-11`;
    render(<App />);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(/18:00/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});

describe('App sync', () => {
  const ADDRESS = 'https://run.example.com';
  type Call = { method: string; path: string; body: unknown; unit: string | null };
  let calls: Call[];
  let answer: (call: Call) => { status: number; body: unknown };

  // The phone with a plan, the watch loop off and Health not asked, so nothing is imported
  beforeEach(() => {
    native.on = true;
    localStorage.setItem(OFF_KEY, '1');
    watchPlugin.status.mockResolvedValue({ supported: true, authorization: 'authorized' });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: false });
    runImport.setEnabled.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    serverConnect.getKey.mockResolvedValue({ key: 'device-key' });
    serverConnect.deleteKey.mockResolvedValue(undefined);
    storeFixture('benchmark');
    calls = [];
    answer = () => ({ status: 200, body: { operations: [], more: false } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit) => {
        // The version check before the first request
        if (input === `${ADDRESS}/health`) {
          return new Response(JSON.stringify({ app: 'plansays', server: '0.6.0' }));
        }
        const call: Call = {
          method: init.method ?? 'GET',
          path: input.slice(ADDRESS.length),
          body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
          unit: localStorage.getItem(UNIT_KEY),
        };
        calls.push(call);
        const { status, body } = answer(call);
        return new Response(JSON.stringify(body), { status });
      }),
    );
  });

  const confirmedDoc = () => loadTrainingDocument(readWriteStorage, '2026-12-11').doc;
  const connect = () => {
    const state: SyncState = {
      connection: { address: ADDRESS, account: 'runner', generation: 'gen-1' },
      confirmed: { version: 3, doc: confirmedDoc() },
      queue: [],
    };
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
  };
  const storedSync = () => JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null') as SyncState;
  const openSettings = () => {
    window.location.hash = '#/settings?date=2026-12-11';
    render(<App />);
  };
  const pickMiles = () =>
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Units' })).getByRole('button', { name: 'miles' }),
    );
  const sent = () => calls.filter((c) => c.method === 'POST' && c.path === '/api/operations');

  it('with no server, a change saves as today and nothing is sent', async () => {
    openSettings();
    pickMiles();
    expect(localStorage.getItem(UNIT_KEY)).toBe('mi');
    await act(() => Promise.resolve());
    expect(fetch).not.toHaveBeenCalled();
    expect(serverConnect.getKey).not.toHaveBeenCalled();
    expect(localStorage.getItem(SYNC_KEY)).toBeNull();
  });

  it('connected, start times it cannot read come back from the server, and the notice goes', async () => {
    const id = storedChain().plan.weeks[0]?.sessions[0]?.id ?? '';
    localStorage.setItem(START_TIMES_KEY, JSON.stringify({ [id]: '18:00' }));
    connect();
    localStorage.setItem(START_TIMES_KEY, 'not json');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    openSettings();
    await waitFor(() =>
      expect(localStorage.getItem(START_TIMES_KEY)).toBe(JSON.stringify({ [id]: '18:00' })),
    );
    expect(localStorage.getItem(START_TIMES_REJECTED_KEY)).toBe('not json');
    await waitFor(() => expect(screen.queryByText(START_TIMES_UNREADABLE)).toBeNull());
  });

  it('with no server, a new language is sent nowhere', async () => {
    appSettings.setLanguage.mockResolvedValue(undefined);
    window.location.hash = '#/settings?date=2026-12-11';
    render(
      <LanguageProvider region="IE">
        <App />
      </LanguageProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Language/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Magyar' }));
    await act(() => Promise.resolve());
    expect(fetch).not.toHaveBeenCalled();
  });

  it('connected, a change is sent after it applies', async () => {
    connect();
    const doc = confirmedDoc();
    answer = (call) => {
      if (call.method === 'GET') return { status: 200, body: { operations: [], more: false } };
      const { operation } = call.body as { operation: Operation };
      return {
        status: 200,
        body: {
          status: 'applied',
          generation: 'gen-1',
          version: 4,
          fingerprint: fingerprint(applyOperation(doc, operation).doc),
          outcome: { kind: 'none' },
        },
      };
    };
    openSettings();
    await waitFor(() => expect(storedSync().syncedAt).toBeDefined());
    pickMiles();
    await waitFor(() => expect(storedSync().confirmed.version).toBe(4));
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      unit: 'mi',
      body: { base: 3, operation: { op: 'setUnit', args: { unit: 'mi' } } },
    });
    expect(storedSync().queue).toEqual([]);
  });

  const openStartTime = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start time/ }));
  };
  const saveTime = (value: string) => {
    fireEvent.change(screen.getByLabelText('Time'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  };

  it('connected, a start time that is already set is not sent', async () => {
    connect();
    let server = confirmedDoc();
    let version = 3;
    answer = (call) => {
      if (call.method === 'GET') return { status: 200, body: { operations: [], more: false } };
      server = applyOperation(server, (call.body as { operation: Operation }).operation).doc;
      version++;
      return {
        status: 200,
        body: {
          status: 'applied',
          generation: 'gen-1',
          version,
          fingerprint: fingerprint(server),
          outcome: { kind: 'none' },
        },
      };
    };
    window.location.hash = '#/workout/2026-12-26-run-1?date=2026-12-11';
    render(<App />);
    await waitFor(() => expect(storedSync().syncedAt).toBeDefined());
    for (const time of ['18:00', '18:00', '19:00']) {
      await openStartTime();
      saveTime(time);
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    // The last one arrives after anything the second would have sent
    await waitFor(() => expect(server.startTimes).toEqual({ '2026-12-26-run-1': '19:00' }));
    const session = { planId: server.chain?.currentId, plannedId: '2026-12-26-run-1' };
    expect(sent().map((c) => (c.body as { operation: Operation }).operation.args)).toEqual([
      { ...session, time: '18:00' },
      { ...session, time: '19:00' },
    ]);
  });

  it('refuses a start time for a session another device logged while the sheet was open', async () => {
    vi.setSystemTime(new Date('2026-12-12T12:00:00'));
    connect();
    const sessionId = '2026-12-12-run-1';
    window.location.hash = `#/workout/${sessionId}?date=2026-12-12`;
    render(<App />);
    await waitFor(() => expect(storedSync().syncedAt).toBeDefined());
    await openStartTime();
    const fromOtherDevice = makeOperation(
      {
        op: 'logSession',
        args: { entry: { sessionId, date: '2026-12-12', status: 'skipped', skipReason: 'ill' } },
      },
      { today: '2026-12-12', at: '2026-12-12T11:00:00.000Z' },
      [],
    );
    answer = () => ({
      status: 200,
      body: {
        operations: [{ version: 4, id: 'other-1', operation: fromOtherDevice }],
        more: false,
      },
    });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(storedChain().plan.log).toHaveLength(1));
    saveTime('18:00');
    const dialog = within(screen.getByRole('dialog', { name: 'Start time' }));
    expect(dialog.getByText("The start time of a logged session can't be changed.")).toBeTruthy();
    expect(localStorage.getItem(START_TIMES_KEY)).toBeNull();
    expect(sent()).toEqual([]);
  });

  describe('when another device swaps two runs while the start time sheet is open', () => {
    const RUN = '2026-12-26-run-1';
    const other = fixturePlans.benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date > '2026-12-20' && s.id !== RUN) as RunSession;

    const openThenSwap = async (startTimes: Record<string, string>) => {
      localStorage.setItem(START_TIMES_KEY, JSON.stringify(startTimes));
      connect();
      window.location.hash = `#/workout/${RUN}?date=2026-12-11`;
      render(<App />);
      await waitFor(() => expect(storedSync().syncedAt).toBeDefined());
      await openStartTime();
      const swap = makeOperation(
        {
          op: 'moveSession',
          args: { sessionId: RUN, toDate: other.date },
          entry: { id: 'e1', note: { kind: 'easeBackIn' } },
        },
        { today: '2026-12-11', at: '2026-12-11T11:00:00.000Z' },
        [],
      );
      answer = () => ({
        status: 200,
        body: { operations: [{ version: 4, id: 'other-1', operation: swap }], more: false },
      });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      // The other run is now at the address of the page
      await waitFor(() => {
        const here = storedChain().plan.weeks.flatMap((w) => w.sessions);
        expect(here.find((s) => s.id === RUN)).toMatchObject({ movedFrom: other.date });
      });
    };
    const stored = () => JSON.parse(localStorage.getItem(START_TIMES_KEY) ?? 'null') as unknown;

    it('saves the time on the run the sheet was opened for', async () => {
      await openThenSwap({});
      saveTime('18:00');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(stored()).toEqual({ [RUN]: '18:00' });
    });

    it.each([
      ['both runs have one', { [RUN]: '18:00', [other.id]: '07:00' }, { [other.id]: '07:00' }],
      ['the other run has none', { [RUN]: '18:00' }, null],
    ])('removes the time of that run when %s', async (_, startTimes, left) => {
      await openThenSwap(startTimes);
      fireEvent.click(screen.getByRole('button', { name: 'Remove the time' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(stored()).toEqual(left);
    });
  });

  it('connected, tells a server that knows it the language in use and the region', async () => {
    connect();
    appSettings.setLanguage.mockResolvedValue(undefined);
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input).endsWith('/health')
        ? new Response(JSON.stringify({ app: 'plansays', server: '0.6.0' }))
        : new Response(JSON.stringify({ operations: [], more: false })),
    );
    const languages = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([input]) => !String(input).endsWith('/health'))
        .map(([, init]) => new Headers(init?.headers).get('PlanSays-Language'));
    window.location.hash = '#/settings?date=2026-12-11';
    render(
      <LanguageProvider region="IE">
        <App />
      </LanguageProvider>,
    );
    await waitFor(() => expect(languages()).toEqual(['en-IE']));
    const choose = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: /^Language/ }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
    };
    // The same language as the phone's: nothing to tell
    choose('English');
    await act(() => Promise.resolve());
    choose('Magyar');
    await waitFor(() => expect(languages()).toEqual(['en-IE', 'hu-IE']));
    // The flow a connect starts with, on the server's own page
    window.location.hash = '#/settings/server?date=2026-12-11';
    await waitFor(() => expect(appConnectFlow).toHaveBeenCalled());
    const [, , language] = vi.mocked(appConnectFlow).mock.lastCall ?? [];
    expect(language?.()).toBe('hu-IE');
  });

  it('connected, imported runs and a change made while they save are sent in the order they apply', async () => {
    connect();
    let release: () => void = () => undefined;
    flushGate.wait = new Promise((resolve) => (release = resolve));
    const run = {
      workoutId: 'w1',
      source: { bundleId: 'com.apple.health.test', name: 'Workout' },
      start: new Date(Date.parse(noonOn('2026-12-10')) - 1_800_000).toISOString(),
      end: noonOn('2026-12-10'),
      indoor: false,
      distanceM: 5000,
      movingS: 1800,
      elapsedS: 1800,
      steps: [],
      track: [],
    };
    runImport.foundRuns.mockResolvedValue({ runs: [run], failed: 0, unreadable: [] });
    runImport.status.mockResolvedValue({ available: true, asked: true, historyAsked: true });
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    let server = confirmedDoc();
    let version = 3;
    answer = (call) => {
      if (call.method === 'GET') return { status: 200, body: { operations: [], more: false } };
      server = applyOperation(server, (call.body as { operation: Operation }).operation).doc;
      version++;
      return {
        status: 200,
        body: {
          status: 'applied',
          generation: 'gen-1',
          version,
          fingerprint: fingerprint(server),
          outcome: { kind: 'none' },
        },
      };
    };
    try {
      openSettings();
      // The runs are applied and sent; their save waits
      await waitFor(() => expect(sent()).toHaveLength(1));
      pickMiles();
      await waitFor(() => expect(sent()).toHaveLength(2));
    } finally {
      release();
      flushGate.wait = undefined;
    }
    expect(sent().map((c) => (c.body as { operation: Operation }).operation.op)).toEqual([
      'importRuns',
      'setUnit',
    ]);
    await waitFor(() => expect(storedSync().confirmed.version).toBe(5));
  });

  it.each([
    ['#/insights', 'Pace check'],
    ['#/weeks', 'All weeks'],
    ['#/plans', 'Your plans'],
    ['#/paces', 'Paces and zones'],
    ['#/changes', 'Changes'],
  ])('a confirmed document without a chain takes the plan from under %s', async (path, title) => {
    const { chain, ...rest } = confirmedDoc();
    expect(chain).toBeDefined();
    const state: SyncState = {
      connection: { address: ADDRESS, account: 'runner', generation: 'gen-1' },
      confirmed: { version: 3, doc: rest },
      queue: [],
    };
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
    window.location.hash = `${path}?date=2026-12-11`;
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-11'));
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(localStorage.getItem(PLAN_KEY)).toBeNull();
  });

  it('a plan pulled from the server replaces Start a plan and the unreadable-plan notice on Today', async () => {
    const { chain, ...rest } = confirmedDoc();
    expect(chain).toBeDefined();
    const state: SyncState = {
      connection: { address: ADDRESS, account: 'runner', generation: 'gen-1' },
      confirmed: { version: 3, doc: rest },
      queue: [],
    };
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
    localStorage.setItem(PLAN_KEY, 'garbage');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fromOtherDevice = makeOperation(
      {
        op: 'startPlan',
        args: { request: fixturePlans.benchmark.request, id: 'other-plan', unit: 'km' },
      },
      { today: '2026-12-11', at: '2026-12-11T08:00:00.000Z' },
      [],
    );
    let pulled = false;
    answer = () => {
      const operations = pulled ? [] : [{ version: 4, id: 'other-1', operation: fromOtherDevice }];
      pulled = true;
      return { status: 200, body: { operations, more: false } };
    };
    window.location.hash = '#/today?date=2026-12-11';
    render(<App />);
    expect(await screen.findByRole('group', { name: 'Week' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a plan' })).toBeNull();
    expect(screen.queryByText(SETUP_NOTICE)).toBeNull();
    expect(storedChain().currentId).toBe('other-plan');
  });

  it('connected, opening the app catches up', async () => {
    connect();
    const fromOtherDevice = makeOperation(
      { op: 'setUnit', args: { unit: 'mi' } },
      { today: '2026-12-11', at: '2026-12-11T08:00:00.000Z' },
      [],
    );
    answer = () => ({
      status: 200,
      body: {
        operations: [{ version: 4, id: 'other-1', operation: fromOtherDevice }],
        more: false,
      },
    });
    openSettings();
    await waitFor(() => expect(localStorage.getItem(UNIT_KEY)).toBe('mi'));
    expect(calls[0]).toMatchObject({
      method: 'GET',
      path: '/api/operations?generation=gen-1&after=3',
    });
    expect(storedSync().confirmed.version).toBe(4);
    expect(sent()).toEqual([]);

    // Back in the app it catches up again
    answer = () => ({ status: 200, body: { operations: [], more: false } });
    const before = calls.length;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(calls.length).toBe(before + 1));
    expect(calls[before]).toMatchObject({
      path: '/api/operations?generation=gen-1&after=4&last=other-1',
    });
  });

  it('a refused change shows one notice', async () => {
    connect();
    answer = (call) =>
      call.method === 'GET'
        ? { status: 200, body: { operations: [], more: false } }
        : {
            status: 422,
            body: {
              status: 'refused',
              error: {
                name: 'InvalidRequestError',
                message: 'unit is not allowed',
                problem: { code: 'too-windy' },
              },
            },
          };
    openSettings();
    await waitFor(() => expect(storedSync().syncedAt).toBeDefined());
    pickMiles();
    const text =
      "“Distance unit” couldn't be made on your server's plan. Something went wrong, so it was undone on this phone.";
    await waitFor(() => expect(screen.getByText(text)).toBeTruthy());
    // Shown once: another sync and a re-render keep one notice
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2));
    expect(screen.getAllByText(text)).toHaveLength(1);
    expect(localStorage.getItem(UNIT_KEY)).toBe('km');
  });

  describe('several refused changes', () => {
    // Easy runs moved to another day, waiting to be sent
    const waitingMoves = (moves: readonly { from: string; to: string }[]) => {
      const queue = moves.map(({ from, to }, i) => ({
        id: `q${i}`,
        base: 3,
        operation: makeOperation(
          {
            op: 'moveSession',
            args: { sessionId: `${from}-run-1`, toDate: to },
            entry: {
              id: `e${i}`,
              note: { kind: 'move', session: 'easy', fromDate: from, toDate: to },
            },
          },
          { today: '2026-12-11', at: '2026-12-11T09:00:00.000Z' },
          [],
        ),
        expect: 'seen',
      }));
      const state: SyncState = {
        connection: { address: ADDRESS, account: 'runner', generation: 'gen-1' },
        confirmed: { version: 3, doc: confirmedDoc() },
        queue,
      };
      localStorage.setItem(SYNC_KEY, JSON.stringify(state));
      answer = (call) =>
        call.method === 'GET'
          ? { status: 200, body: { operations: [], more: false } }
          : {
              status: 422,
              body: {
                status: 'refused',
                error: {
                  name: 'InvalidRequestError',
                  message: 'x',
                  problem: { code: 'too-windy' },
                },
              },
            };
    };
    const refusedTexts = () =>
      screen.queryAllByText(/couldn't be made on your server's plan/).map((n) => n.textContent);
    const refusedMove = (day: string) =>
      `“Move Easy run to ${day}” couldn't be made on your server's plan. Something went wrong, so it was undone on this phone.`;

    it('show one notice when they read the same', async () => {
      // Wednesday in two different weeks
      waitingMoves([
        { from: '2026-12-15', to: '2026-12-16' },
        { from: '2026-12-22', to: '2026-12-23' },
      ]);
      openSettings();
      await waitFor(() => expect(sent()).toHaveLength(2));
      await waitFor(() => expect(storedSync().queue).toEqual([]));
      expect(refusedTexts()).toEqual([refusedMove('Wednesday')]);
    });

    it('show a notice each when they read differently', async () => {
      waitingMoves([
        { from: '2026-12-15', to: '2026-12-16' },
        { from: '2026-12-22', to: '2026-12-25' },
      ]);
      openSettings();
      await waitFor(() => expect(refusedTexts()).toHaveLength(2));
      expect(refusedTexts()).toEqual([refusedMove('Wednesday'), refusedMove('Friday')]);
    });
  });

  describe('a change waiting for a re-check', () => {
    const move = makeOperation(
      {
        op: 'moveSession',
        args: { sessionId: '2026-12-31-run-1', toDate: '2027-01-02' },
        entry: {
          id: 'e1',
          note: {
            kind: 'move',
            session: 'intervals-800',
            fromDate: '2026-12-31',
            toDate: '2027-01-02',
          },
        },
      },
      { today: '2026-12-11', at: '2026-12-11T09:00:00.000Z' },
      [],
    );
    const card = () => screen.queryByRole('region', { name: 'Check a change again' });
    // The server's plan after the change, as its re-check answer carries it
    let server: ReturnType<typeof confirmedDoc>;

    beforeEach(() => {
      const doc = confirmedDoc();
      const before = applyOperation(
        doc,
        makeOperation(
          {
            op: 'moveSession',
            args: { sessionId: '2027-01-02-run-1', toDate: '2027-01-01' },
            entry: {
              id: 'o1',
              note: { kind: 'move', session: 'easy', fromDate: '2027-01-02', toDate: '2027-01-01' },
            },
          },
          { today: '2026-12-11', at: '2026-12-11T08:00:00.000Z' },
          [],
        ),
      ).doc;
      server = applyOperation(before, move).doc;
      // Caught up to the server's version after its answer
      const state: SyncState = {
        connection: { address: ADDRESS, account: 'runner', generation: 'gen-1' },
        confirmed: { version: 5, doc: before },
        queue: [{ id: 'q1', base: 3, operation: move, expect: 'seen' }],
        hold: { kind: 'recheck', id: 'q1', version: 5, document: server },
      };
      localStorage.setItem(SYNC_KEY, JSON.stringify(state));
      window.location.hash = '#/today?date=2026-12-11';
    });

    const openPreview = async () => {
      render(<App />);
      const shown = await waitFor(() => {
        const found = card();
        if (!found) throw new Error('no card');
        return found;
      });
      expect(
        within(shown).getByText(
          'Your plan has changed since “Move 800 m intervals to Saturday”, so this change has another result now.',
        ),
      ).toBeTruthy();
      fireEvent.click(within(shown).getByRole('button', { name: 'Check a change again' }));
      return screen.getByRole('dialog');
    };

    it('Apply sends it again on the server’s plan', async () => {
      // The server is gone again, so the change waits
      answer = (call) =>
        call.method === 'GET'
          ? { status: 200, body: { operations: [], more: false } }
          : { status: 503, body: {} };
      const dialog = await openPreview();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
      await waitFor(() => expect(sent()).toHaveLength(1));
      const body = sent()[0]?.body as { id: string; base: number; expect: string };
      expect(body).toMatchObject({ base: 5, expect: fingerprint(server) });
      expect(body.id).not.toBe('q1');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(card()).toBeNull();
    });

    it('Drop it removes it and sends nothing', async () => {
      const dialog = await openPreview();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Drop it' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(storedSync().queue).toEqual([]);
      expect(storedSync().hold).toBeUndefined();
      expect(card()).toBeNull();
      expect(sent()).toEqual([]);
    });
  });
});

describe('App welcome', () => {
  const HOW = 'How Plan Says Run works';
  const WHERE = 'Where should your training live?';
  const WATCH_SHEET = 'Runs on your Apple Watch';
  const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

  // An iPhone without the welcome done. watchAsked and healthAsked: what iOS was asked before
  const onIPhone = ({ watchAsked = false, healthAsked = false } = {}) => {
    native.on = true;
    delete window.plansaysSkipWelcome;
    watchPlugin.status.mockResolvedValue({
      supported: true,
      authorization: watchAsked ? 'authorized' : 'notDetermined',
    });
    watchPlugin.replaceAll.mockResolvedValue({ scheduled: [], missing: [] });
    runImport.status.mockResolvedValue({
      available: true,
      asked: healthAsked,
      historyAsked: healthAsked,
    });
    runImport.setEnabled.mockResolvedValue(undefined);
    runImport.markHandled.mockResolvedValue(undefined);
    runImport.finished.mockResolvedValue(undefined);
    runImport.addListener.mockResolvedValue({ remove: async () => undefined });
    appSettings.region.mockResolvedValue({ region: 'IE' });
  };
  const thisPhoneOnly = async () => {
    await heading(WHERE);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('button', { name: 'Start a plan' });
  };

  it('a fresh iPhone install opens on the welcome', async () => {
    onIPhone();
    render(<App />);
    expect(await heading(HOW)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a plan' })).toBeNull();
  });

  it('the web opens on Today', async () => {
    delete window.plansaysSkipWelcome;
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: HOW })).toBeNull();
  });

  it('Android opens on Today', async () => {
    onIPhone();
    native.platform = 'android';
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: HOW })).toBeNull();
  });

  it('shows nothing until it is known whether Watch and Health were asked', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    watchPlugin.status.mockReturnValue(new Promise(() => undefined));
    render(<App />);
    await waitFor(() => expect(runImport.status).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: HOW })).toBeNull();
    expect(screen.queryByRole('heading', { name: WHERE })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start a plan' })).toBeNull();
  });

  it('Continue on page 1 asks for the Watch, then Health, then shows page 2', async () => {
    onIPhone();
    const asked: string[] = [];
    watchPlugin.requestAuthorization.mockImplementation(async () => {
      asked.push('watch');
      return { supported: true, authorization: 'authorized' };
    });
    runImport.requestAuthorization.mockImplementation(async () => {
      asked.push('health');
      return { available: true, asked: true, historyAsked: true };
    });
    render(<App />);
    await heading(HOW);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await heading(WHERE)).toBeTruthy();
    expect(asked).toEqual(['watch', 'health']);
  });

  it('Not now asks nothing and turns the watch off, so no Watch sheet follows', async () => {
    onIPhone();
    storeFixture('benchmark');
    render(<App />);
    await heading(HOW);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Not now' }));
    await heading(WHERE);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await dateLabel('Friday 11 December');
    expect(watchPlugin.requestAuthorization).not.toHaveBeenCalled();
    expect(runImport.requestAuthorization).not.toHaveBeenCalled();
    expect(localStorage.getItem(OFF_KEY)).toBe('1');
    expect(screen.queryByText(WATCH_SHEET)).toBeNull();
  });

  it('page 1 is skipped when Watch and Health were already asked', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    render(<App />);
    expect(await heading(WHERE)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: HOW })).toBeNull();
  });

  it('page 1 shows when Health was not asked yet, even with the Watch asked', async () => {
    onIPhone({ watchAsked: true });
    render(<App />);
    expect(await heading(HOW)).toBeTruthy();
  });

  it('page 1 shows when the Health permission cannot be read, and only the error name is logged', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    runImport.status.mockRejectedValue(new TypeError('no'));
    render(<App />);
    expect(await heading(HOW)).toBeTruthy();
    expect(error).toHaveBeenCalledWith(
      'Could not read the Health permission for the welcome: TypeError',
    );
  });

  it('page 1 shows when the Watch permission cannot be read, and only the error name is logged', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    watchPlugin.status.mockRejectedValue(new TypeError('no'));
    render(<App />);
    expect(await heading(HOW)).toBeTruthy();
    expect(screen.getByText('On your Apple Watch')).toBeTruthy();
    expect(error).toHaveBeenCalledWith(
      'Could not read the Watch permission for the welcome: TypeError',
    );
  });

  it.each([
    ['Watch', () => watchPlugin.status],
    ['Health', () => runImport.status],
  ])(
    'page 1 shows after 10 seconds when the %s permission read never answers',
    async (what, read) => {
      onIPhone({ watchAsked: true, healthAsked: true });
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      read().mockReturnValue(new Promise(() => undefined));
      render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(9_999));
      expect(screen.queryByRole('heading', { name: HOW })).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(screen.getByRole('heading', { level: 1, name: HOW })).toBeTruthy();
      expect(error).toHaveBeenCalledWith(
        `Could not read the ${what} permission for the welcome: TimeoutError`,
      );
    },
  );

  it('the Health backfill and run import wait until the welcome ends', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    render(<App />);
    await heading(WHERE);
    await waitFor(() => expect(watchPlugin.status).toHaveBeenCalled());
    expect(runImport.historyCount).not.toHaveBeenCalled();
    // Each import run ends with finished, also without a plan to log runs in
    expect(runImport.finished).not.toHaveBeenCalled();
    await thisPhoneOnly();
    await waitFor(() => expect(runImport.historyCount).toHaveBeenCalled());
    await waitFor(() => expect(runImport.finished).toHaveBeenCalled());
  });

  it('the Watch sheet never shows over the welcome', async () => {
    onIPhone();
    storeFixture('benchmark');
    render(<App />);
    await heading(HOW);
    await waitFor(() => expect(watchPlugin.status).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.queryByText(WATCH_SHEET)).toBeNull();
  });

  it('after the welcome a second launch opens on Today', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    render(<App />);
    await thisPhoneOnly();
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    cleanup();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: WHERE })).toBeNull();
  });

  it('without WorkoutKit, Continue on page 1 asks only Health, then shows page 2', async () => {
    onIPhone();
    watchPlugin.status.mockResolvedValue({ supported: false, authorization: 'notDetermined' });
    runImport.requestAuthorization.mockResolvedValue({
      available: true,
      asked: true,
      historyAsked: true,
    });
    render(<App />);
    await heading(HOW);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await heading(WHERE)).toBeTruthy();
    expect(runImport.requestAuthorization).toHaveBeenCalledOnce();
    expect(watchPlugin.requestAuthorization).not.toHaveBeenCalled();
  });

  it('without a paired Watch asks only Health, and does not ask again over a plan', async () => {
    onIPhone();
    storeFixture('benchmark');
    watchPlugin.status.mockResolvedValue({
      supported: true,
      paired: false,
      authorization: 'notDetermined',
    });
    runImport.requestAuthorization.mockResolvedValue({
      available: true,
      asked: true,
      historyAsked: false,
    });
    render(<App />);
    await heading(HOW);
    expect(screen.queryByText('On your Apple Watch')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await heading(WHERE);
    expect(runImport.requestAuthorization).toHaveBeenCalledOnce();
    expect(watchPlugin.requestAuthorization).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('group', { name: 'Week' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a server connected from page 2 ends the welcome, and the next launch skips it', async () => {
    const ADDRESS = 'https://run.example.com';
    onIPhone({ watchAsked: true, healthAsked: true });
    serverConnect.getKey.mockResolvedValue({ key: 'device-key' });
    const fetch = vi.fn(
      async () => new Response(JSON.stringify({ operations: [], more: false }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetch);
    const state: SyncState = {
      connection: { address: ADDRESS, account: 'runner', generation: 'gen-1' },
      confirmed: {
        version: 1,
        doc: loadTrainingDocument(readWriteStorage, '2026-12-11').doc,
      },
      queue: [],
    };
    const connect = vi.fn<ConnectFlow['connect']>(async () => ({ kind: 'connected', state }));
    vi.mocked(appConnectFlow).mockReturnValue(() => ({
      connect,
      finishChoice: vi.fn(),
      abandonChoice: vi.fn(),
      resumeChoice: vi.fn(),
    }));
    render(<App />);
    await heading(WHERE);
    fireEvent.click(screen.getByRole('radio', { name: /My Plan Says Run server/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const sheet = within(screen.getByRole('dialog'));
    fireEvent.change(sheet.getByLabelText('Server address'), { target: { value: ADDRESS } });
    fireEvent.click(sheet.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('button', { name: 'Start a plan' });
    expect(connect).toHaveBeenCalledWith(ADDRESS);
    // The connected server syncs
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    cleanup();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: WHERE })).toBeNull();
  });

  it('Today opens only once the welcome being seen is saved', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    let release: () => void = () => undefined;
    render(<App />);
    await heading(WHERE);
    flushGate.wait = new Promise((resolve) => (release = resolve));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await act(async () => {});
    expect(screen.getByRole('heading', { level: 1, name: WHERE })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a plan' })).toBeNull();
    release();
    expect(await screen.findByRole('button', { name: 'Start a plan' })).toBeTruthy();
  });

  it('Today opens even when the welcome being seen cannot be saved, and the failure is logged', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<App />);
    await heading(WHERE);
    flushFails.on = true;
    await thisPhoneOnly();
    expect(error).toHaveBeenCalledWith('Could not save that the welcome was seen: Error');
  });

  it('after a restore from the welcome the relaunched app opens without it', async () => {
    onIPhone({ watchAsked: true, healthAsked: true });
    render(<App />);
    await heading(WHERE);
    fireEvent.click(screen.getByRole('radio', { name: /A file from before/ }));
    fireEvent.change(screen.getByLabelText('Choose a file to restore'), {
      target: {
        files: [
          new File([JSON.stringify(exampleExport)], 'plansays.json', { type: 'application/json' }),
        ],
      },
    });
    fireEvent.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Restore' }),
    );
    await waitFor(() => expect(restart.restartApp).toHaveBeenCalledOnce());
    cleanup();
    render(<App />);
    await waitFor(() => expect(runImport.status).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole('heading', { name: WHERE })).toBeNull();
    expect(screen.queryByRole('heading', { name: HOW })).toBeNull();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
  });
});
