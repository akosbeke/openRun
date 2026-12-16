export function restartApp(): void {
  window.location.hash = '#/today';
  window.location.reload();
}
