import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { textFor } from '../../text.js';

const { server } = textFor('en').data;
const { status } = server;
const context = { unit: 'km', today: '2026-12-16' } as const;
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named = { ...race, race: { ...race.race, name: 'Park run' } };
const base = RUNNERS.baseOpenEnded as PlanRequest;

describe('the sync status', () => {
  it.each([
    [0, 'Synced just now'],
    [1, 'Synced 1 minute ago'],
    [5, 'Synced 5 minutes ago'],
    [60, 'Synced 1 hour ago'],
  ])('synced %s minutes ago', (minutes, said) => {
    expect(status.synced(minutes)).toBe(said);
  });

  it.each([
    [
      0,
      'No changes waiting',
      "Can't reach the server.",
      'Syncing starts again once your server runs a newer Plan Says Run.',
    ],
    [
      1,
      '1 change waiting',
      "Can't reach the server. Your changes are safe on this phone.",
      '1 change waits until your server runs a newer Plan Says Run.',
    ],
    [
      2,
      '2 changes waiting',
      "Can't reach the server. Your changes are safe on this phone.",
      '2 changes wait until your server runs a newer Plan Says Run.',
    ],
  ])('%s changes', (n, waiting, offline, updateServer) => {
    expect(status.waiting(n)).toBe(waiting);
    expect(status.offline(n)).toBe(offline);
    expect(status.updateServer(n)).toEqual({
      title: 'Update your Plan Says Run server',
      sub: updateServer,
    });
  });

  it('every other status', () => {
    const { upToDate, checkAgain, updateApp, tooLarge, broken, stopped, disconnected, choose } =
      status;
    expect(upToDate).toBe('Up to date');
    expect(checkAgain).toBe('Check a change again on Today.');
    expect(updateApp).toEqual({
      title: 'Update Plan Says Run',
      sub: 'Your server needs a newer app. Changes wait on this phone.',
    });
    expect(tooLarge).toEqual({
      title: "Can't sync a change",
      sub: "It's too large for your server.",
    });
    expect(broken).toEqual({
      title: "Can't sync",
      sub: 'Something went wrong talking to your server. Your changes stay on this phone.',
    });
    expect(stopped).toEqual({
      title: "Can't sync",
      sub: 'Something went wrong syncing. Your changes stay on this phone.',
    });
    expect(disconnected).toEqual({
      title: 'Disconnected',
      sub: "This phone's key was removed on the server. Your training stays here.",
    });
    expect(choose).toEqual({
      title: 'Which training to keep?',
      sub: "Your server's training was replaced on another device, or a backup of it was put back.",
    });
  });

  it('what can be done about it', () => {
    expect(server.action).toEqual({
      syncNow: 'Sync now',
      tryAgain: 'Try again',
      connect: 'Connect',
      choose: 'Choose',
    });
  });
});

it('says why a connect failed', () => {
  expect(server.connect.problem).toEqual({
    badAddress:
      'Enter the address starting with https:// (http:// only for localhost or 127.0.0.1).',
    noServer: 'No Plan Says Run server answered at this address. Check it and try again.',
    noSignIn: "The sign-in didn't finish. Try again.",
    keyNotSaved: "Plan Says Run couldn't save the sign-in on this phone. Try again.",
    exportFailed: "The export file couldn't be saved, so nothing was changed. Try again.",
    notReplaced: "The training on this phone couldn't be replaced, so nothing was changed.",
    busy: 'Plan Says Run is already connecting. Wait for it to finish.',
    unreadableHere:
      "Some stored files can't be read right now. Reopen Plan Says Run and try again.",
    unknown: "Couldn't connect. Try again.",
    offline: "Your server couldn't be reached. Check your connection and try again.",
    unauthorized: "Your server didn't accept the sign-in. Connect again.",
    invalid: "Your server sent an answer Plan Says Run can't read.",
    updateApp: 'Update Plan Says Run to connect to this server.',
    updateServer: 'Update your Plan Says Run server, then connect again.',
    tooLarge: 'Your training is too large for this server.',
    notEmpty: 'The training on your server changed meanwhile. Try again.',
  });
});

it('names the account, and the server to disconnect from', () => {
  expect(server.signedInAs('Ana')).toBe('Signed in as Ana');
  expect(server.disconnect.title('run.example.com')).toBe('Disconnect from run.example.com?');
});

it.each([
  [1, "1 change hasn't reached the server. It stays on this phone only."],
  [2, "2 changes haven't reached the server. They stay on this phone only."],
])('%s changes stay on the phone after a disconnect', (n, said) => {
  expect(server.disconnect.waiting(n)).toBe(said);
});

