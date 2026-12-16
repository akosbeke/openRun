import type { FC } from 'react';
import { Line } from './RestoreSheet';
import { Sheet } from './Sheet';

const TITLE = 'Delete my data';

export const DeleteSheet: FC<{
  native: boolean;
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
  canExport,
  exporting,
  exportNote,
  deleting,
  failed,
  onExport,
  onDelete,
  onCancel,
}) => {
  const busy = deleting || exporting;
  return (
    <Sheet title={TITLE} onClose={busy ? () => undefined : onCancel}>
      <div className="race-time">
        <div className="adjust-head">
          <h2 className="adjust-title">{TITLE}</h2>
        </div>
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
        <p className="preview-note">This can&apos;t be undone.</p>
        <div role="status">
          {failed && (
            <p className="preview-note">Couldn&apos;t delete your data. Nothing was changed.</p>
          )}
          {exportNote && <p className="preview-note">{exportNote}</p>}
        </div>
        {canExport && (
          <button type="button" className="preview-cancel" disabled={busy} onClick={onExport}>
            {exporting ? 'Preparing…' : 'Export everything'}
          </button>
        )}
        <div className="preview-actions">
          <button type="button" className="preview-apply" disabled={busy} onClick={onDelete}>
            {deleting ? 'Deleting…' : 'Delete everything'}
          </button>
          <button type="button" className="preview-cancel" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
};
