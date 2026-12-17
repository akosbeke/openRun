import type { IsoDate } from '@openrun/engine';
import { toHash } from '../lib/route';
import { BackLink } from './BackLink';
import { Icon } from './ui/Icon';

export const BackToActivity = ({ date }: { date: IsoDate }) => (
  <BackLink className="icon-button" href={toHash({ name: 'activity' }, date)} label="Activity">
    <Icon name="back" />
  </BackLink>
);
