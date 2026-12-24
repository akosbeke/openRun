import { Capacitor } from '@capacitor/core';
import type { ReactNode } from 'react';
import { mayHaveCalendar } from '../lib/calendar/sync';
import { useSheetExport } from '../lib/export/useSheetExport';
import type { Exporter } from '../lib/export/useSheetExport';
import { readStorage } from '../lib/storage';
import { useText } from '../lib/text';
import type { useWipe } from '../lib/wipe/useWipe';
import { DeleteSheet } from './DeleteSheet';
import { useReturnFocus } from './RestoreRow';
import { Row } from './ui/Row';

type Wipe = ReturnType<typeof useWipe>;

function DeletePreview({
  wipe,
  exporter,
  host,
}: {
  wipe: Wipe;
  exporter: Exporter;
  host: string | undefined;
}): ReactNode {
  return (
    <DeleteSheet
      native={Capacitor.isNativePlatform()}
      calendar={mayHaveCalendar(readStorage)}
      host={host}
      unreadable={!readStorage.loaded()}
      {...useSheetExport(exporter)}
      deleting={wipe.phase === 'deleting'}
      failed={wipe.failed}
      onDelete={() => void wipe.confirm()}
      onCancel={wipe.cancel}
    />
  );
}

// Not disabled when stored files can't be read: a delete reads nothing
export function DeleteRow({
  wipe,
  exporter,
  disabled,
  host,
}: {
  wipe: Wipe;
  exporter: Exporter;
  disabled: boolean; // an export or a restore is running
  host: string | undefined; // the connected server
}): ReactNode {
  const open = wipe.phase !== 'closed';
  const { title } = useText().data.remove;
  const button = useReturnFocus(open);
  return (
    <>
      <Row
        ref={button}
        title={title}
        disabled={disabled || wipe.phase === 'deleting'}
        onClick={wipe.open}
      />
      {open && <DeletePreview wipe={wipe} exporter={exporter} host={host} />}
    </>
  );
}
