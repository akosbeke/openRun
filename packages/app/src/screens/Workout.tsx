import type { FC } from 'react';
import type { IsoDate, Plan } from '@openrun/engine';
import type { Go } from '../useHashRoute';

export const Workout: FC<{ plan: Plan; date: IsoDate; go: Go; id: string }> = () => (
  <h1 className="title">Workout</h1>
);
