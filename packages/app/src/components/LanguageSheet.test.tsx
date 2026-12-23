import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LanguageSheet } from './LanguageSheet';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const show = (native: boolean, choice: 'device' | 'en' | 'hu' = 'device') => {
  const onChange = vi.fn();
  const onClose = vi.fn();
  render(<LanguageSheet native={native} choice={choice} onChange={onChange} onClose={onClose} />);
  const sheet = within(screen.getByRole('dialog', { name: 'Language' }));
  const options = within(sheet.getByRole('group', { name: 'Language' })).getAllByRole('button');
  return { onChange, onClose, sheet, options };
};

it.each([
  [true, 'Same as phone'],
  [false, 'Same as browser'],
])(
  'offers the language of the device and each language by its own name (iPhone: %s)',
  (native, same) => {
    vi.stubEnv('DEV', false);
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['hu-HU']);
    const { options } = show(native);
    expect(options.map((o) => [o.textContent, o.getAttribute('aria-pressed')])).toEqual([
      [`${same}Magyar`, 'true'],
      ['English', 'false'],
      ['Magyar', 'false'],
    ]);
  },
);

it('also offers a development build the languages that are not reviewed', () => {
  const { onChange, sheet, options } = show(false);
  expect(options.map((o) => o.textContent)).toEqual([
    'Same as browserEnglish',
    'English',
    'Magyar',
    'Deutsch (not reviewed)',
  ]);
  fireEvent.click(sheet.getByRole('button', { name: 'Deutsch (not reviewed)' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('de');
});

it('says each name in its own language to a screen reader', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['hu-HU']);
  const { sheet } = show(false);
  const names = sheet.getAllByText('Magyar');
  expect(names.map((n) => n.closest('[lang]')?.getAttribute('lang'))).toEqual(['hu', 'hu']);
});

it('gives the choice and stays open until Done', () => {
  const { onChange, onClose, sheet, options } = show(false, 'en');
  expect(options[1]?.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(sheet.getByRole('button', { name: 'Magyar' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('hu');
  fireEvent.click(sheet.getByRole('button', { name: /^Same as browser/ }));
  expect(onChange).toHaveBeenLastCalledWith('device');
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledOnce();
});
