import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppNotices } from './AppNotices';

const texts = () => screen.getAllByRole('status').map((notice) => notice.textContent);

it('keeps a notice in place when its words change', () => {
  const { rerender } = render(
    <AppNotices notices={[{ code: 'notSaving', text: "openRun can't save." }]} />,
  );
  const [shown] = screen.getAllByRole('status');
  rerender(
    <AppNotices
      notices={[
        { code: 'notSaving', text: 'Az openRun nem tud menteni.' },
        { code: 'unsaved', text: 'Az openRun nem tud menteni.' },
      ]}
    />,
  );
  expect(texts()).toEqual(['Az openRun nem tud menteni.', 'Az openRun nem tud menteni.']);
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
