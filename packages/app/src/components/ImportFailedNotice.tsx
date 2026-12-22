import type { FC } from 'react';
import { useText } from '../lib/text';
import { Notice } from './ui/Notice';

// The last Health import failed at `at`; activitiesOnly: the runs were imported
export const ImportFailedNotice: FC<{ at: string; activitiesOnly: boolean | undefined }> = ({
  at,
  activitiesOnly,
}) => {
  const { format } = useText();
  const tried = new Date(at);
  return (
    <Notice
      role="status"
      text={`${activitiesOnly ? 'Activities' : 'Runs'} couldn't be imported (last tried ${format.timeOfDay(tried.getHours(), tried.getMinutes())})`}
    />
  );
};
