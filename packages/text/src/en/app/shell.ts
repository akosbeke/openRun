// What stands around every page
export const SHELL = {
  // For screen readers: the tabs at the bottom, and the handle that closes a sheet
  tabs: 'Main',
  dismiss: 'Dismiss',

  // In place of a page that broke. Fixed texts only, so that nothing here can fail as well
  error: {
    title: 'Something went wrong',
    body: "openRun can't show this page. Close it and open it again. If that doesn't help, resetting deletes the saved plan on this device.",
    reset: 'Reset saved plan',
    notReset: "Couldn't reset. Nothing was changed. Close openRun and open it again.",
  },

  // The same in the web view of a server, which has nothing to reset
  errorOnServer: {
    body: "openRun can't show this page. Reload it to try again.",
    reload: 'Reload',
  },

  // While the app loads, and when it can't. index.html has a copy, as it shows them before the app runs
  start: {
    slow: 'This is taking longer than usual.',
    failed: "openRun couldn't start.",
    tryAgain: 'Try again',
  },
};
