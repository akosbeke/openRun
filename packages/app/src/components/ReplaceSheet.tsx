import type { FC } from 'react';
import { Sheet } from './Sheet';

const TITLE = 'Start a new plan?';

export const ReplaceSheet: FC<{ onConfirm: () => void; onCancel: () => void }> = ({
  onConfirm,
  onCancel,
}) => (
  <Sheet title={TITLE} onClose={onCancel}>
    <div className="race-time">
      <h2 className="adjust-title">{TITLE}</h2>
      <p className="body">Your current plan will be kept under Past plans as abandoned.</p>
      <div className="preview-actions">
        <button type="button" className="preview-apply" onClick={onConfirm}>
          Start new plan
        </button>
        <button type="button" className="preview-cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  </Sheet>
);
