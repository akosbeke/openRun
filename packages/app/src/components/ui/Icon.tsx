import type { ReactNode } from 'react';

export type IconName =
  | 'today'
  | 'plan'
  | 'activity'
  | 'profile'
  | 'watch'
  | 'strength'
  | 'chevron'
  | 'check'
  | 'back'
  | 'more'
  | 'flag'
  | 'rest'
  | 'feel'
  | 'sliders'
  | 'away'
  | 'mountain'
  | 'heart'
  | 'swap'
  | 'bars'
  | 'target'
  | 'share'
  | 'close'
  | 'plus'
  | 'trash'
  | 'lock';

const SHAPES: Record<IconName, ReactNode> = {
  today: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  plan: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="3" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  activity: <path d="M5 20v-7M12 20V5M19 20V10" />,
  profile: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.8 3.5-5.5 7-5.5s6.2 1.7 7 5.5" />
    </>
  ),
  watch: (
    <>
      <rect x="6.5" y="6.5" width="11" height="11" rx="3" />
      <path d="M9 6.5 9.5 3h5l.5 3.5M9 17.5l.5 3.5h5l.5-3.5" />
    </>
  ),
  strength: <path d="M7 7v10M17 7v10M4 9.5v5M20 9.5v5M7 12h10" />,
  chevron: <path d="m9.5 6 6 6-6 6" />,
  check: <path d="m5.5 12.5 4.5 4.5 9-10" />,
  back: <path d="m14.5 6-6 6 6 6" />,
  more: (
    <>
      <circle cx="6" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="18" cy="12" r="1" />
    </>
  ),
  flag: <path d="M6 21V4h11l-2.5 4 2.5 4H6" />,
  rest: <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />,
  feel: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 14c1.8 2.5 5.2 2.5 7 0M9 9.5v.5M15 9.5v.5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </>
  ),
  away: <path d="m4 13 16-8-5 15-3.5-5.5z" />,
  mountain: <path d="M3 19 9 7.5l4.5 8 2.5-3.5 5 7z" />,
  heart: (
    <path d="M12 19.5s-7.5-4.3-7.5-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7.5 2c0 5.2-7.5 9.5-7.5 9.5z" />
  ),
  swap: <path d="M5 9h13l-3-3M19 15H6l3 3" />,
  bars: <path d="M5 20v-5M12 20V10M19 20V5" />,
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="0.5" />
    </>
  ),
  share: <path d="M12 14V4M8 8l4-4 4 4M5 19h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 13h9l1-13M9.5 7V4h5v3" />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
};

// The line style every icon is drawn in
export const IconSvg = ({ size = 22, children }: { size?: number; children: ReactNode }) => (
  <svg
    className="icon"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => (
  <IconSvg size={size}>{SHAPES[name]}</IconSvg>
);
