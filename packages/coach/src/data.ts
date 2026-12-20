import { resolveZones } from '@openrun/engine';
import type { DistanceUnit, IsoDate, LoadHr, Plan, TrackPoint } from '@openrun/engine';
import type { HistoryEntry, TrainingDocument } from '@openrun/training';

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

export type CoachData = {
  doc: TrainingDocument;
  today: IsoDate;
  waiting: readonly string[];
  // Run tracks live outside the document, by run id
  tracks: ReadonlyMap<string, readonly TrackPoint[]>;
  healthBirthDate?: IsoDate;
};

export const planOf = ({ doc }: CoachData): Plan | undefined => doc.chain?.current.plan;

export const historyOf = ({ doc }: CoachData): readonly HistoryEntry[] =>
  doc.chain?.current.history ?? [];

// A document without a plan may have no unit yet
export const unitOf = ({ doc }: CoachData): DistanceUnit => doc.unit ?? 'km';

export function loadHr({ doc, healthBirthDate, today }: CoachData): LoadHr {
  const { hr } = doc;
  const maxHr = resolveZones(hr, healthBirthDate, today)?.maxHr;
  return {
    ...(maxHr !== undefined && { maxHr }),
    ...(hr.restHr !== undefined && { restHr: hr.restHr }),
  };
}
