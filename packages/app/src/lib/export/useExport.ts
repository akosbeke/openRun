import { useCallback, useRef, useState } from 'react';
import { localToday } from '../dates';
import { readStorage, trackStore } from '../storage';
import { collectExport } from './collect';
import { csvChunks } from './csv';
import { jsonChunks } from './json';
import { saveFile } from './saveFile';
import type { ExportFile } from './saveFile';

export type ExportKind = 'json' | 'csv';
export type ExportNote = 'gaps' | 'failed';

// The busy state lasts until the share sheet has closed
export function useExport(appVersion: string): {
  busy: ExportKind | undefined;
  note: ExportNote | undefined;
  run(kind: ExportKind): Promise<void>;
} {
  const [busy, setBusy] = useState<ExportKind>();
  const [note, setNote] = useState<ExportNote>();
  // A ref, so a second tap in the same tick is ignored before state updates
  const running = useRef(false);

  const run = useCallback(
    async (kind: ExportKind) => {
      if (running.current) return;
      running.current = true;
      setBusy(kind);
      setNote(undefined);
      try {
        const now = new Date();
        const today = localToday(now);
        const snapshot = collectExport(readStorage, today);
        let gaps = snapshot.missing.length > 0;
        const context = {
          snapshot,
          tracks: trackStore(),
          onMissing: () => {
            gaps = true;
          },
        };
        const [file, chunks]: [ExportFile, AsyncIterable<string>] =
          kind === 'json'
            ? [
                { name: `openrun-${today}.json`, type: 'application/json' },
                jsonChunks({ ...context, now, appVersion }),
              ]
            : [{ name: `openrun-runs-${today}.csv`, type: 'text/csv' }, csvChunks(context)];
        await saveFile(file, chunks);
        if (gaps) setNote('gaps');
      } catch (e) {
        // Only the message: an error must never carry the export's contents into the log
        console.error('The export failed.', e instanceof Error ? e.message : String(e));
        setNote('failed');
      } finally {
        running.current = false;
        setBusy(undefined);
      }
    },
    [appVersion],
  );

  return { busy, note, run };
}
