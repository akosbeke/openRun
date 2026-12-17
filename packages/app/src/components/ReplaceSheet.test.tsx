import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReplaceSheet } from './ReplaceSheet';

it('takes no answer from the second click of a double one, which was for the button under it', () => {
  const onConfirm = vi.fn();
  render(<ReplaceSheet onConfirm={onConfirm} onCancel={vi.fn()} />);
  const confirm = screen.getByRole('button', { name: 'Start new plan' });
  fireEvent.click(confirm, { detail: 2 });
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(confirm, { detail: 1 });
  expect(onConfirm).toHaveBeenCalledTimes(1);
  // From the keyboard
  fireEvent.click(confirm, { detail: 0 });
  expect(onConfirm).toHaveBeenCalledTimes(2);
});
