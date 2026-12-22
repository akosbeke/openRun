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
};
