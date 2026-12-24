import { textFor } from '../../text.js';

const { calendar } = textFor('hu');

it('explains to iOS what the calendar access is for', () => {
  expect(calendar.purpose).toBe(
    'A Plan Says Run a saját naptárába írja az edzéseidet, és naprakészen tartja őket. Ehhez teljes hozzáférés kell, mert az iOS enélkül nem engedi, hogy egy app módosítsa a saját bejegyzéseit.',
  );
});
