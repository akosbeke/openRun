import { textFor } from '../../text.js';

const { calendar } = textFor('de');

it('explains to iOS what the calendar access is for', () => {
  expect(calendar.purpose).toBe(
    'Plan Says Run trägt deine Einheiten in einen eigenen Kalender ein und hält sie aktuell. Dafür ist voller Zugriff nötig, weil iOS eine App sonst ihre eigenen Einträge nicht ändern lässt.',
  );
});
