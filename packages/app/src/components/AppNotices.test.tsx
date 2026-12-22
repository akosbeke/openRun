import { render, screen } from '@testing-library/react';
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
