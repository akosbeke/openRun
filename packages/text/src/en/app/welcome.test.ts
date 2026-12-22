import { textFor } from '../../text.js';

const { welcome } = textFor('en');

it('explains the parts with and without a Watch', () => {
  const { how } = welcome;
  expect([how.why(true), how.why(false)]).toEqual([
    'Three parts, and what each one needs from your iPhone.',
    'Two parts, and what each one needs from your iPhone.',
  ]);
  expect([how.asksNext(true), how.asksNext(false)]).toEqual([
    'iOS asks next: first for the Watch, then for Health.',
    'iOS asks next for Health.',
  ]);
});

it('says what is missing without access, the first words in bold', () => {
  const { without } = welcome;
  expect(without.watch).toEqual([
    { mark: 'strong', text: 'Without the Watch,' },
    ' your workouts don’t reach your Apple Watch.',
  ]);
  expect(without.health).toEqual([
    { mark: 'strong', text: 'Without Health,' },
    ' finished runs don’t come back, so your plan can’t adjust itself. You log runs by hand.',
  ]);
  expect([without.later(true), without.later(false)]).toEqual([
    'You can still create a plan, and allow both later in Settings.',
    'You can still create a plan, and allow it later in Settings.',
  ]);
});
