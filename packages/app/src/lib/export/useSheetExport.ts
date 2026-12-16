import { useMemo, useState } from 'react';
import { localToday } from '../dates';
import { readStorage } from '../storage';
import { collectExport, hasOtherData } from './collect';
import type { ExportNote, useExport } from './useExport';

export type Exporter = ReturnType<typeof useExport>;

export const EXPORT_NOTES: Record<ExportNote, string> = {
  gaps: "Some data couldn't be read and isn't in the file.",
  failed: "Couldn't make the file. Try again, and free up some space if it keeps failing.",
};

// The export that keeps what is here, offered in a sheet. Used by a component mounted only while
// its sheet is open, so each opening starts without the last one's state
export function useSheetExport(exporter: Exporter): {
  readonly canExport: boolean;
  readonly exporting: boolean;
  readonly exportNote: string | undefined;
  onExport(): void;
} {
  // An export note from before the sheet opened is not about this sheet
  const [exported, setExported] = useState(false);
  const canExport = useMemo(() => {
    const snapshot = collectExport(readStorage, localToday(new Date()));
    return snapshot.training !== null || hasOtherData(snapshot);
  }, []);
  return {
    canExport,
    exporting: exporter.busy !== undefined,
    exportNote: exported && exporter.note ? EXPORT_NOTES[exporter.note] : undefined,
    onExport: () => {
      setExported(true);
      void exporter.run('json');
    },
  };
}
