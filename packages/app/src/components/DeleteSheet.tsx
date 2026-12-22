import type { FC } from 'react';
import { Line } from './RestoreSheet';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

const TITLE = 'Delete my data';

export const DeleteSheet: FC<{
  native: boolean;
  host: string | undefined; // the server this phone is connected to
  unreadable: boolean; // some stored data could not be read at launch
  canExport: boolean;
  exporting: boolean;
  exportNote: string | undefined;
  deleting: boolean;
  failed: boolean;
  onExport: () => void;
  onDelete: () => void;
  onCancel: () => void;
}> = ({
  native,
  host,
  unreadable,
  canExport,
  exporting,
  exportNote,
  deleting,
  failed,
  onExport,
  onDelete,
  onCancel,
}) => {
  const { shared } = useText();
  const busy = deleting || exporting;
  return (
    <SheetForm
      title={TITLE}
      onClose={busy ? undefined : onCancel}
      actions={
        <>
          <Button disabled={busy} onClick={onDelete}>
            {deleting ? 'Deleting…' : 'Delete everything'}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      {unreadable && (
        <p className="sheet-message">
          Some of your data couldn&apos;t be read, but it is still here. Before you delete it, close
          openRun and open it again.
        </p>
      )}
      <dl className="restore-list">
        <Line
          label={native ? 'Deleted from this iPhone' : 'Deleted from this browser'}
          lines={['Your plans, runs, fitness history and settings']}
        />
        {native && (
          <Line label="Removed from your Watch" lines={['The workouts openRun scheduled']} />
        )}
        <Line
          label="Not deleted"
          lines={[
            native
              ? 'Runs in Apple Health, files you exported and iPhone backups'
              : 'Files you exported',
          ]}
        />
      </dl>
      {host !== undefined && (
        <p className="setup-hint">This also disconnects from {host}. The server keeps its copy.</p>
      )}
      <p className="setup-hint">This can&apos;t be undone.</p>
      <div role="status">
        {failed && (
          <p className="sheet-message">Couldn&apos;t delete your data. Nothing was changed.</p>
        )}
        {exportNote && <p className="sheet-message">{exportNote}</p>}
      </div>
      {canExport && (
        <Button kind="quiet" disabled={busy} onClick={onExport}>
          {exporting ? 'Preparing…' : 'Export everything'}
        </Button>
      )}
    </SheetForm>
  );
};
