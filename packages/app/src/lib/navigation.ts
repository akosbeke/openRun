import { isChangingPage } from './pageTransition';
import { parseHash } from './route';
import { followSheets, isSheetOpen } from './sheets';
import type { Route } from './route';
import type { Place as NamedPlace, SetupStep } from '@plansays/text';

export type NavKind = 'push' | 'pop' | 'tab' | 'replace';

// Kept in history.state; from: the hash before a push. setupStart: on a setup step, the index of
// setup's first step
export interface Entry {
  index: number;
  from?: string;
  setupStart?: number;
}

// The page on screen. scrollY: where it opens; left out, the scroll stays where it is. animated:
// the app moves from the last page to this one. left: the hash that was on screen before; left out
// on the first page. byTabBar: opened with the tab bar
export interface Place extends Entry {
  hash: string;
  nav: NavKind;
  animated: boolean;
  scrollY?: number;
  left?: string;
  byTabBar?: true;
}

export const isTab = (route: Route): boolean =>
  route.name === 'today' || route.name === 'plan' || route.name === 'activity';

export function navKind(
  from: { route: Route; index: number },
  to: { route: Route; index: number | undefined },
): NavKind {
  if (to.index === undefined || to.index > from.index) return 'push';
  if (to.index < from.index) return 'pop';
  return isTab(from.route) && isTab(to.route) && from.route.name !== to.route.name
    ? 'tab'
    : 'replace';
}

export function scrollAfter(
  nav: NavKind,
  sameScreen: boolean,
  remembered: number | undefined,
): number | undefined {
  if (nav === 'pop') return remembered ?? 0;
  return nav === 'replace' && sameScreen ? undefined : 0;
}

const GROW_LIMIT_MS = 2000;
const SCROLL_INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

// Scrolls to y, and again as the page grows, since a page can open short while its data loads. Ends
// once there, when the runner or the system scrolls, or after a while. Returns a function that ends
// it
export function scrollToPlace(y: number): () => void {
  window.scrollTo(0, y);
  let reached = window.scrollY;
  const there = () => Math.abs(reached - y) <= 1;
  if (there() || typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(() => {
    window.scrollTo(0, y);
    reached = window.scrollY;
    if (there()) end();
  });
  const timer = window.setTimeout(end, GROW_LIMIT_MS);
  // A tap on the status bar sends no input, only the scroll. A page that got shorter also scrolls
  // up, but stays at its end
  const onScroll = () => {
    const { scrollHeight, clientHeight } = document.documentElement;
    if (window.scrollY < Math.min(reached, scrollHeight - clientHeight) - 1) end();
  };
  function end() {
    observer.disconnect();
    window.clearTimeout(timer);
    window.removeEventListener('scroll', onScroll);
    for (const type of SCROLL_INPUTS) window.removeEventListener(type, end);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  for (const type of SCROLL_INPUTS) window.addEventListener(type, end, { passive: true });
  observer.observe(document.body);
  return end;
}

export function scrollToTop() {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: still ? 'instant' : 'smooth' });
}

const PLACES: Partial<Record<Route['name'], NamedPlace>> = {
  today: 'today',
  plan: 'plan',
  weeks: 'weeks',
  plans: 'yourPlans',
  paces: 'paces',
  changes: 'changes',
  activity: 'activity',
  activities: 'allActivities',
  records: 'records',
  fitness: 'fitness',
  settings: 'settings',
  settingsCalendar: 'calendar',
  settingsGarmin: 'garmin',
  settingsServer: 'server',
  settingsData: 'data',
  settingsDeveloper: 'developer',
  run: 'run',
  workout: 'workout',
  pastWorkout: 'workout',
  past: 'pastPlan',
};

// undefined for a screen Back does not name
export const placeOf = (route: Route): NamedPlace | undefined => PLACES[route.name];

function readEntry(): Entry | undefined {
  const state: unknown = window.history.state;
  if (typeof state !== 'object' || state === null) return undefined;
  if (!('index' in state) || typeof state.index !== 'number') return undefined;
  const entry: Entry = { index: state.index };
  if ('from' in state && typeof state.from === 'string') entry.from = state.from;
  if ('setupStart' in state && typeof state.setupStart === 'number') {
    entry.setupStart = state.setupStart;
  }
  return entry;
}

