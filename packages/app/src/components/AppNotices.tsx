import { Notice } from './ui/Notice';

// code: which warning it is, whatever its words
export type AppNotice = { readonly code: string; readonly text: string };

// The app-wide warnings, one panel each
export const AppNotices = ({ notices }: { notices: readonly AppNotice[] }) =>
  notices.map(({ code, text }) => <Notice key={code} text={text} role="status" />);
