declare global {
  interface Window {
    // Set by the iOS UI tests (CapacitorView) to skip the welcome pages
    plansaysSkipWelcome?: boolean;
  }
}

export const WELCOME_KEY = 'plansays.welcomed';

export function isWelcomed(storage: Pick<Storage, 'getItem'>): boolean {
  return window.plansaysSkipWelcome === true || storage.getItem(WELCOME_KEY) !== null;
}

export function markWelcomed(storage: Pick<Storage, 'setItem'>): void {
  storage.setItem(WELCOME_KEY, '1');
}
