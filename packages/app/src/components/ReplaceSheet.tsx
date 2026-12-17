import type { FC } from 'react';
import { onFirstClick } from '../lib/navigation';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const TITLE = 'Start a new plan?';

export const ReplaceSheet: FC<{ onConfirm: () => void; onCancel: () => void }> = ({
  onConfirm,
  onCancel,
}) => (
  <SheetForm
    title={TITLE}
    onClose={onCancel}
    actions={
      <>
        <Button onClick={onFirstClick(onConfirm)}>Start new plan</Button>
        <Button kind="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </>
    }
  >
    <p className="body">Your current plan will be kept under Past plans as abandoned.</p>
  </SheetForm>
);
