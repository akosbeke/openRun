import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

// code: which warning it is, whatever its words
type NoticeCode =
  | 'unreadable'
  | 'notSaving'
  | 'noPlan'
  | 'unsaved'
  | 'logUnsaved'
  | 'startTimesUnreadable'
  | 'resultUnarchived'
  | 'nextNotRestored'
  | 'archiveFailed'
  | 'server'
  | `refused-${number}`;
export type AppNotice = {
  readonly code: NoticeCode;
  readonly text: string;
  readonly action?: { readonly label: string; onPress(): void };
};

// The app-wide warnings, one panel each
export const AppNotices = ({ notices }: { notices: readonly AppNotice[] }) =>
  notices.map(({ code, text, action }) => (
    <Notice key={code} text={text} role="status">
      {action && <Button onClick={action.onPress}>{action.label}</Button>}
    </Notice>
  ));
