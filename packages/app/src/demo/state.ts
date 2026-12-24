import { isOpenEndedBase } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { contentHash, isRecord } from '@plansays/training';
import type { ArchivedPlan, TrainingDocument } from '@plansays/training';
import { localToday } from '../lib/dates';
import { LANGUAGE_KEY } from '../lib/language';
import { restartAt } from '../lib/restart';
import { setupHash } from '../lib/route';
import {
  holdStorage,
  readStorage,
  readWriteStorage,
  storedKeys,
  writeStorage,
} from '../lib/storage';
import type { StorageHold } from '../lib/storage';
import { FORMAT_KEY } from '../lib/storedFormat';
import { THEME_KEY } from '../lib/theme';
import { loadTrainingDocument } from '../lib/trainingStore';
import type { LoadedTraining } from '../lib/trainingStore';
import { UNIT_KEY } from '../lib/unit';
import { errorName } from '../lib/wipe/launch';
import { OPENRUN_KEY } from '../lib/wipe/run';
import { BASE_PLAN_ID, RACE_PLAN_ID } from './example';

// Outside openrun.*, so "Delete all data" leaves it and no example is made after it
export const DEMO_KEY = 'openrun-demo';

const KEPT_KEYS = [FORMAT_KEY, THEME_KEY, LANGUAGE_KEY, UNIT_KEY];

// The day and build the example was made with, and the fingerprint it had once stored
export type DemoMarker = {
  readonly day: IsoDate;
  readonly build: string;
  readonly fingerprint: string;
  readonly noteHidden?: boolean;
};

// Matches no example, so whatever is stored is kept
const KEEP_ALL: DemoMarker = { day: '', build: '', fingerprint: '' };

const isMarker = (v: unknown): v is DemoMarker =>
  isRecord(v) &&
  typeof v.day === 'string' &&
  typeof v.build === 'string' &&
  typeof v.fingerprint === 'string' &&
  (v.noteHidden === undefined || typeof v.noteHidden === 'boolean');