// The hash this page was pushed from
export const cameFromHash = (): string | undefined => readEntry()?.from;

let here: Place = { hash: '', index: 0, nav: 'replace', animated: false };
let onChange: ((place: Place) => void) | undefined;
// True from goBack or closeSetup until the app has gone back
let goingBack = false;
// From leaveSetup until the browser has gone back past the steps: the entry it goes back to, and
// the timer that gives up on it
let unwinding: { to: number; timer: number } | undefined;
const UNWIND_LIMIT_MS = 1000;
const scrolls = new Map<number, number>();
// The week picked on Plan. planId: the plan it is of, as the next one has the same numbers
type PickedWeek = { planId: string; index: number };
// What a page keeps for the way back, by entry
type Kept = { names: ReadonlySet<string>; week?: PickedWeek | undefined };
const kept = new Map<number, Kept>();

export const keptHere = (name: string): boolean => kept.get(here.index)?.names.has(name) ?? false;

// Kept for the entry on screen, like its scroll: gone after another tab or a reload
export function keepHere(name: string, keep = true) {
  const before = kept.get(here.index);
  const names = new Set(before?.names);
  if (keep) names.add(name);
  else names.delete(name);
  kept.set(here.index, { ...before, names });
}

export const keptWeek = (): PickedWeek | undefined => kept.get(here.index)?.week;

export function keepWeek(week: PickedWeek | undefined) {
  kept.set(here.index, { names: new Set(), ...kept.get(here.index), week });
}

const ownEntry = (): Entry =>
  here.from === undefined ? { index: here.index } : { index: here.index, from: here.from };
// The app opens without a hash, which no link can point to
const nextEntry = (): Entry => ({ index: here.index + 1, from: here.hash || '#/' });

const stamp = (entry: Entry) => window.history.replaceState(entry, '');

// A step continues the setup that was on screen; any other way in starts it
function inSetup(entry: Entry, to: Route, before?: Place): Entry {
  if (to.name !== 'setup' || entry.setupStart !== undefined) return entry;
  const continues = before !== undefined && parseHash(before.hash).route.name === 'setup';
  return { ...entry, setupStart: (continues ? before.setupStart : undefined) ?? entry.index };
}

const isOtherStep = (from: Route, to: Route): boolean =>
  from.name === 'setup' && to.name === 'setup' && from.step !== to.step;

// A change by the app between two screens or two setup steps. Setup is left at once, as the plan it
// made has replaced its answers by then
function isAnimated(nav: NavKind, from: Route, to: Route): boolean {
  const moves = from.name === 'setup' ? isOtherStep(from, to) : from.name !== to.name;
  return moves && (nav !== 'replace' || goingBack);
}

// Every route change, by the app or the browser, ends here. bySystem: a swipe or a browser button,
// which the system has animated already. leavesSetup: the way out of setup, never a redirect
function arrive({ bySystem = false, byTabBar = false, leavesSetup = false } = {}) {
  const { hash } = window.location;
  let entry = readEntry();
  const from = parseHash(here.hash).route;
  const to = parseHash(hash).route;
  const nav = navKind({ route: from, index: here.index }, { route: to, index: entry?.index });
  const next = nextEntry();
  // The browser made this entry, or went Forward to it from a page replaced since
  if (entry === undefined || (entry.index === next.index && entry.from !== next.from)) {
    stamp(next);
    entry = next;
  }
  const started = inSetup(entry, to, here);
  if (started !== entry) {
    stamp(started);
    entry = started;
  }
  // A page that never came on screen would have opened at its own scroll
  scrolls.set(here.index, (isChangingPage() ? here.scrollY : undefined) ?? window.scrollY);
  const sameScreen = from.name === to.name && !isOtherStep(from, to);
  const scrollY = scrollAfter(nav, sameScreen, scrolls.get(entry.index));
  // As with the scroll, only the way back and a change within the screen keep them
  if (nav !== 'pop' && scrollY !== undefined) kept.delete(entry.index);
  const animated = !bySystem && isAnimated(nav, from, to);
  const redirected = nav === 'replace' && !sameScreen && !goingBack && !leavesSetup;
  // A redirect before the first page was left is still the first page
  const stillFirst = here.left === undefined && redirected;
  const left = isChangingPage() || stillFirst ? here.left : here.hash;
  goingBack = false;
  here = {
    ...entry,
    hash,
    nav,
    animated,
    ...(scrollY !== undefined && { scrollY }),
    ...(left !== undefined && { left }),
    ...(byTabBar && { byTabBar }),
  };
  onChange?.(here);
  tellSwipe();
}

