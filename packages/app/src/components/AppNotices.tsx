import { Notice } from './ui/Notice';

// code: which warning it is, whatever its words
type NoticeCode =
  | 'unreadable'
  | 'notSaving'
  | 'noPlan'
  | 'unsaved'
  | 'logUnsaved'
  | 'resultUnarchived'
  | 'nextNotRestored'
  | 'archiveFailed'
  | `refused-${number}`;
export type AppNotice = { readonly code: NoticeCode; readonly text: string };

// The app-wide warnings, one panel each
export const AppNotices = ({ notices }: { notices: readonly AppNotice[] }) =>
  notices.map(({ code, text }) => <Notice key={code} text={text} role="status" />);
