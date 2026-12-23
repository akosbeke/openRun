import type { Text } from '@plansays/text';
import { statusRow } from '../components/ServerGroup';
import type { StatusRow } from '../components/ServerGroup';
import type { Sync, SyncStatus } from '../lib/sync/controller';
import { openSignIn, reloadPage } from './pages';

export type ServedAction = NonNullable<StatusRow['action']> | 'reload' | 'signIn';
export type ServedRow = Omit<StatusRow, 'action'> & { action?: ServedAction };

// unsent: the changes the server doesn't have
export function servedRow(status: SyncStatus, unsent: number, now: Date, text: Text): ServedRow {
  const words = text.data.server.web.status;
  switch (status.kind) {
    case 'upToDate':
    case 'recheck':
    case 'updateServer':
      return statusRow(status, now, text);
    case 'waiting': {
      const row = statusRow(status, now, text);
      return status.offline ? { ...row, sub: words.offline(status.count) } : row;
    }
    case 'updateApp':
      return { ...words.updateApp(unsent), tone: 'warn', action: 'reload' };
    case 'tooLarge':
      return { ...words.tooLarge, tone: 'warn', action: 'reload' };
    case 'broken':
    case 'stopped':
      return { ...words[status.kind], tone: 'warn', action: 'tryAgain' };
    case 'disconnected':
      return { ...words.signedOut(unsent), tone: 'off', action: 'signIn' };
    case 'choose':
      return { ...words.replaced(unsent), tone: 'warn', action: 'reload' };
  }
}

function needsNotice(status: SyncStatus, unsent: number): boolean {
  switch (status.kind) {
    case 'upToDate':
    case 'recheck':
      return false;
    case 'waiting':
      return status.offline && status.count > 0;
    case 'disconnected':
    case 'choose':
      return unsent > 0;
    default:
      return true;
  }
}

// Why changes can't be saved now, for the top of every page
export function servedNotice(
  status: SyncStatus,
  unsent: number,
  now: Date,
  text: Text,
): { text: string; action?: ServedAction } | undefined {
  if (!needsNotice(status, unsent)) return undefined;
  const { title, sub = title, action } = servedRow(status, unsent, now, text);
  return { text: sub, ...(action !== undefined && { action }) };
}

export const actionLabel = (action: ServedAction, { data }: Text): string =>
  ({ ...data.server.action, ...data.server.web.action })[action];

export function act(action: ServedAction, sync: Pick<Sync, 'syncNow'>): void {
  if (action === 'reload') reloadPage();
  else if (action === 'signIn') openSignIn();
  // Errors reach the controller's onError
  else sync.syncNow().catch(() => undefined);
}
