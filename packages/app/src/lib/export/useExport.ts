import { useCallback, useSyncExternalStore } from 'react';
import type { Text } from '@openrun/text';
import { localToday } from '../dates';
import { readStorage, trackStore } from '../storage';
import { useText } from '../text';
import { collectExport } from './collect';
import type { Missing } from './collect';
import { csvChunks } from './csv';
import { jsonChunks } from './json';
import { saveFile } from './saveFile';
import type { ExportFile } from './saveFile';

export type ExportKind = 'json' | 'csv';
export type ExportNote = 'gaps' | 'failed';

type ExportState = {
  readonly busy: ExportKind | undefined;
  readonly note: ExportNote | undefined;
};

// The only gaps that can change the CSV
const CSV_GAPS: readonly Missing['kind'][] = [
  'storedFiles',
  'runs',
  'run',
  'track',
  'plan',
  'nextPlan',
  'log',
  'pastPlans',
  'pastPlan',
];

// One state for the app, not one per screen: two exports at once would write the same file, and
// the runner may leave the screen while one runs
const IDLE: ExportState = { busy: undefined, note: undefined };
let state = IDLE;
const listeners = new Set<() => void>();

function setState(next: ExportState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// For tests, which share this module
export const resetExport = (): void => setState(IDLE);

type ExportResult = { readonly note: ExportNote | undefined; readonly shared: boolean };

// text: names the sessions in the CSV; the JSON holds codes
async function runExport(
  { kind, text }: { kind: 'json'; text?: undefined } | { kind: 'csv'; text: Text },
  appVersion: string,
): Promise<ExportResult> {
  if (state.busy !== undefined) return { note: undefined, shared: false };
  setState({ busy: kind, note: undefined });
  let note: ExportNote | undefined;
  let shared = false;
  try {
    const now = new Date();
    const today = localToday(now);
    const snapshot = collectExport(readStorage, today);
    const onMissing = (missing: Missing) => {
      if (kind === 'json' || CSV_GAPS.includes(missing.kind)) note = 'gaps';
    };
    snapshot.missing.forEach(onMissing);
    const context = { snapshot, tracks: trackStore(), onMissing };
    const [file, chunks]: [ExportFile, AsyncIterable<string>] =
      text === undefined
        ? [
            { name: `openrun-${today}.json`, type: 'application/json' },
            jsonChunks({ ...context, now, appVersion }),
          ]
        : [{ name: `openrun-runs-${today}.csv`, type: 'text/csv' }, csvChunks(context, text)];
    shared = await saveFile(file, chunks);
  } catch (e) {
    // Only the message: an error must never carry the export's contents into the log
    console.error('The export failed.', e instanceof Error ? e.message : String(e));
    note = 'failed';
  } finally {
    setState({ busy: undefined, note });
  }
  return { note, shared };
}

// The JSON export for a flow that goes on only once it is saved, such as a connect: resolves with
// its note and whether the runner shared the file, when the share sheet has closed
export async function exportEverything(appVersion: string): Promise<ExportResult> {
  if (state.busy !== undefined) throw new Error('An export is already running');
  return runExport({ kind: 'json' }, appVersion);
}

// The busy state lasts until the share sheet has closed
export function useExport(appVersion: string): ExportState & {
  run(kind: ExportKind): Promise<void>;
} {
  const { busy, note } = useSyncExternalStore(subscribe, () => state);
  const text = useText();
  const run = useCallback(
    async (kind: ExportKind) => {
      await runExport(kind === 'csv' ? { kind, text } : { kind }, appVersion);
    },
    [appVersion, text],
  );
  return { busy, note, run };
}
