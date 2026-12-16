import { Capacitor } from '@capacitor/core';
import type { ReactNode } from 'react';
import { useSheetExport } from '../lib/export/useSheetExport';
import type { Exporter } from '../lib/export/useSheetExport';
import type { useWipe } from '../lib/wipe/useWipe';
import { DeleteSheet } from './DeleteSheet';
import { useReturnFocus } from './RestoreRow';
import { Chevron } from './SettingsRow';

type Wipe = ReturnType<typeof useWipe>;

function DeletePreview({ wipe, exporter }: { wipe: Wipe; exporter: Exporter }): ReactNode {
  return (
    <DeleteSheet
      native={Capacitor.isNativePlatform()}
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
}: {
  wipe: Wipe;
  exporter: Exporter;
  disabled: boolean; // an export or a restore is running
}): ReactNode {
  const open = wipe.phase !== 'closed';
  const button = useReturnFocus(open);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="settings-row"
        disabled={disabled || wipe.phase === 'deleting'}
        onClick={wipe.open}
      >
        <span className="settings-title">Delete my data</span>
        <Chevron />
      </button>
      {open && <DeletePreview wipe={wipe} exporter={exporter} />}
    </>
  );
}
