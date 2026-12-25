import { textFor } from '../../text.js';

const { watch } = textFor('en');

it('says how a run stands with the Watch', () => {
  expect(watch.run).toEqual({
    off: 'Apple Watch sync is off.',
    sent: 'Sent to your Apple Watch',
    weekBefore: 'Goes to your Watch in the week before',
    notSent: 'Open Plan Says Run to send it to your Watch.',
    notAuthorized: 'Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.',
    unsupported: "Couldn't reach an Apple Watch. Check that one is paired.",
    invalidWorkout:
      "Couldn't send to your Watch. Plan Says Run will try again the next time you open it.",
    failed: "Couldn't send to your Watch. Plan Says Run will try again the next time you open it.",
  });
});

it('says why workouts cannot go to the Watch', () => {
  expect(watch.refused).toEqual({
    notAuthorized:
      "Plan Says Run isn't allowed to add workouts to your Watch. Allow it in the Watch app: Apps › Workout › Connected Apps.",
    noWatch: 'No Apple Watch is paired with this iPhone.',
    unsupported: "Couldn't reach an Apple Watch. Check that one is paired.",
  });
  expect(watch.clearFailed).toBe(
    "Couldn't remove workouts from your Watch. Plan Says Run will try again.",
  );
});

it('says what each permission is for', () => {
  expect(watch.permission).toEqual({
    workoutsAndRuns: {
      title: 'Runs on your Apple Watch',
      body: [
        'Plan Says Run puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads back the runs you finish to log them.',
      ],
    },
    watchDenied: {
      title: 'Runs on your Apple Watch',
      body: [
        'Plan Says Run reads back the runs you finish to log them in your plan.',
        'Workouts on your Watch stay off. Allow them in the Watch app: Apps › Workout › Connected Apps.',
      ],
    },
    noWatch: {
      title: 'Your finished runs',
      body: [
        'Plan Says Run reads the runs you finish from Apple Health, whichever app saved them there. You can then link each one to your plan.',
      ],
    },
  });
});
