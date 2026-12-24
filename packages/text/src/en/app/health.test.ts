import { textFor } from '../../text.js';

const { health } = textFor('en');

it('explains the access to Health', () => {
  expect(health.access).toEqual({
    asked: 'Asked',
    allow: 'Allow',
    finishedRuns:
      'Plan Says Run reads your finished runs from Apple Health to log them in your plan.',
    pastRuns: 'It also reads your past runs for Activity.',
    whereToChange:
      "iOS doesn't tell apps whether you allowed this. To check or change it, go to iOS Settings › Apps › Health › Data Access & Devices › Plan Says Run.",
  });
});

it('asks for past runs, and says when there are none or they failed', () => {
  expect(health.history.ask).toEqual({
    title: 'See your past runs',
    body: 'Plan Says Run reads every run in Apple Health, from any app and as far back as it goes, to show your totals and records. Only workouts, distance and heart rate are read, and they stay on this phone or your own server. Only if you turn on the calendar, or make a calendar link on your server, do their times and distances go to a calendar too.',
    action: 'Read my runs',
  });
  expect(health.history.noneFound).toBe(
    "No runs were found in Apple Health. If you didn't allow Plan Says Run to read workouts, turn it on in iOS Settings › Apps › Health › Data Access & Devices › Plan Says Run.",
  );
  expect(health.history.failed).toBe(
    "Some past runs couldn't be read. Plan Says Run tries again next time you open it.",
  );
});

it('says how far reading past runs has got', () => {
  const { reading } = health.history;
  expect(reading.label).toBe('Reading your runs');
  expect(reading.status).toBe('Reading your runs from Apple Health');
  expect(reading.count(118, 262)).toBe('118/262');
  expect(reading.note(undefined)).toBe(
    "Runs fill in as they're read; you can keep using Plan Says Run.",
  );
  expect(reading.note('2025-05-20')).toBe(
    "Now at May 2025. Runs fill in as they're read; you can keep using Plan Says Run.",
  );
});

it('says what the last import missed, and when', () => {
  expect(health.importFailed('runs', 8, 5)).toBe(
    "Your runs couldn't be imported. The last try was at 08:05.",
  );
  expect(health.importFailed('activities', 17, 30)).toBe(
    "Your activities couldn't be imported. The last try was at 17:30.",
  );
});

it('words each notification', () => {
  const { notification } = health;
  expect(notification.effort('easy')).toEqual({
    title: 'How did it feel?',
    body: 'Add the effort for your easy run.',
  });
  expect(notification.treadmill('easy')).toEqual({
    title: 'Log your treadmill run',
    body: 'Add the speeds you ran for your easy run.',
  });
  expect(notification.unlogged).toEqual({
    title: "Couldn't log your run",
    body: "Plan Says Run couldn't fit it into your plan. Log it by hand.",
  });
  expect(notification.paces).toEqual({
    up: {
      title: 'New pace suggestion',
      body: 'Your recent runs suggest faster paces. Have a look.',
    },
    down: {
      title: 'New pace suggestion',
      body: 'Your recent runs suggest slower paces. Have a look.',
    },
  });
});

it('explains to iOS what Health is read for', () => {
  expect(health.purpose).toBe(
    'Plan Says Run reads your runs and other workouts, with heart rate and effort, to log them and check your paces, and your date of birth to estimate your maximum heart rate.',
  );
});

it('says from when on runs may be missing', () => {
  const { title, body } = health.notification.missedRuns;
  expect([title, body('14:02', 'Sunday 13 December')]).toEqual([
    'Check your run log',
    'Plan Says Run may have missed runs before 14:02 on Sunday 13 December. Check your log.',
  ]);
});
