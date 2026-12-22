import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { PLAN_KEY } from '../lib/planStore';
import { FORMAT_KEY } from '../lib/storedFormat';
import { DRAFT_KEY } from '../lib/setup/storage';
import { ErrorBoundary } from './ErrorBoundary';

function Broken(): never {
  throw new Error('render failed');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ErrorBoundary', () => {
  it('shows a plain sentence instead of a blank page, and leaves the error to the console', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' }).className).toBe(
      'page-title',
    );
    const notice = screen.getByText(
      "openRun can't show this page. Close it and open it again. If that doesn't help, resetting deletes the saved plan on this device.",
    );
    expect(notice.closest('.notice')).toBeTruthy();
    expect(document.body.textContent).not.toContain('render failed');
    // React logs it
    const errors = logged.mock.calls.flat().filter((x) => x instanceof Error);
    expect(errors.map((e) => e.message)).toEqual(['render failed']);
    expect(screen.getByRole('button', { name: 'Reset saved plan' }).className).toBe(
      'button button-primary',
    );
  });

  it('removes the saved plan and the setup draft and reloads when reset', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    localStorage.setItem(PLAN_KEY, '{}');
    localStorage.setItem(FORMAT_KEY, '5');
    localStorage.setItem(DRAFT_KEY, '{}');
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset saved plan' }));
    expect(localStorage.getItem(PLAN_KEY)).toBeNull();
    expect(localStorage.getItem(FORMAT_KEY)).toBe('5');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('still reloads when storage cannot be written', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    vi.stubGlobal('localStorage', {
      removeItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset saved plan' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('renders its children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>fine</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('fine')).toBeTruthy();
  });
});
