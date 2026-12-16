import { parseHash } from './route';
import type { Route } from './route';

export type NavKind = 'push' | 'pop' | 'tab' | 'replace';

// Kept in history.state; from: the hash before a push
export interface Entry {
  index: number;
  from?: string;
}

// The page on screen. scrollY: where it opens; left out, the scroll stays where it is
export interface Place extends Entry {
  hash: string;
  nav: NavKind;
  scrollY?: number;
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

const PLACE_NAMES: Partial<Record<Route['name'], string>> = {
  today: 'Today',
  plan: 'Plan',
  activity: 'Activity',
  records: 'Records',
  fitness: 'Fitness',
  settings: 'Settings',
  run: 'Run',
  workout: 'Workout',
  pastWorkout: 'Workout',
  past: 'Past plan',
};

// undefined for a screen Back does not name
export const placeName = (route: Route): string | undefined => PLACE_NAMES[route.name];

function readEntry(): Entry | undefined {
  const state: unknown = window.history.state;
  if (typeof state !== 'object' || state === null) return undefined;
  if (!('index' in state) || typeof state.index !== 'number') return undefined;
  return 'from' in state && typeof state.from === 'string'
    ? { index: state.index, from: state.from }
    : { index: state.index };
}

export const cameFromHash = (): string | undefined => readEntry()?.from;

// The route this page was pushed from
export function cameFrom(): Route | undefined {
  const from = cameFromHash();
  return from === undefined ? undefined : parseHash(from).route;
}

let here: Place = { hash: '', index: 0, nav: 'replace' };
let onChange: ((place: Place) => void) | undefined;
const scrolls = new Map<number, number>();

const ownEntry = (): Entry =>
  here.from === undefined ? { index: here.index } : { index: here.index, from: here.from };
// The app opens without a hash, which no link can point to
const nextEntry = (): Entry => ({ index: here.index + 1, from: here.hash || '#/' });

const stamp = (entry: Entry) => window.history.replaceState(entry, '');

// Every route change, by the app or the browser, ends here
function arrive() {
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
  scrolls.set(here.index, window.scrollY);
  const scrollY = scrollAfter(nav, from.name === to.name, scrolls.get(entry.index));
  here = { ...entry, hash, nav, ...(scrollY !== undefined && { scrollY }) };
  onChange?.(here);
}

// Fires for links, Back and Forward; one change can fire both popstate and hashchange
function onBrowserChange() {
  if (window.location.hash === here.hash) {
    const entry = readEntry();
    if (entry?.index === here.index) return;
    // A link to the open page replaced its entry
    if (entry === undefined) {
      stamp(ownEntry());
      return;
    }
  }
  arrive();
}

export function pushHash(hash: string) {
  if (hash === window.location.hash) return;
  window.history.pushState(nextEntry(), '', hash);
  arrive();
}

export function replaceHash(hash: string) {
  if (hash === window.location.hash) return;
  window.history.replaceState(ownEntry(), '', hash);
  arrive();
}

// Tabs and dates leave no trail in the history
export const staysOnTabs = (hash: string): boolean =>
  isTab(parseHash(here.hash).route) && isTab(parseHash(hash).route);

export const isPlainClick = (
  e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
): boolean => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function onClick(e: MouseEvent) {
  if (e.defaultPrevented || !isPlainClick(e) || !(e.target instanceof Element)) return;
  const hash = e.target.closest('a[href^="#"]')?.getAttribute('href');
  if (hash === null || hash === undefined || !staysOnTabs(hash)) return;
  e.preventDefault();
  replaceHash(hash);
}

// The page the app opens on
export function openPlace(): Place {
  const entry = readEntry() ?? { index: 0 };
  stamp(entry);
  here = { ...entry, hash: window.location.hash, nav: 'replace' };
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
