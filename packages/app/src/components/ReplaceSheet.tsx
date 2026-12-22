import type { FC } from 'react';
import { onFirstClick } from '../lib/navigation';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

const TITLE = 'Start a new plan?';

export const ReplaceSheet: FC<{ onConfirm: () => void; onCancel: () => void }> = ({
  onConfirm,
  onCancel,
}) => {
  const { shared } = useText();
  return (
    <SheetForm
      title={TITLE}
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onFirstClick(onConfirm)}>Start new plan</Button>
          <Button kind="quiet" onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <p className="body">Your current plan will be kept under Past plans as abandoned.</p>
    </SheetForm>
  );
};
