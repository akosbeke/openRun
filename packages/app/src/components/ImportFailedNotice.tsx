import type { FC } from 'react';
import { Notice } from './ui/Notice';

// The last Health import failed at `at`; activitiesOnly: the runs were imported
export const ImportFailedNotice: FC<{ at: string; activitiesOnly: boolean | undefined }> = ({
  at,
  activitiesOnly,
}) => (
  <Notice
    role="status"
    text={`${activitiesOnly ? 'Activities' : 'Runs'} couldn't be imported (last tried ${new Date(
      at,
    ).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`}
  />
);
