import type { IsoDate } from '@plansays/engine';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { Row } from './ui/Row';

// Leads to Settings, which says why. date: the day Today shows
export const CalendarStopped = ({ date }: { date: IsoDate }) => (
  <Row
    icon="plan"
    title={useText().calendar.notUpdated}
    ownWords
    href={toHash({ name: 'settings' }, date)}
  />
);
