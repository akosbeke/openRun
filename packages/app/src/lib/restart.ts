// Today takes the place of the page the app restarts from, so Back does not return to it
export function restartApp(): void {
  window.history.replaceState(window.history.state, '', '#/today');
  window.location.reload();
}
