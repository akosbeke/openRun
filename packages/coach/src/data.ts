import { resolveZones } from '@plansays/engine';
import type { DistanceUnit, IsoDate, LoadHr, Plan, TrackPoint } from '@plansays/engine';
import { MissingUnitError } from '@plansays/training';
import type { HistoryEntry, TrainingDocument } from '@plansays/training';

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
  readonly doc: TrainingDocument;
  readonly today: IsoDate;
  readonly waiting: readonly string[];
  // Run tracks live outside the document, by run id; a host may read them only when asked
  readonly tracks: Pick<ReadonlyMap<string, readonly TrackPoint[]>, 'get'>;
  readonly healthBirthDate?: IsoDate;
};

export const planOf = ({ doc }: CoachData): Plan | undefined => doc.chain?.current.plan;

export const historyOf = ({ doc }: CoachData): readonly HistoryEntry[] =>
  doc.chain?.current.history ?? [];

// A document without a plan may have no unit yet; with a plan the unit is always set
export function unitOf({ doc }: CoachData): DistanceUnit {
  if (doc.unit !== undefined) return doc.unit;
  if (doc.chain !== undefined) throw new MissingUnitError();
  return 'km';
}

export function loadHr({ doc, healthBirthDate, today }: CoachData): LoadHr {
  const { hr } = doc;
  const maxHr = resolveZones(hr, healthBirthDate, today)?.maxHr;
  return {
    ...(maxHr !== undefined && { maxHr }),
    ...(hr.restHr !== undefined && { restHr: hr.restHr }),
  };
}
