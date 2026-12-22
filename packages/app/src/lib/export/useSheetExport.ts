import { useMemo, useState } from 'react';
import { localToday } from '../dates';
import { readStorage } from '../storage';
import { useText } from '../text';
import { collectExport, hasOtherData } from './collect';
import type { useExport } from './useExport';

export type Exporter = ReturnType<typeof useExport>;

// The export that keeps what is here, offered in a sheet. Used by a component mounted only while
// its sheet is open, so each opening starts without the last one's state
export function useSheetExport(exporter: Exporter): {
  readonly canExport: boolean;
  readonly exporting: boolean;
  readonly exportNote: string | undefined;
  onExport(): void;
} {
  const { problem } = useText().data.exports;
  // An export note from before the sheet opened is not about this sheet
  const [exported, setExported] = useState(false);
  const canExport = useMemo(() => {
    const snapshot = collectExport(readStorage, localToday(new Date()));
    return snapshot.training !== null || hasOtherData(snapshot);
  }, []);
  return {
    canExport,
    exporting: exporter.busy !== undefined,
    exportNote: exported && exporter.note ? problem[exporter.note] : undefined,
    onExport: () => {
      setExported(true);
      void exporter.run('json');
    },
  };
}
