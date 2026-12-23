import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { useTitleFit } from '../../lib/titleFit';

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
}) => {
  const titleRef = useTitleFit(title, 'screen-title-small');
  return (
    <header className="screen-header">
      <div className="screen-header-text">
        <h1 className="screen-title" ref={titleRef}>
          {title}
        </h1>
        {sub !== undefined && <p className="screen-sub">{unbroken(sub)}</p>}
      </div>
      {aside}
      {action}
    </header>
  );
};
