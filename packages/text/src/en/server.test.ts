import { textFor } from '../text.js';
import type { Text } from '../text.js';

const { server } = textFor('en');

type Grants = Parameters<Text['server']['account']['access']>[0];
const NOTHING: Grants = {
  plan: 'none',
  runs: 'none',
  fitness: 'none',
  profile: 'none',
  strength: 'none',
};
const USED = '2026-12-09T09:05:42.000Z';

it('signs in and out', () => {
  expect(server.signIn).toEqual({
    title: 'Sign in',
    action: 'Sign in',
    wrong: 'Wrong username or password.',
    tooManyTries: expect.any(Function) as unknown,
    disabled: 'This account is disabled. Ask the server’s admin.',
  });
  expect(server.signIn.tooManyTries(15)).toBe('Too many tries. Wait 15 minutes, then try again.');
  expect(server.signOut).toBe('Sign out');
});

it('labels the fields', () => {
  const { field } = server;
  expect(field.username).toBe('Username');
  expect(field.usernameHint).toBe(
    "You sign in with this. It can't be the same as another runner's.",
  );
  expect(field.password).toBe('Password');
  expect(field.currentPassword).toBe('Current password');
  expect(field.choosePassword(10)).toBe('Password (at least 10 characters)');
  expect(field.newPassword(10)).toBe('New password (at least 10 characters)');
});

it.each([
  [{ code: 'noName' }, 'Choose a username.'],
  [{ code: 'nameTooLong', most: 64 }, 'Use at most 64 characters.'],
  [{ code: 'nameCharacters' }, 'Use letters, digits and spaces.'],
  [{ code: 'nameTaken' }, 'This username is taken. Choose another one.'],
  [{ code: 'passwordTooShort', least: 10 }, 'Use a password of at least 10 characters.'],
  [{ code: 'wrongPassword' }, 'The password is wrong.'],
  [{ code: 'wrongCurrentPassword' }, 'The current password is wrong.'],
] as const)('says what is wrong with a name or a password: %o', (problem, said) => {
  expect(server.problem(problem)).toBe(said);
});

it('says why a page is not shown', () => {
  const { message } = server;
  expect(message.notFound).toEqual({
    title: 'Not found',
    text: 'This link does not work: it may be used, expired or mistyped.',
  });
  expect(message.refused).toEqual({
    title: 'Form refused',
    text: 'This form came from another site or an old page. Go back, reload the page and try again.',
  });
  expect(message.busy).toEqual({
    title: 'Busy',
    text: 'The server is busy, try again in a moment.',
  });
  expect(message.tooManyTries(15)).toEqual({
    title: 'Too many tries',
    text: 'Wait 15 minutes, then try again.',
  });
  expect(message.tooManyTries(1).text).toBe('Wait 1 minute, then try again.');
});

it('invites a runner', () => {
  expect(server.invite).toEqual({
    pageTitle: 'Join',
    title: 'Join this Plan Says Run server',
    sub: 'Choose a username and a password.',
    action: 'Create my account',
  });
});

it('sets a new password from a link', () => {
  const { newPassword } = server;
  expect(newPassword.title).toBe('New password');
  expect(newPassword.sub('Anna')).toBe('Choose a new password for Anna.');
  expect(newPassword.madeByAdmin).toBe(
    'This link was made by the admin of this Plan Says Run server.',
  );
  expect(newPassword.disconnects('Anna')).toBe(
    'Setting a new password disconnects every device and assistant connected to Anna. It also removes the account’s calendar link.',
  );
  expect(newPassword.action).toBe('Set the password');
});

it('connects a device', () => {
  const { connect } = server;
  expect(connect.pageTitle).toBe('Connect');
  expect(connect.action).toBe('Connect');
  expect(connect.device.title).toBe('Connect a device');
  expect(connect.device.asks('iPhone', 'Anna')).toBe(
    'The Plan Says Run app on “iPhone” asks to connect to Anna’s account. It will be able to read and change your training on this server.',
  );
  expect(connect.device.onlyIfYou).toBe(
    'Only connect if you just started connecting from the Plan Says Run app.',
  );
});

