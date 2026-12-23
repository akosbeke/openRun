import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppNotices } from './AppNotices';

const texts = () => screen.getAllByRole('status').map((notice) => notice.textContent);

it('keeps a notice in place when its words change', () => {
  const { rerender } = render(
    <AppNotices notices={[{ code: 'notSaving', text: "Plan Says Run can't save." }]} />,
  );
  const [shown] = screen.getAllByRole('status');
  rerender(
    <AppNotices
      notices={[
        { code: 'notSaving', text: 'A Plan Says Run nem tud menteni.' },
        { code: 'unsaved', text: 'A Plan Says Run nem tud menteni.' },
      ]}
    />,
  );
  expect(texts()).toEqual(['A Plan Says Run nem tud menteni.', 'A Plan Says Run nem tud menteni.']);
  expect(screen.getAllByRole('status')[0]).toBe(shown);
});

it('offers what can be done about a notice', () => {
  const onPress = vi.fn();
  render(
    <AppNotices notices={[{ code: 'server', text: 'x', action: { label: 'Reload', onPress } }]} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(onPress).toHaveBeenCalledOnce();
});
