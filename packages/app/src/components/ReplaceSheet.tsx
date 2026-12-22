import type { FC } from 'react';
import { onFirstClick } from '../lib/navigation';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

export const ReplaceSheet: FC<{ onConfirm: () => void; onCancel: () => void }> = ({
  onConfirm,
  onCancel,
}) => {
  const { adjust, shared } = useText();
  const words = adjust.replace;
  return (
    <SheetForm
      title={words.title}
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onFirstClick(onConfirm)}>{words.confirm}</Button>
          <Button kind="quiet" onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <p className="body">{words.body}</p>
    </SheetForm>
  );
};