// undefined without a marker
export function readMarker(): DemoMarker | undefined {
  const stored = readStorage.getItem(DEMO_KEY);
  if (stored === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(stored);
    if (isMarker(parsed)) return parsed;
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  console.warn('Ignoring the unreadable demo marker');
  return KEEP_ALL;
}

export const saveMarker = (marker: DemoMarker): boolean =>
  writeStorage.setItem(DEMO_KEY, JSON.stringify(marker));

// Every key that goes when the training is cleared, a setup draft included
export const clearedKeys = (): string[] =>
  storedKeys().filter((key) => OPENRUN_KEY.test(key) && !KEPT_KEYS.includes(key));

type StoredPlan = Pick<ArchivedPlan, 'id' | 'plan' | 'history'> & {
  readonly outcome?: ArchivedPlan['outcome'];
};

const allPlans = ({ chain, pastPlans }: TrainingDocument): StoredPlan[] => [
  ...(chain ? [{ id: chain.currentId, ...chain.current }] : []),
  ...pastPlans,
];

// The plans but the example's own two
const otherPlans = (doc: TrainingDocument): StoredPlan[] =>
  allPlans(doc).filter(({ id }) => id !== RACE_PLAN_ID && id !== BASE_PLAN_ID);

const findRace = (doc: TrainingDocument): StoredPlan | undefined =>
  allPlans(doc).find(({ id }) => id === RACE_PLAN_ID);

const followsByItself = (plan: Plan) => plan.request.kind === 'recovery' || isOpenEndedBase(plan);

// A plan the visitor started. One only lined up is a change to the example. A recovery and easy
// running follow the race by themselves
function hasOwnPlan(doc: TrainingDocument): boolean {
  const { chain, pastPlans } = doc;
  const currentIsOwn =
    chain !== undefined &&
    chain.currentId !== RACE_PLAN_ID &&
    chain.raceId !== RACE_PLAN_ID &&
    !chain.fallback;
  return (
    currentIsOwn ||
    pastPlans.some(({ outcome }) => outcome === 'abandoned') ||
    otherPlans(doc).some(({ plan }) => !followsByItself(plan))
  );
}

// What the visitor can change. The unit, and what advancing the plan or launching the app changes,
// are left out. undefined without the example. Something new here must be undefined for the examples
// made before it, as the hash leaves that out. With a value they would all count as changed, and an
// untouched one would no longer be made again
export function exampleFingerprint(doc: TrainingDocument): string | undefined {
  const race = findRace(doc);
  if (!race) return undefined;
  const { chain, pastPlans, runs, activities, hr, startTimes } = doc;
  return contentHash({
    plan: race.plan,
    history: race.history,
    lined: chain?.lined,
    raceResult: chain?.raceResult ?? pastPlans.find(({ id }) => id === RACE_PLAN_ID)?.raceResult,
    ownPlan: hasOwnPlan(doc),
    laterChanges: otherPlans(doc)
      .filter(({ plan, history }) => plan.log?.length || history.length > 0)
      .map(({ plan, history }) => ({ log: plan.log, history })),
    runs,
    activities,
    hr,
    startTimes,
  });
}

export const demoView = (doc: TrainingDocument): 'example' | 'own' =>
  findRace(doc) && !hasOwnPlan(doc) ? 'example' : 'own';

// What the demo holds: the example, a plan of the visitor's own, or nothing
export type DemoGroupView = 'example' | 'own' | 'noPlan';

// A plan that can't be read counts as the visitor's own, so a reset warns that it goes
export function demoGroupView({
  doc,
  invalid,
}: Pick<LoadedTraining, 'doc' | 'invalid'>): DemoGroupView {
  const { chain, pastPlans, runs, activities } = doc;
  const empty = !chain && [pastPlans, runs, activities].every((list) => list.length === 0);
  return empty && !invalid ? 'noPlan' : demoView(doc);
}

export const isNoteHidden = (): boolean => readMarker()?.noteHidden === true;

// False when it was not kept
export const hideNote = (): boolean =>
  saveMarker({ ...(readMarker() ?? KEEP_ALL), noteHidden: true });

type Restart = { readonly restart?: (hash: string) => void };

const storedView = (): DemoGroupView =>
  demoGroupView(loadTrainingDocument(readWriteStorage, localToday(new Date())));

// shown: what the runner was asked about. When another tab has stored something else since, nothing
// is deleted and the restart shows it. After a success the storage stays on hold until the restart.
// On failure nothing is changed
async function clearAndRestart(
  shown: DemoGroupView,
  changes: () => Parameters<StorageHold['commit']>[0],
  hash: string,
  { restart = restartAt }: Restart,
): Promise<boolean> {
  let hold: StorageHold | undefined;
  let isAsked: boolean;
  try {
    hold = holdStorage();
    isAsked = storedView() === shown;
    if (isAsked) await hold.commit(changes());
  } catch (e) {
    console.error(`Could not clear the demo: ${errorName(e)}`);
    hold?.release();
    return false;
  }
  restart(isAsked ? hash : '#/today');
  return true;
}

// False when it failed
export const startOwnPlan = (shown: DemoGroupView, options: Restart = {}): Promise<boolean> =>
  clearAndRestart(
    shown,
    () => ({
      // Without a marker the next launch would make an example
      set: new Map(readMarker() ? [] : [[DEMO_KEY, JSON.stringify(KEEP_ALL)]]),
      remove: clearedKeys(),
    }),
    setupHash('kind'),
    options,
  );

// False when it failed
export const resetExample = (shown: DemoGroupView, options: Restart = {}): Promise<boolean> =>
  clearAndRestart(
    shown,
    () => ({ set: new Map(), remove: [...clearedKeys(), DEMO_KEY] }),
    '#/today',
    options,
  );
