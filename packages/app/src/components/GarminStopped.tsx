import type { IsoDate } from '@plansays/engine';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { Row } from './ui/Row';

// Leads to the page of Garmin, COROS and Suunto, which says why. date: the day Today shows
export const GarminStopped = ({ date }: { date: IsoDate }) => (
  <Row
    icon="watch"
    title={useText().garmin.stopped}
    ownWords
    href={toHash({ name: 'settingsGarmin' }, date)}
  />
);
