import { Notice } from './ui/Notice';

// The app-wide warnings, one panel each
export const AppNotices = ({ notices }: { notices: readonly string[] }) =>
  notices.map((text) => <Notice key={text} text={text} role="status" />);
