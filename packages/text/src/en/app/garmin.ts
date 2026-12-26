import type { GarminConnectProblem } from '../../codes.js';
import type { Plural } from '../../plural.js';

const AGAIN = 'Plan Says Run will try again the next time you open it.';

const PROBLEMS: Record<GarminConnectProblem, string> = {
  noCalendar:
    'Plan Says Run needs your calendar in intervals.icu to send your runs. Connect again and allow it.',
  noSignIn: "The sign-in didn't finish. Try again.",
  notSaved: "Couldn't save the connection on this phone. Try again.",
  offline: "Can't reach intervals.icu. Check your connection and try again.",
};

// Planned runs on a Garmin, COROS or Suunto watch, through intervals.icu
export const garminText = (plural: Plural) => ({
  // The row in Settings: how it stands, and in short what is wrong. The page behind it says the rest
  row: {
    on: 'On',
    off: 'Off',
    notUpdated: "Isn't being updated",
    notOnWatch: "Runs aren't reaching your watch",
    notSaved: "Your choice couldn't be saved",
    notRemoved: "Runs couldn't be removed",
  },
  service: 'intervals.icu',
  connecting: 'Connecting…',
  // Before connecting: the two things to do. The words in quotes are those of intervals.icu
  steps: {
    link: {
      title: '1. Link your watch at intervals.icu',
      sub: 'Make a free account there. Under "Settings", "Connections", tick "Upload planned workouts" for Garmin, COROS or Suunto and allow it.',
    },
    connect: {
      title: '2. Connect intervals.icu',
      sub: 'Sign in there and allow Plan Says Run to send your runs.',
    },
  },
  // Before connecting: what it does and what is sent
  offer:
    'Your planned runs go to intervals.icu, a free training site, which passes them to Garmin, COROS or Suunto. If it has no threshold pace for running yet, Plan Says Run adds the one from your plan. Suunto is experimental.',
  // While connected
  note: 'Your planned runs go to intervals.icu, which passes them to Garmin, COROS or Suunto. They are updated while Plan Says Run is open. Garmin gets the runs of the next 7 days, today included. New ones can take a few minutes. Suunto is experimental.',
  connectedAs: (name: string): string => `Connected as ${name}`,
  connected: 'Connected',
  problem: PROBLEMS,
  // The status: a title and what goes with it
  updating: 'Updating…',
  upToDate: 'Up to date',
  sent: (runs: number): string =>
    runs === 0
      ? 'No runs in the next 14 days'
      : plural(runs, { one: `${runs} run sent`, other: `${runs} runs sent` }),
  // Sent just now: Garmin, COROS or Suunto can still refuse them
  checking: 'Checking whether they reach your watch…',
  // intervals.icu doesn't say whether a watch is connected there
  unknown: "Plan Says Run can't check whether they reach your watch.",
  offline: { title: "Can't reach intervals.icu", sub: AGAIN },
  failed: { title: "Couldn't update your runs", sub: AGAIN },
  ended: {
    title: 'Access ended',
    sub: "Your runs aren't being updated. Connect again to go on.",
  },
  unreadable: {
    title: "Isn't being updated",
    sub: "Some of your saved training couldn't be read. Close Plan Says Run and open it again, or start a new plan.",
  },
  noWatch: {
    title: 'No watch connected',
    sub: 'In intervals.icu, under "Settings", "Connections", tick "Upload planned workouts" for Garmin, COROS or Suunto and allow it.',
  },
  uploadOff: {
    title: 'Upload is turned off',
    sub: 'In intervals.icu, under "Settings", "Connections", tick "Upload planned workouts" for your watch.',
  },
  refused: (runs: number) => ({
    title: plural(runs, {
      one: `${runs} run didn't reach your watch`,
      other: `${runs} runs didn't reach your watch`,
    }),
    sub: plural(runs, {
      one: 'Garmin, COROS or Suunto refused it. The other runs are up to date.',
      other: 'Garmin, COROS or Suunto refused them. The other runs are up to date.',
    }),
  }),
  unsent: (runs: number) => ({
    title: plural(runs, {
      one: `${runs} run couldn't be sent`,
      other: `${runs} runs couldn't be sent`,
    }),
    sub: `The other runs are up to date. ${AGAIN}`,
  }),
  noThreshold: {
    title: 'No threshold pace',
    sub: 'Without one for running in intervals.icu, your watch may not show the paces. You can add it in the settings there.',
  },
  openSettings: 'Open intervals.icu settings',
  connectAgain: 'Connect again',
  disconnect: {
    action: 'Disconnect',
    title: 'Disconnect intervals.icu?',
    note: 'Plan Says Run removes your upcoming runs from intervals.icu, and so from Garmin, COROS or Suunto. Workouts it did not add stay.',
    // The access had ended already
    ended:
      "The access has ended, so Plan Says Run can't remove your upcoming runs from intervals.icu. To have them removed, connect again first. If you disconnect now, you can delete them there yourself.",
    anyway: 'Disconnect anyway',
  },
  // After disconnecting
  removal: {
    pending: 'Removing your runs from intervals.icu…',
    left: 'Runs of the next 14 days may still be in intervals.icu. You can delete them there.',
    // Storage took no change
    notKept:
      "Couldn't save your choice. intervals.icu may be connected again when you reopen Plan Says Run. If it is, disconnect it again.",
    failed: `Couldn't remove your runs from intervals.icu. ${AGAIN}`,
  },
  // On Today, when the runner has to do something
  stopped: "Your runs aren't reaching your watch. Tap to see why.",
});
