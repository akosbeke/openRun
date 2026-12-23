// The page at the hash takes the place of the one the app restarts from, so Back does not return to it
export function restartAt(hash: string): void {
  window.history.replaceState(window.history.state, '', hash);
  window.location.reload();
}

export const restartApp = (): void => restartAt('#/today');
