import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { SheetForm } from './SheetForm';

const dialog = () => screen.getByRole('dialog', { name: 'Goal time' });

describe('SheetForm', () => {
  it('names the dialog and its heading by the title, with the sub line under it', () => {
    render(
      <SheetForm
        title="Goal time"
        sub="For race day"
        onClose={vi.fn()}
        actions={<button type="button">Save</button>}
      >
        <p>The question</p>
      </SheetForm>,
    );
    within(dialog()).getByRole('heading', { level: 2, name: 'Goal time' });
    within(dialog()).getByText('For race day');
    within(dialog()).getByText('The question');
    within(dialog()).getByRole('button', { name: 'Save' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('announces an error', () => {
    render(<SheetForm title="Goal time" error="Too fast." onClose={vi.fn()} actions={null} />);
    expect(within(dialog()).getByRole('alert').textContent).toBe('Too fast.');
  });

  it('cannot be dismissed without onClose', () => {
    const onClose = vi.fn();
    const { rerender } = render(<SheetForm title="Goal time" onClose={onClose} actions={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<SheetForm title="Goal time" onClose={undefined} actions={null} />);
    expect((screen.getByRole('button', { name: 'Dismiss' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
