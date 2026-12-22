import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { textFor } from '@openrun/text';
import { afterEach, vi } from 'vitest';
import { LANGUAGE_KEY } from '../lib/language';
import { PLAN_KEY } from '../lib/planStore';
import { FORMAT_KEY } from '../lib/storedFormat';
import { DRAFT_KEY } from '../lib/setup/storage';
import { TextContext, useText } from '../lib/text';
import { ErrorBoundary } from './ErrorBoundary';

const TEXT = textFor('en');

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

  it.each([
    ['the text of the app', { title: 'Valami elromlott' }, 'Valami elromlott'],
    ['English when the app has no text', undefined, 'Something went wrong'],
  ])('shows %s', (_, error, heading) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const text = error && {
      ...TEXT,
      shell: { ...TEXT.shell, error: { ...TEXT.shell.error, ...error } },
    };
    render(
      <TextContext.Provider value={text as typeof TEXT}>
        <ErrorBoundary>
          <Broken />
        </ErrorBoundary>
      </TextContext.Provider>,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(heading);
    expect(screen.getByRole('button', { name: 'Reset saved plan' })).toBeTruthy();
  });

  it('takes the chosen language when the app has no text', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(LANGUAGE_KEY, 'hu');
    render(
      <TextContext.Provider value={undefined as unknown as typeof TEXT}>
        <ErrorBoundary>
          <Broken />
        </ErrorBoundary>
      </TextContext.Provider>,
    );
    localStorage.removeItem(LANGUAGE_KEY);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      textFor('hu').shell.error.title,
    );
  });

  it('shows its sentence when an entry of the text is what broke', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Week = () => <p>{useText().plan.week.title(3)}</p>;
    const title = (): never => {
      throw new Error('no words for this');
    };
    const { plan } = TEXT;
    render(
      <TextContext.Provider value={{ ...TEXT, plan: { ...plan, week: { ...plan.week, title } } }}>
        <ErrorBoundary>
          <Week />
        </ErrorBoundary>
      </TextContext.Provider>,
    );
    expect(
      screen.getByText(
        "openRun can't show this page. Close it and open it again. If that doesn't help, resetting deletes the saved plan on this device.",
      ),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain('no words for this');
  });

  it('removes the saved plan and the setup draft and reloads when reset', async () => {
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
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(localStorage.getItem(PLAN_KEY)).toBeNull();
    expect(localStorage.getItem(FORMAT_KEY)).toBe('5');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('says so and keeps everything when storage cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const removeItem = vi.fn(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.stubGlobal('localStorage', { removeItem });
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset saved plan' }));
    expect(
      await screen.findByText(
        "Couldn't reset. Nothing was changed. Close openRun and open it again.",
      ),
    ).toBeTruthy();
    // The draft neither
    expect(removeItem).toHaveBeenCalledExactlyOnceWith(PLAN_KEY);
    expect(reload).not.toHaveBeenCalled();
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
