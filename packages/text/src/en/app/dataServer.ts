import type { DistanceUnit, IsoDate, PlanKind, PlanRequest } from '@plansays/engine';
import type { ConnectProblem, SyncedChange } from '../../codes.js';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import type { ChangeContext } from '../changes.js';
import { agoText, raceInSentence } from './fragments.js';
import type { Shared } from './shared.js';

// One side's training
type Side = {
  readonly plan?: { readonly request: PlanRequest; readonly unit: DistanceUnit };
  readonly race?: IsoDate;
  readonly runs: number;
};

const WHICH_TO_KEEP = 'Which training to keep?';

const CONNECT_PROBLEMS: Record<Exclude<ConnectProblem, 'unreadableHere'>, string> = {
  badAddress: 'Enter the address starting with https:// (http:// only for localhost or 127.0.0.1).',
  noServer: 'No Plan Says Run server answered at this address. Check it and try again.',
  noSignIn: "The sign-in didn't finish. Try again.",
  keyNotSaved: "Plan Says Run couldn't save the sign-in on this phone. Try again.",
  exportFailed: "The export file couldn't be saved, so nothing was changed. Try again.",
  notReplaced: "The training on this phone couldn't be replaced, so nothing was changed.",
  busy: 'Plan Says Run is already connecting. Wait for it to finish.',
  unknown: "Couldn't connect. Try again.",
  // The answers of the server
  offline: "Your server couldn't be reached. Check your connection and try again.",
  unauthorized: "Your server didn't accept the sign-in. Connect again.",
  invalid: "Your server sent an answer Plan Says Run can't read.",
  updateApp: 'Update Plan Says Run to connect to this server.',
  updateServer: 'Update your Plan Says Run server, then connect again.',
  tooLarge: 'Your training is too large for this server.',
  notEmpty: 'The training on your server changed meanwhile. Try again.',
};

const NEWER_SERVER = 'Your server has a newer Plan Says Run.';

const NEW_PLANS: Record<Exclude<PlanKind, 'race'>, string> = {
  runWalk: 'a new run/walk plan',
  base: 'a new base plan',
  recovery: 'a new recovery plan',
};

