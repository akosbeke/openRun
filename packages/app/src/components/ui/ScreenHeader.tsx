import type { ReactNode } from 'react';

export const ScreenHeader = ({
  title,
  sub,
  action,
  aside,
}: {
  title: string;
  sub?: string | undefined;
  action?: ReactNode;
  aside?: ReactNode;
}) => (
  <header className="screen-header">
    <div className="screen-header-text">
      <h1 className="screen-title">{title}</h1>
      {sub !== undefined && <p className="screen-sub">{sub}</p>}
    </div>
    {aside}
    {action}
  </header>
);
