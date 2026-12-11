import type { FC } from 'react';
import type { IsoDate, Plan } from '@openrun/engine';
import type { Go } from '../useHashRoute';

export const Today: FC<{ plan: Plan; date: IsoDate; go: Go }> = () => (
  <h1 className="title">Today</h1>
);
