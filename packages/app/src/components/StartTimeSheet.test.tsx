import { fireEvent, render, screen } from '@testing-library/react';
import { InvalidRequestError } from '@plansays/engine';
import type { StartTime } from '@plansays/training';
import { describe, expect, it, vi } from 'vitest';
import { StartTimeSheet } from './StartTimeSheet';

const show = (time?: StartTime) => {
  const onSave = vi.fn<(time?: StartTime) => void>();
  const onClose = vi.fn();
  render(
    <StartTimeSheet {...(time !== undefined && { time })} onSave={onSave} onClose={onClose} />,
  );
  return { onSave, onClose };
};

const input = () => screen.getByLabelText('Time') as HTMLInputElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const remove = () => screen.queryByRole('button', { name: 'Remove the time' });

describe('StartTimeSheet', () => {
  it('saves the time picked and closes', () => {
    const { onSave, onClose } = show();
    expect(screen.getByRole('heading', { name: 'Start time' })).toBeTruthy();
    expect(input().type).toBe('time');
    expect(input().value).toBe('');
    type('18:00');
    fireEvent.click(save());
    expect(onSave.mock.calls).toEqual([['18:00']]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('saves no empty time', () => {
    show();
    expect(save().disabled).toBe(true);
    type('18:00');
    expect(save().disabled).toBe(false);
    type('');
    expect(save().disabled).toBe(true);
  });

  it('starts from the time that is set, and removes it', () => {
    const { onSave, onClose } = show('06:30');
    expect(input().value).toBe('06:30');
    fireEvent.click(remove() as HTMLElement);
    expect(onSave.mock.calls).toEqual([[undefined]]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('has nothing to remove without a time', () => {
    show();
    expect(remove()).toBeNull();
  });

  it('saves nothing on Cancel', () => {
    const { onSave, onClose } = show('06:30');
    type('18:00');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays open and says why a time was refused, until another is picked', () => {
    const { onSave, onClose } = show();
    onSave.mockImplementation(() => {
      throw new InvalidRequestError('sessionId', 'is logged', { code: 'start-time-logged' });
    });
    type('18:00');
    fireEvent.click(save());
    expect(screen.getByRole('alert').textContent).toBe(
      "The start time of a logged session can't be changed.",
    );
    expect(onClose).not.toHaveBeenCalled();
    type('19:00');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