it('connects an assistant', () => {
  const { assistant } = server.connect;
  expect(assistant.title).toBe('Connect an assistant');
  expect(assistant.asks('Claude')).toBe(
    '“Claude” wants to read and change your training. The name comes from the assistant and isn’t checked.',
  );
  expect(assistant.unnamed).toBe('Unnamed assistant');
  expect(assistant.asksUnnamed).toBe(
    'An assistant that gave no name wants to read and change your training.',
  );
  expect(assistant.goesBack('claude.ai')).toBe('After you connect, you go back to claude.ai.');
  expect(assistant.mayUse).toBe('What it may use');
  expect(assistant.category).toEqual({
    plan: 'Plan',
    runs: 'Runs',
    fitness: 'Fitness',
    profile: 'Profile',
    strength: 'Strength',
  });
  expect(assistant.accessOption).toEqual({
    none: 'Nothing',
    see: 'See',
    change: 'See and change',
  });
});

it('says why nothing can be connected', () => {
  const { failed } = server.connect;
  expect(failed.title).toBe('Can’t connect');
  expect(failed.badLink).toEqual({
    app: 'This connect link is not valid. Start connecting again from the app.',
    assistant: 'This connect link is not valid. Start connecting again from the assistant.',
  });
  expect(failed.unknownAccess).toBe(
    'The assistant asks for access this server doesn’t offer. Start connecting again from the assistant.',
  );
  expect(failed.tooManyAssistants(20)).toBe(
    'You have 20 assistants connected. Disconnect one on your account page first.',
  );
});

it('shows the account', () => {
  const { account } = server;
  expect(account.title).toBe('Account');
  expect(account.openApp).toBe('Open Plan Says Run');
  expect(account.admin).toBe('Admin');
  expect(account.notice).toEqual({
    password: 'Your password is changed. Other browsers are signed out.',
    revoked: 'The device is disconnected.',
    assistant: 'The assistant is disconnected.',
    calendar: 'The calendar link no longer works.',
  });
  expect(account.devices).toBe('Devices');
  expect(account.noDevices).toBe('No devices are connected.');
  expect(account.assistants).toBe('Assistants');
  expect(account.noAssistants).toBe('No assistants connected.');
  expect(account.changePassword).toEqual({ title: 'Change password', action: 'Change password' });
});

it('shows a device with its last use', () => {
  expect(server.account.device('iPhone', USED)).toBe('iPhone, last used 2026-12-09 09:05 UTC');
  expect(server.account.device('iPhone', null)).toBe('iPhone, last used never');
});

it('shows an assistant with what it may use', () => {
  const { access, assistant } = server.account;
  const grants: Grants = { ...NOTHING, plan: 'change', runs: 'see' };
  expect(access(grants)).toBe('Plan: see and change · Runs: see');
  expect(access(NOTHING)).toBe('Nothing');
  expect(assistant('Claude', grants, '2026-12-01T18:30:00.000Z', USED)).toBe(
    'Claude. Plan: see and change · Runs: see. Connected 2026-12-01 18:30 UTC, last used 2026-12-09 09:05 UTC',
  );
  expect(assistant('Claude', NOTHING, USED, null)).toBe(
    'Claude. Nothing. Connected 2026-12-09 09:05 UTC, last used never',
  );
});

it('offers a calendar link', () => {
  const { calendar } = server.account;
  expect(calendar).toEqual({
    title: 'Calendar link',
    what: 'With a link, your calendar app can show your sessions. Changes can take hours to show there, and longer in Google Calendar.',
    who: 'Anyone with the link can see your sessions, and when and how far you ran. Google Calendar only works if this server can be reached from the internet.',
    notBoth:
      'If the calendar is turned on in the iPhone app, turn it off there before you use a link, or you see each session twice.',
    make: 'Make a link',
    replace: 'Replace the link',
    remove: 'Remove the link',
    copy: 'Copy',
    copied: 'Copied',
    once: 'Subscribe to this address in your calendar app. Copy it now: it is shown only once.',
    oldStops: 'If you replace or remove the link, the old one stops working at once.',
    made: expect.any(Function) as unknown,
  });
  expect(calendar.made(USED)).toBe('You made a link on 2026-12-09 09:05 UTC.');
});

it('deletes the account', () => {
  expect(server.account.delete).toEqual({
    title: 'Delete account',
    sub: 'This deletes your training, its history, your devices, your assistants and your calendar link from this server.',
    action: 'Delete my account',
    notAdmin: 'The admin account can’t be deleted.',
    done: { title: 'Account deleted', text: 'Your account and its training are deleted.' },
  });
});
