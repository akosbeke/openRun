import { chainEnd, resolveZones } from '@openrun/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  IsoDate,
  LoadHr,
  Plan,
  RaceResult,
  RunRecord,
} from '@openrun/engine';

export type Category = 'plan' | 'runs' | 'fitness' | 'profile' | 'strength';
export type Access = 'none' | 'see' | 'change';
export type Grants = Readonly<Record<Category, Access>>;

export const DEFAULT_GRANTS: Grants = {
  plan: 'change',
  runs: 'see',
  fitness: 'see',
  profile: 'see',
  strength: 'change',
};

export type HistoryItem = {
  id: string;
  label: string;
  appliedAt: string;
  before: Plan;
};

export type PastPlan = {
  id: string;
  plan: Plan;
  outcome: 'completed' | 'abandoned';
  raceResult?: RaceResult;
  end?: IsoDate;
};

// Runs and activities are newest first, as in the export
export type CoachData = {
  today: IsoDate;
  unit: DistanceUnit;
  plan?: Plan;
  history: readonly HistoryItem[];
  next?: Plan;
  raceResult?: RaceResult;
  waiting: readonly string[];
  pastPlans: readonly PastPlan[];
  runs: readonly RunRecord[];
  activities: readonly ActivityRecord[];
  fitness: readonly FitnessEntry[];
  hr: HrSetting;
  healthBirthDate?: IsoDate;
};

export const until = (data: CoachData): IsoDate | undefined =>
  data.plan && chainEnd(data.plan, data.next);

export function loadHr({ hr, healthBirthDate, today }: CoachData): LoadHr {
  const maxHr = resolveZones(hr, healthBirthDate, today)?.maxHr;
  return {
    ...(maxHr !== undefined && { maxHr }),
    ...(hr.restHr !== undefined && { restHr: hr.restHr }),
  };
}
