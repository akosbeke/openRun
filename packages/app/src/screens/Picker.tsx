import type { FC } from 'react';
import type { Plan, PlanRequest } from '@openrun/engine';

export const Picker: FC<{
  current: PlanRequest;
  fellBack: boolean;
  onSelect: (request: PlanRequest, plan: Plan) => void;
}> = () => <h1 className="title">Choose a plan</h1>;
