import { accessList } from '../accessList.js';
import type { Grants } from '../accessList.js';
import type { Access, AccessCategory, AccountProblem } from '../codes.js';
import type { Plural } from '../plural.js';

const CATEGORIES: Record<AccessCategory, string> = {
  plan: 'Plan',
  runs: 'Runs',
  fitness: 'Fitness',
  profile: 'Profile',
  strength: 'Strength',
};

const ACCESS_OPTIONS: Record<Access, string> = {
  none: 'Nothing',
  see: 'See',
  change: 'See and change',
};

// at: such as "2026-12-09T09:05:42.000Z"
const timeText = (at: string | null): string =>
  at === null ? 'never' : `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;

function problemText(problem: AccountProblem): string {
  switch (problem.code) {
    case 'noName':
      return 'Choose a username.';
    case 'nameTooLong':
      return `Use at most ${problem.most} characters.`;
    case 'nameCharacters':
      return 'Use letters, digits and spaces.';
    case 'nameTaken':
      return 'This username is taken. Choose another one.';
    case 'passwordTooShort':
      return `Use a password of at least ${problem.least} characters.`;
    case 'wrongPassword':
      return 'The password is wrong.';
    case 'wrongCurrentPassword':
      return 'The current password is wrong.';
  }
}

// The pages of the runner's own server. The names of accounts, devices and assistants come from
// strangers: the server escapes every text. "Cancel" and "Disconnect" are the app's: text.shared.cancel,
// text.data.server.disconnect.action
export function serverPages(plural: Plural) {
  const wait = (minutes: number): string =>
    plural(minutes, {
      one: `Wait ${minutes} minute, then try again.`,
      other: `Wait ${minutes} minutes, then try again.`,
    });
  const access = accessList({
    category: CATEGORIES,
    access: { see: 'see', change: 'see and change' },
    nothing: ACCESS_OPTIONS.none,
  });

  return {
    signIn: {
      title: 'Sign in',
      action: 'Sign in',
      wrong: 'Wrong username or password.',
      tooManyTries: (minutes: number) => `Too many tries. ${wait(minutes)}`,
      disabled: 'This account is disabled. Ask the server’s admin.',
    },
    signOut: 'Sign out',

    field: {
      username: 'Username',
      // Where an account is made
      usernameHint: "You sign in with this. It can't be the same as another runner's.",
      password: 'Password',
      currentPassword: 'Current password',
      // least: characters
      choosePassword: (least: number) => `Password (at least ${least} characters)`,
      newPassword: (least: number) => `New password (at least ${least} characters)`,
    },
    problem: problemText,

    // A page that says only this
    message: {
      notFound: {
        title: 'Not found',
        text: 'This link does not work: it may be used, expired or mistyped.',
      },
      refused: {
        title: 'Form refused',
        text: 'This form came from another site or an old page. Go back, reload the page and try again.',
      },
      busy: { title: 'Busy', text: 'The server is busy, try again in a moment.' },
      tooManyTries: (minutes: number) => ({ title: 'Too many tries', text: wait(minutes) }),
    },

    // pageTitle: in the browser's tab
    invite: {
      pageTitle: 'Join',
      title: 'Join this Plan Says Run server',
      sub: 'Choose a username and a password.',
      action: 'Create my account',
    },
    // From a link the admin made
    newPassword: {
      title: 'New password',
      sub: (account: string) => `Choose a new password for ${account}.`,
      madeByAdmin: 'This link was made by the admin of this Plan Says Run server.',
      disconnects: (account: string) =>
        `Setting a new password disconnects every device and assistant connected to ${account}. It also removes the account’s calendar link.`,
      action: 'Set the password',
    },

    connect: {
      pageTitle: 'Connect',
      action: 'Connect',
      device: {
        title: 'Connect a device',
        asks: (device: string, account: string) =>
          `The Plan Says Run app on “${device}” asks to connect to ${account}’s account. It will be able to read and change your training on this server.`,
        onlyIfYou: 'Only connect if you just started connecting from the Plan Says Run app.',
      },
      assistant: {
        title: 'Connect an assistant',
        asks: (assistant: string) =>
          `“${assistant}” wants to read and change your training. The name comes from the assistant and isn’t checked.`,
        // For an assistant that gave no name
        unnamed: 'Unnamed assistant',
        asksUnnamed: 'An assistant that gave no name wants to read and change your training.',
        goesBack: (host: string) => `After you connect, you go back to ${host}.`,
        mayUse: 'What it may use',
        category: CATEGORIES,
        accessOption: ACCESS_OPTIONS,
      },
      failed: {
        title: 'Can’t connect',
        // By where the runner started
        badLink: {
          app: 'This connect link is not valid. Start connecting again from the app.',
          assistant: 'This connect link is not valid. Start connecting again from the assistant.',
        },
        unknownAccess:
          'The assistant asks for access this server doesn’t offer. Start connecting again from the assistant.',
        // most: as many as can be connected, more than one
        tooManyAssistants: (most: number) =>
          `You have ${most} assistants connected. Disconnect one on your account page first.`,
      },
    },

    account: {
      title: 'Account',
      // The link to the app in the browser
      openApp: 'Open Plan Says Run',
      // The link to the admin's pages, which are in English
      admin: 'Admin',
      // What was just done
      notice: {
        password: 'Your password is changed. Other browsers are signed out.',
        revoked: 'The device is disconnected.',
        assistant: 'The assistant is disconnected.',
        calendar: 'The calendar link no longer works.',
      },
      devices: 'Devices',
      // usedAt: null when it never was
      device: (name: string, usedAt: string | null) => `${name}, last used ${timeText(usedAt)}`,
      noDevices: 'No devices are connected.',
      assistants: 'Assistants',
      assistant: (name: string, grants: Grants, connectedAt: string, usedAt: string | null) =>
        `${name}. ${access(grants)}. Connected ${timeText(connectedAt)}, last used ${timeText(usedAt)}`,
      access,
      noAssistants: 'No assistants connected.',
      calendar: {
        title: 'Calendar link',
        what: 'With a link, your calendar app can show your sessions. Changes can take hours to show there, and longer in Google Calendar.',
        who: 'Anyone with the link can see your sessions, and when and how far you ran. Google Calendar only works if this server can be reached from the internet.',
        notBoth:
          'If the calendar is turned on in the iPhone app, turn it off there before you use a link, or you see each session twice.',
        make: 'Make a link',
        // With the new address, in a field
        once: 'Subscribe to this address in your calendar app. Copy it now: it is shown only once.',
        copy: 'Copy',
        copied: 'Copied',
        // at: when the link was made
        made: (at: string) => `You made a link on ${timeText(at)}.`,
        replace: 'Replace the link',
        // Below replace and remove
        oldStops: 'If you replace or remove the link, the old one stops working at once.',
        remove: 'Remove the link',
      },
      changePassword: { title: 'Change password', action: 'Change password' },
      delete: {
        title: 'Delete account',
        sub: 'This deletes your training, its history, your devices, your assistants and your calendar link from this server.',
        action: 'Delete my account',
        notAdmin: 'The admin account can’t be deleted.',
        done: { title: 'Account deleted', text: 'Your account and its training are deleted.' },
      },
    },
  };
}
