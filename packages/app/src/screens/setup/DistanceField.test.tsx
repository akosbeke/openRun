import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { textFor } from '@plansays/text';
import { vi } from 'vitest';
import { TextContext } from '../../lib/text';
import { renderInRegion } from '../../test/region';
import { DistanceField } from './DistanceField';

const LABEL = { km: 'Distance in km', mi: 'Distance in miles' };

const show = (km?: number, region?: string) => {
  const onChange = vi.fn();
  const field = <DistanceField label={LABEL} km={km} onChange={onChange} />;
  if (region === undefined) render(field);
  else renderInRegion(region, field);
  const input = screen.getByLabelText<HTMLInputElement>(LABEL.km);
  // Undefined when the field refuses the text
  const type = (value: string): number | undefined => {
    onChange.mockClear();
    fireEvent.change(input, { target: { value } });
    expect(onChange).toHaveBeenCalledOnce();
    return onChange.mock.calls[0]?.[0] as number | undefined;
  };
  const leave = () => fireEvent.blur(input);
  return { input, type, leave, hint: () => screen.getByRole('status').textContent };
};

describe('DistanceField', () => {
  it.each(['DE', 'IE'])('takes a decimal comma or point in region %s', (region) => {
    const { type, hint } = show(undefined, region);
    expect(type('42,2')).toBe(42.2);
    expect(type('42.2')).toBe(42.2);
    expect(hint()).toBe('');
  });

  it('keeps a distance as typed when the language changes, and reads it the same', () => {
    const onChange = vi.fn();
    const inLanguage = (language: 'en' | 'hu') => (
      <TextContext.Provider value={textFor(language)}>
        <DistanceField label={LABEL} km={undefined} onChange={onChange} />
      </TextContext.Provider>
    );
    const { rerender } = render(inLanguage('en'));
    const input = screen.getByLabelText<HTMLInputElement>(LABEL.km);
    fireEvent.change(input, { target: { value: '7.5' } });
    rerender(inLanguage('hu'));
    expect(input.value).toBe('7.5');
    fireEvent.blur(input);
    expect(screen.getByRole('status').textContent).toBe('');
    expect(onChange.mock.calls).toEqual([[7.5]]);
    fireEvent.change(input, { target: { value: '7.55' } });
    expect(onChange).toHaveBeenLastCalledWith(7.55);
  });

  it('shows a stored distance in the numbers of the region', () => {
    expect(show(21.098, 'DE').input.value).toBe('21,098');
    cleanup();
    expect(show(21.098).input.value).toBe('21.098');
  });

  it('takes a decimal without its zero, and zero itself', () => {
    const { type } = show();
    expect(type('.5')).toBe(0.5);
    expect(type(',5')).toBe(0.5);
    expect(type('0')).toBe(0);
  });

  it.each(['5,', '5.', ',', '1.234,5', '1e3', '-3', 'abc'])(
    'refuses "%s" and says so once left',
    (bad) => {
      const { type, leave, hint } = show(5);
      expect(type(bad)).toBeUndefined();
      expect(hint()).toBe('');
      leave();
      expect(hint()).toBe('Write the distance as 5 or 7.5.');
      expect(type('6')).toBe(6);
      expect(hint()).toBe('');
    },
  );

  it('keeps its message until the text is readable or empty, and never brings it up while typing', () => {
    const { type, leave, hint } = show();
    type('five');
    leave();
    type('fiv');
    expect(hint()).toBe('Write the distance as 5 or 7.5.');
    type('');
    expect(hint()).toBe('');
    type('7,');
    expect(hint()).toBe('');
    type('7,5');
    leave();
    expect(hint()).toBe('');
  });

  it('shows how to write it in the numbers of the region', () => {
    const { type, leave, hint } = show(undefined, 'DE');
    type('five');
    leave();
    expect(hint()).toBe('Write the distance as 5 or 7,5.');
  });

  it('has no message while it is empty', () => {
    const { type, leave, hint } = show(5);
    expect(type('')).toBeUndefined();
    expect(type(' ')).toBeUndefined();
    leave();
    expect(hint()).toBe('');
  });

  it('opens the keyboard with a decimal key', () => {
    const { input } = show();
    expect([input.type, input.inputMode]).toEqual(['text', 'decimal']);
  });
});