// Fires for links, Back and Forward; one change can fire both popstate and hashchange
function onBrowserChange() {
  if (unwinding) {
    const { to } = unwinding;
    stopUnwinding();
    const landed = readEntry();
    if (landed?.index === to) {
      settleLeftSetup(landed);
      return;
    }
    console.error(`Setup was left to entry ${landed?.index ?? 'without a state'}, not ${to}`);
  }
  const entry = readEntry();
  if (window.location.hash === here.hash) {
    if (entry?.index === here.index) return;
    // A link to the open page replaced its entry
    if (entry === undefined) {
      stamp(ownEntry());
      return;
    }
  }
  // A link makes an entry without a state
  arrive({ bySystem: entry !== undefined && !goingBack });
}

// The browser has gone back past setup's steps, to the entry behind them or to the first step when
// nothing was behind. The page shown on leaving goes back there as if opened from that entry
function settleLeftSetup(landed: Entry) {
  const at = parseHash(window.location.hash).route;
  const shown = parseHash(here.hash).route;
  let entry: Entry = {
    index: landed.index,
    ...(landed.from !== undefined && { from: landed.from }),
  };
  if (window.location.hash !== here.hash) {
    if (at.name === 'setup' || (isTab(at) && isTab(shown))) {
      window.history.replaceState(entry, '', here.hash);
    } else {
      entry = { index: landed.index + 1, from: window.location.hash || '#/' };
      window.history.pushState(entry, '', here.hash);
    }
  }
  const onShown = kept.get(here.index);
  kept.delete(here.index);
  if (onShown === undefined) kept.delete(entry.index);
  else kept.set(entry.index, onShown);
  const { hash, nav, animated, scrollY, left, byTabBar } = here;
  here = {
    ...entry,
    hash,
    nav,
    animated,
    ...(scrollY !== undefined && { scrollY }),
    ...(left !== undefined && { left }),
    ...(byTabBar && { byTabBar }),
  };
  tellSwipe();
}

function stopUnwinding() {
  window.clearTimeout(unwinding?.timer);
  unwinding = undefined;
}

// Goes to hash. From setup, the page behind hash is the one that was behind setup's first step: the
// page shows at once, and the browser drops the steps a moment later. With setup's first step as
// the first entry, the page takes that step's place, and nothing goes back when that step is on
// screen
export function leaveSetup(hash: string) {
  if (parseHash(here.hash).route.name !== 'setup') {
    goToHash(hash);
    return;
  }
  const start = here.setupStart ?? here.index;
  // Never further back than the history goes
  const behind = Math.max(start - 1, 0, here.index - (window.history.length - 1));
  window.history.replaceState(ownEntry(), '', hash);
  arrive({ leavesSetup: true });
  if (here.index <= behind) return;
  const timer = window.setTimeout(() => {
    stopUnwinding();
    console.error('The browser did not go back past the setup steps');
  }, UNWIND_LIMIT_MS);
  unwinding = { to: behind, timer };
  window.history.go(behind - here.index);
}

// Goes back past setup's steps to the page that opened it, as Back on its first step does, or to
// home with nothing before it
export function closeSetup(home: string) {
  if (goingBack || unwinding) return;
  const opener = (here.setupStart ?? here.index) - 1;
  const steps = here.index - opener;
  if (opener < 0 || steps < 1 || steps >= window.history.length) {
    leaveSetup(home);
    return;
  }
  goingBack = true;
  window.history.go(-steps);
}

// While setup's steps are dropped, a change would land on the wrong entry
export function pushHash(hash: string) {
  if (unwinding || hash === window.location.hash) return;
  window.history.pushState(nextEntry(), '', hash);
  arrive();
}

export function replaceHash(hash: string, { byTabBar = false } = {}) {
  if (unwinding || hash === window.location.hash) return;
  window.history.replaceState(ownEntry(), '', hash);
  arrive({ byTabBar });
}

