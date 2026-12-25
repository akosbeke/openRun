import { fireEvent, render, screen, within } from '@testing-library/react';
import * as engine from '@plansays/engine';
import { afterEach, vi } from 'vitest';
import { FIXTURES } from '../lib/planSource';
import { renderInMiles } from '../test/miles';
import { milesPlan } from '../test/plans';
import type { Loaded } from '../lib/planSource';
import { Picker } from './Picker';

const fixture = (id: string) => {
  const f = FIXTURES.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};
const benchmark = fixture('benchmark').request;

const setup = () => {
  const onSelect = vi.fn();
  render(<Picker current={benchmark} onSelect={onSelect} />);
  return onSelect;
};

afterEach(() => vi.restoreAllMocks());

const generate = (text: string) => {
  fireEvent.change(screen.getByLabelText('Custom request'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
};

describe('Picker', () => {
  it('selects a fixture when its row is clicked', () => {
    const onSelect = setup();
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect.mock.calls[0]?.[0].request).toEqual(fixture('marathon315').request);
  });

  it('has a header with the back button it is given', () => {
    const { rerender } = render(<Picker onSelect={vi.fn()} />);
    const title = screen.getByRole('heading', { level: 1, name: 'Developer' });
    const header = within(title.closest('header') ?? document.body);
    expect(header.getByText('Test the plan engine')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<Picker back={<a href="#/settings">Back to Settings</a>} onSelect={vi.fn()} />);
    expect(header.getByRole('link', { name: 'Back to Settings' })).toBeTruthy();
  });

  it('has a row per plan, named by its name and summary', () => {
    setup();
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows).toHaveLength(FIXTURES.length);
    expect(
      screen.getByRole('button', { name: 'Beginner 5K Race · 5K · 21 Feb 2027 · level 1' }),
    ).toBeTruthy();
  });

  it('marks the current fixture', () => {
    setup();
    const row = screen.getByRole('button', { name: /Benchmark 10K .* Current$/ });
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(within(row).getByText('Current').className).toBe('row-value');
    expect(
      screen.getByRole('button', { name: /Beginner 5K/ }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it('marks the current fixture when the plan stores its request in another key order', () => {
    render(<Picker current={engine.generatePlan(benchmark).request} onSelect={vi.fn()} />);
    const row = screen.getByRole('button', { name: /Benchmark 10K/ });
    expect(row.getAttribute('aria-current')).toBe('true');
  });

  it('shows an error and keeps the plan when the JSON is invalid', () => {
    const onSelect = setup();
    generate('{');
    expect(screen.getByText(/^Not valid JSON/)).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows a top-level error without a leading colon', () => {
    const onSelect = setup();
    generate('null');
    expect(screen.getByText('must be an object')).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('accepts a request whose race name looks like HTML', () => {
    const onSelect = setup();
    if (benchmark.kind !== 'race') throw new Error('benchmark is a race');
    const named = { ...benchmark, race: { ...benchmark.race, name: '<b>Fut</b>' } };
    generate(JSON.stringify(named));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an unexpected engine failure instead of swallowing it', () => {
    vi.spyOn(engine, 'generatePlan').mockImplementation(() => {
      throw new TypeError('boom');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onSelect = setup();
    generate(JSON.stringify(benchmark));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Engine error: boom');
    expect(alert.className).toBe('panel notice');
    expect(logged).toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('plans in miles for a miles runner and still marks the current fixture', () => {
    const onSelect = vi.fn();
    renderInMiles(<Picker current={benchmark} onSelect={onSelect} />);
    const row = screen.getByRole('button', { name: /Benchmark 10K/ });
    expect(row.getAttribute('aria-current')).toBe('true');
    fireEvent.click(row);
    const { request, plan } = onSelect.mock.calls[0]?.[0] as Loaded;
    expect(request.unit).toBe('mi');
    expect(plan.request.unit).toBe('mi');
  });

  it('marks the current fixture when the stored plan is in miles', () => {
    render(<Picker current={milesPlan().request} onSelect={vi.fn()} />);
    const row = screen.getByRole('button', { name: /Benchmark 10K/ });
    expect(row.getAttribute('aria-current')).toBe('true');
  });
});
