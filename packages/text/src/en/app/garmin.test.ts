import { textFor } from '../../text.js';

const { garmin } = textFor('en');

it('says before connecting what is sent, where, and that Suunto is experimental', () => {
  expect(garmin.offer).toBe(
    'Your planned runs go to intervals.icu, a free training site, which passes them to Garmin, COROS or Suunto. If it has no threshold pace for running yet, Plan Says Run adds the one from your plan. Suunto is experimental.',
  );
  expect(garmin.note).toBe(
    'Your planned runs go to intervals.icu, which passes them to Garmin, COROS or Suunto. They are updated while Plan Says Run is open. Garmin gets the runs of the next 7 days, today included. New ones can take a few minutes. Suunto is experimental.',
  );
});

it('says the two things to do before connecting', () => {
  expect(garmin.steps).toEqual({
    link: {
      title: '1. Link your watch at intervals.icu',
      sub: 'Make a free account there. Under "Settings", "Connections", tick "Upload planned workouts" for Garmin, COROS or Suunto and allow it.',
    },
    connect: {
      title: '2. Connect intervals.icu',
      sub: 'Sign in there and allow Plan Says Run to send your runs.',
    },
  });
});

it('counts the runs sent and the ones that did not arrive', () => {
  expect([0, 1, 6].map(garmin.sent)).toEqual([
    'No runs in the next 14 days',
    '1 run sent',
    '6 runs sent',
  ]);
  expect([1, 2].map((n) => garmin.refused(n).title)).toEqual([
    "1 run didn't reach your watch",
    "2 runs didn't reach your watch",
  ]);
  expect([1, 2].map((n) => garmin.unsent(n).title)).toEqual([
    "1 run couldn't be sent",
    "2 runs couldn't be sent",
  ]);
});

it('says why a connect failed', () => {
  expect(garmin.problem).toEqual({
    noCalendar:
      'Plan Says Run needs your calendar in intervals.icu to send your runs. Connect again and allow it.',
    noSignIn: "The sign-in didn't finish. Try again.",
    notSaved: "Couldn't save the connection on this phone. Try again.",
    offline: "Can't reach intervals.icu. Check your connection and try again.",
  });
});

it('says what is wrong and what to do', () => {
  expect(garmin).toMatchObject({
    row: {
      on: 'On',
      off: 'Off',
      notUpdated: "Isn't being updated",
      notOnWatch: "Runs aren't reaching your watch",
      notSaved: "Your choice couldn't be saved",
      notRemoved: "Runs couldn't be removed",
    },
    ended: {
      title: 'Access ended',
      sub: "Your runs aren't being updated. Connect again to go on.",
    },
    noWatch: {
      title: 'No watch connected',
      sub: 'In intervals.icu, under "Settings", "Connections", tick "Upload planned workouts" for Garmin, COROS or Suunto and allow it.',
    },
    uploadOff: {
      title: 'Upload is turned off',
      sub: 'In intervals.icu, under "Settings", "Connections", tick "Upload planned workouts" for your watch.',
    },
    stopped: "Your runs aren't reaching your watch. Tap to see why.",
  });
});

it('says what disconnecting removes and what may be left', () => {
  expect(garmin.disconnect.note).toBe(
    'Plan Says Run removes your upcoming runs from intervals.icu, and so from Garmin, COROS or Suunto. Workouts it did not add stay.',
  );
  expect(garmin.removal).toEqual({
    pending: 'Removing your runs from intervals.icu…',
    notKept:
      "Couldn't save your choice. intervals.icu may be connected again when you reopen Plan Says Run. If it is, disconnect it again.",
    left: 'Runs of the next 14 days may still be in intervals.icu. You can delete them there.',
    failed:
      "Couldn't remove your runs from intervals.icu. Plan Says Run will try again the next time you open it.",
  });
});