describe('which training to keep', () => {
  const { keepWhich } = server;
  const plan = { request: named, unit: 'km' } as const;

  it('says what each side has, and what keeping it replaces', () => {
    const date = '2027-04-11';
    expect(keepWhich.has({ plan, race: date, runs: 12 }, 180)).toBe(
      'Park run, Sun 11 Apr 2027 · 12 runs · changed 3 hours ago',
    );
    expect(keepWhich.has({ plan, race: date, runs: 1 }, 0)).toBe(
      'Park run, Sun 11 Apr 2027 · 1 run · changed just now',
    );
    expect(keepWhich.has({ plan: { request: base, unit: 'km' }, runs: 2 }, undefined)).toBe(
      'Base plan · 2 runs',
    );
    expect(keepWhich.has({ runs: 0 }, 5)).toBe('0 runs · changed 5 minutes ago');
    expect(keepWhich.has({ runs: 0 }, undefined)).toBe('0 runs');
    expect(keepWhich.side).toEqual({
      phone: { title: "This phone's", replaces: "Replaces what's on the server." },
      server: { title: "The server's", replaces: "Replaces what's on this phone." },
    });
  });
});

describe('a change to check again', () => {
  const { recheck } = server;

  it.each([
    [0, 'Your plan has changed since “Logged session”, so this change has another result now.'],
    [
      1,
      'Your plan has changed since “Logged session”, so this change has another result now. 1 change waits behind it.',
    ],
    [
      2,
      'Your plan has changed since “Logged session”, so this change has another result now. 2 changes wait behind it.',
    ],
  ])('names it and the %s behind it', (behind, said) => {
    expect(recheck.notice({ op: 'logSession' }, behind, context)).toBe(said);
  });

  it('says which plan a held start would put on the server', () => {
    expect(recheck.start(named, 'km')).toBe(
      'This starts a new plan for Park run in place of the plan on your server.',
    );
    expect(recheck.start(base, 'km')).toBe(
      'This starts a new base plan in place of the plan on your server.',
    );
  });

  it.each([
    [{ customM: 8000 }, 'km', 'an 8 km race'],
    [{ customM: 8500 }, 'km', 'an 8.5 km race'],
    [{ customM: 15_000 }, 'km', 'a 15 km race'],
    [{ customM: 17_702.784 }, 'mi', 'an 11 mi race'],
    ['10k', 'mi', 'a 10K race'],
    ['half', 'km', 'a half marathon'],
  ] as const)('names the race of a held start by its distance: %#', (distance, unit, said) => {
    expect(recheck.start({ ...race, race: { ...race.race, distance } }, unit)).toBe(
      `This starts a new plan for ${said} in place of the plan on your server.`,
    );
  });

  it('says that it cannot be shown, applied or dropped', () => {
    expect(recheck.notShown).toBe(
      "Your plan changed on another device since you made this. This change can't be shown on your server's plan.",
    );
    expect(recheck.failed).toEqual({
      apply: "Couldn't apply the change. Try again.",
      drop: "Couldn't drop the change. Try again.",
    });
  });
});

describe('the web view of a server', () => {
  const { web } = server;

  it.each([
    [
      0,
      "Can't reach the server.",
      'Your server has a newer Plan Says Run.',
      "You're signed out, so nothing is saved here anymore.",
      'Your training was replaced on another device, or someone else signed in here, so nothing is saved here anymore.',
    ],
    [
      1,
      "Can't reach the server. 1 change isn't saved yet, so keep this page open.",
      "Your server has a newer Plan Says Run. 1 change isn't saved and is lost when you reload.",
      "You're signed out, so nothing is saved here anymore. 1 change didn't reach your server.",
      "Your training was replaced on another device, or someone else signed in here, so nothing is saved here anymore. 1 change didn't reach your server.",
    ],
    [
      2,
      "Can't reach the server. 2 changes aren't saved yet, so keep this page open.",
      "Your server has a newer Plan Says Run. 2 changes aren't saved and are lost when you reload.",
      "You're signed out, so nothing is saved here anymore. 2 changes didn't reach your server.",
      "Your training was replaced on another device, or someone else signed in here, so nothing is saved here anymore. 2 changes didn't reach your server.",
    ],
  ])('says what becomes of %s changes', (n, offline, updateApp, signedOut, replaced) => {
    expect(web.status.offline(n)).toBe(offline);
    expect(web.status.updateApp(n)).toEqual({ title: 'Reload this page', sub: updateApp });
    expect(web.status.signedOut(n)).toEqual({ title: 'Signed out', sub: signedOut });
    expect(web.status.replaced(n)).toEqual({ title: 'Training replaced', sub: replaced });
  });

  it('says where the training is, and what else can be wrong', () => {
    expect(web.note).toBe(
      'Your training is on your server. This browser keeps only the theme and the language.',
    );
    expect(web.account).toEqual({
      title: 'Account page',
      sub: 'Password, devices, assistants, calendar link and signing out',
    });
    expect(web.status.tooLarge).toEqual({
      title: "Can't save a change",
      sub: 'A change is too large for your server, and later changes wait behind it. Reload this page to go on without them.',
    });
    expect(web.status.broken).toEqual({
      title: "Can't sync",
      sub: 'Something went wrong talking to your server. Changes not saved yet are lost when you close this page.',
    });
    expect(web.status.stopped).toEqual({
      title: "Can't sync",
      sub: 'Something went wrong syncing. Changes not saved yet are lost when you close this page.',
    });
    expect(web.action).toEqual({ reload: 'Reload', signIn: 'Sign in' });
  });
});