const staysOnTabs = (hash: string): boolean =>
  isTab(parseHash(here.hash).route) && isTab(parseHash(hash).route);

// Tabs and dates leave no trail in the history
export function goToHash(hash: string) {
  if (staysOnTabs(hash)) replaceHash(hash);
  else pushHash(hash);
}

interface BackOptions {
  only?: boolean;
}

// Whether goBack(parent, options) goes back in the history, not replacing this page
function backIsHistory(parent: string, { only = false }: BackOptions = {}): boolean {
  const from = cameFromHash();
  return from !== undefined && (!only || from === parent);
}

// Goes to the page this one was opened from, or to parent with nothing before it. only: to parent,
// whatever opened this page. The browser goes back later, and the old page stays a moment longer, so
// a double click would go back twice
export function goBack(parent: string, options: BackOptions = {}) {
  if (goingBack || unwinding || isChangingPage()) return;
  const replaces = !backIsHistory(parent, options);
  if (replaces && parent === window.location.hash) return;
  goingBack = true;
  if (replaces) replaceHash(parent);
  else window.history.back();
}

// Leaves out the second click of a double one, which would land on the button of the next page
export const onFirstClick =
  (act: () => void) =>
  ({ detail }: Pick<MouseEvent, 'detail'>) => {
    if (detail <= 1) act();
  };

export const isPlainClick = (
  e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
): boolean => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function onClick(e: MouseEvent) {
  if (e.defaultPrevented || !isPlainClick(e) || !(e.target instanceof Element)) return;
  const link = e.target.closest('a[href^="#"]');
  const hash = link?.getAttribute('href');
  if (!link || !hash || !staysOnTabs(hash)) return;
  e.preventDefault();
  replaceHash(hash, { byTabBar: link.closest('.tabbar') !== null });
}

// The page the app opens on
export function openPlace(): Place {
  const entry = inSetup(readEntry() ?? { index: 0 }, parseHash(window.location.hash).route);
  stamp(entry);
  goingBack = false;
  stopUnwinding();
  kept.clear();
  here = { ...entry, hash: window.location.hash, nav: 'replace', animated: false };
  return here;
}

export function followPlace(listener: (place: Place) => void): () => void {
  window.history.scrollRestoration = 'manual';
  onChange = listener;
  // A screen may have changed the route in its own effect, before this one
  listener(here);
  window.addEventListener('popstate', onBrowserChange);
  window.addEventListener('hashchange', onBrowserChange);
  document.addEventListener('click', onClick);
  return () => {
    onChange = undefined;
    window.removeEventListener('popstate', onBrowserChange);
    window.removeEventListener('hashchange', onBrowserChange);
    document.removeEventListener('click', onClick);
  };
}

// The Back of the setup step on screen, which depends on its answers. Every other page with a Back
// goes to the page it came from
let setupBack: { step: SetupStep; parent: string; options: BackOptions } | undefined;
let onSwipe: ((allowed: boolean) => void) | undefined;
let told: boolean | undefined;

// The swipe does what the page's Back does, so only where that goes back in the history: never on a
// tab, which has no Back, and never under a sheet
export function swipeGoesBack(): boolean {
  if (isSheetOpen()) return false;
  const { route } = parseHash(here.hash);
  if (isTab(route)) return false;
  if (route.name !== 'setup') return cameFromHash() !== undefined;
  return setupBack?.step === route.step && backIsHistory(setupBack.parent, setupBack.options);
}

function tellSwipe() {
  const allowed = swipeGoesBack();
  if (allowed === told) return;
  told = allowed;
  onSwipe?.(allowed);
}

// The Back of a setup step calls goBack(parent, options), until the returned function is called
export function showSetupBack(
  step: SetupStep,
  parent: string,
  options: BackOptions = {},
): () => void {
  const shown = { step, parent, options };
  setupBack = shown;
  tellSwipe();
  return () => {
    if (setupBack !== shown) return;
    setupBack = undefined;
    tellSwipe();
  };
}

export function followSwipeBack(listener: (allowed: boolean) => void): () => void {
  onSwipe = listener;
  const unfollowSheets = followSheets(tellSwipe);
  told = swipeGoesBack();
  listener(told);
  return () => {
    onSwipe = undefined;
    unfollowSheets();
  };
}