// The runner's own server: connect, sync, disconnect, and the changes that need a choice
export function serverText(
  f: Format,
  plural: Plural,
  { planName }: Shared,
  changeName: (change: SyncedChange, context: ChangeContext) => string,
  unreadableHere: string,
) {
  const newPlan = (request: PlanRequest, unit: DistanceUnit): string => {
    if (request.kind !== 'race') return NEW_PLANS[request.kind];
    const { name, distance } = request.race;
    return `a new plan for ${name || raceInSentence(distance, unit, f)}`;
  };

  const notArrived = (n: number): string =>
    n === 0
      ? ''
      : plural(n, {
          one: ` ${n} change didn't reach your server.`,
          other: ` ${n} changes didn't reach your server.`,
        });

  return {
    note: 'Syncs when Plan Says Run opens and after each change. Theme, language, text size and Watch settings stay on this phone.',
    signedInAs: (account: string) => `Signed in as ${account}`,

    status: {
      upToDate: 'Up to date',
      // minutes: since then
      synced: (minutes: number) => `Synced ${agoText(plural, minutes)}`,
      waiting: (n: number): string =>
        n === 0
          ? 'No changes waiting'
          : plural(n, { one: `${n} change waiting`, other: `${n} changes waiting` }),
      // n: the changes waiting
      offline: (n: number): string =>
        n === 0
          ? "Can't reach the server."
          : "Can't reach the server. Your changes are safe on this phone.",
      checkAgain: 'Check a change again on Today.',
      updateServer: (n: number): { title: string; sub: string } => ({
        title: 'Update your Plan Says Run server',
        sub:
          n === 0
            ? 'Syncing starts again once your server runs a newer Plan Says Run.'
            : plural(n, {
                one: `${n} change waits until your server runs a newer Plan Says Run.`,
                other: `${n} changes wait until your server runs a newer Plan Says Run.`,
              }),
      }),
      updateApp: {
        title: 'Update Plan Says Run',
        sub: 'Your server needs a newer app. Changes wait on this phone.',
      },
      tooLarge: { title: "Can't sync a change", sub: "It's too large for your server." },
      broken: {
        title: "Can't sync",
        sub: 'Something went wrong talking to your server. Your changes stay on this phone.',
      },
      stopped: {
        title: "Can't sync",
        sub: 'Something went wrong syncing. Your changes stay on this phone.',
      },
      disconnected: {
        title: 'Disconnected',
        sub: "This phone's key was removed on the server. Your training stays here.",
      },
      choose: {
        title: WHICH_TO_KEEP,
        sub: "Your server's training was replaced on another device, or a backup of it was put back.",
      },
    },
    // What the runner can do about the status
    action: {
      syncNow: 'Sync now',
      tryAgain: 'Try again',
      connect: 'Connect',
      choose: 'Choose',
    },

    // The web view, which the server serves itself: a change is kept only once the server has it.
    // Settings and the notice on top say the same, so each sub reads without its title
    web: {
      note: 'Your training is on your server. This browser keeps only the theme and the language.',
      account: {
        title: 'Account page',
        sub: 'Password, devices, assistants, calendar link and signing out',
      },
      status: {
        // n: the changes the server doesn't have
        offline: (n: number): string =>
          n === 0
            ? "Can't reach the server."
            : plural(n, {
                one: `Can't reach the server. ${n} change isn't saved yet, so keep this page open.`,
                other: `Can't reach the server. ${n} changes aren't saved yet, so keep this page open.`,
              }),
        // An older page
        updateApp: (n: number): { title: string; sub: string } => ({
          title: 'Reload this page',
          sub:
            n === 0
              ? NEWER_SERVER
              : plural(n, {
                  one: `${NEWER_SERVER} ${n} change isn't saved and is lost when you reload.`,
                  other: `${NEWER_SERVER} ${n} changes aren't saved and are lost when you reload.`,
                }),
        }),
        tooLarge: {
          title: "Can't save a change",
          sub: 'A change is too large for your server, and later changes wait behind it. Reload this page to go on without them.',
        },
        broken: {
          title: "Can't sync",
          sub: 'Something went wrong talking to your server. Changes not saved yet are lost when you close this page.',
        },
        stopped: {
          title: "Can't sync",
          sub: 'Something went wrong syncing. Changes not saved yet are lost when you close this page.',
        },
        // n: the changes that are lost
        signedOut: (n: number): { title: string; sub: string } => ({
          title: 'Signed out',
          sub: `You're signed out, so nothing is saved here anymore.${notArrived(n)}`,
        }),
        replaced: (n: number): { title: string; sub: string } => ({
          title: 'Training replaced',
          sub: `Your training was replaced on another device, or someone else signed in here, so nothing is saved here anymore.${notArrived(n)}`,
        }),
      },
      action: { reload: 'Reload', signIn: 'Sign in' },
    },

    connect: {
      title: 'Connect a server',
      optional: 'Optional. Without one, your training is kept on this phone.',
      note: 'A server you run keeps your training, so your AI assistant and a browser can use it too.',
      sub: 'The address of your own Plan Says Run server.',
      address: 'Server address',
      addressHint:
        "You sign in on your server's own page next. Plan Says Run never sees your password.",
      connecting: 'Connecting…',
      problem: { ...CONNECT_PROBLEMS, unreadableHere },
      cancelFailed: "Couldn't cancel. Try again.",
    },

    disconnect: {
      action: 'Disconnect',
      disconnecting: 'Disconnecting…',
      title: (host: string) => `Disconnect from ${host}?`,
      sub: 'Your training stays on this phone, and changes stay here from now on. The server keeps its copy.',
      // n: the changes not on the server yet
      waiting: (n: number) =>
        plural(n, {
          one: `${n} change hasn't reached the server. It stays on this phone only.`,
          other: `${n} changes haven't reached the server. They stay on this phone only.`,
        }),
      note: "To remove this phone's key from the server, use your account page there.",
      failed: "Couldn't disconnect. Try again.",
    },

    keepWhich: {
      title: WHICH_TO_KEEP,
      sub: 'This phone and your server both have training. One replaces the other.',
      side: {
        phone: { title: "This phone's", replaces: "Replaces what's on the server." },
        server: { title: "The server's", replaces: "Replaces what's on this phone." },
      },
      // changedMinutes: since its last change, when that is known
      has: ({ plan, race, runs }: Side, changedMinutes: number | undefined): string => {
        const named = [
          ...(plan ? [planName(plan.request, plan.unit)] : []),
          ...(race ? [f.date(race, 'long')] : []),
        ];
        return [
          ...(named.length > 0 ? [named.join(', ')] : []),
          plural(runs, { one: `${runs} run`, other: `${runs} runs` }),
          ...(changedMinutes === undefined ? [] : [`changed ${agoText(plural, changedMinutes)}`]),
        ].join(' · ');
      },
      working: 'Working…',
      note: "The one you don't keep is saved as an export file first, through the share sheet.",
    },

    // A change that the server's plan makes different. text.adjust.proposal.recheck: in its preview
    recheck: {
      title: 'Check a change again',
      // behind: the changes made after it
      notice: (change: SyncedChange, behind: number, context: ChangeContext): string => {
        const differs = `Your plan has changed since “${changeName(change, context)}”, so this change has another result now.`;
        if (behind === 0) return differs;
        return plural(behind, {
          one: `${differs} ${behind} change waits behind it.`,
          other: `${differs} ${behind} changes wait behind it.`,
        });
      },
      // Applying the change would start this plan
      start: (request: PlanRequest, unit: DistanceUnit) =>
        `This starts ${newPlan(request, unit)} in place of the plan on your server.`,
      notShown:
        "Your plan changed on another device since you made this. This change can't be shown on your server's plan.",
      failed: {
        apply: "Couldn't apply the change. Try again.",
        drop: "Couldn't drop the change. Try again.",
      },
    },
  };
}
