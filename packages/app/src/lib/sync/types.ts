import type { DistanceUnit, IsoDate, PlanRequest } from '@plansays/engine';
import type { Operation, TrainingDocument } from '@plansays/training';

export type Connection = {
  readonly address: string; // origin, no trailing slash
  readonly account: string;
  readonly generation: string;
};

export type QueueEntry = {
  readonly id: string; // client op id, crypto.randomUUID()
  readonly base: number; // confirmed version when made
  readonly operation: Operation;
  readonly expect?: string; // fingerprint, only when needsExpect(operation)
};

export type Hold =
  | {
      readonly kind: 'recheck';
      readonly id: string;
      readonly version: number;
      readonly document: TrainingDocument;
    }
  | { readonly kind: 'updateServer' | 'updateApp' | 'tooLarge' }
  | { readonly kind: 'broken'; readonly reason: 'idReused' | 'invalid' };

// last: the id of the operation that gave the version, by which the server sees that its history is
// still this one; left out after an upload, or when an older server did not say it
export type Confirmed = {
  readonly version: number;
  readonly last?: string;
  readonly doc: TrainingDocument;
};

export type SyncState = {
  readonly connection: Connection;
  readonly confirmed: Confirmed;
  readonly queue: readonly QueueEntry[];
  readonly hold?: Hold;
  readonly syncedAt?: string; // ISO instant of the last answer that left nothing to send
};

// One side of the which-training-to-keep question
export type Summary = {
  readonly plan?: { readonly request: PlanRequest; readonly unit: DistanceUnit };
  readonly race?: IsoDate;
  readonly runs: number;
  // A plan, a past plan, a run or an activity
  readonly training: boolean;
  readonly updatedAt?: string;
};
