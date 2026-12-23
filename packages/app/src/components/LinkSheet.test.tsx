import { textFor } from '@plansays/text';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { InvalidRequestError, logSession, pacedReps, summarize } from '@plansays/engine';
import type { Plan, RunRecord, RunSession, RunSummary } from '@plansays/engine';
import { vi } from 'vitest';
import { findSession } from '../lib/dates';
import runFixture from '../test/fixtures/run.json';
import { fixturePlans } from '../test/plans';
import { LinkSheet } from './LinkSheet';
import type { OnLink } from './LinkSheet';

const text = textFor('en');

const { benchmark } = fixturePlans;
const CRUISE = '2026-11-26-run-1';
const FARTLEK = '2026-11-28-run-1';

const session = (id: string): RunSession => {
  const s = findSession(benchmark, id);
  if (s?.kind !== 'run') throw new Error(`expected run ${id}`);
  return s;
};

const outdoor: RunSummary = { ...summarize(runFixture as RunRecord), id: 'w1', date: '2026-11-26' };
const indoor: RunSummary = { ...outdoor, location: 'indoor', effort: 7 };

const open = (run: RunSummary, onLink: OnLink = vi.fn(), plan: Plan = benchmark) => {
  const onClose = vi.fn();
  render(
    <LinkSheet
      title="Link to a planned run"
      plan={plan}
      rows={[
        { session: session(CRUISE), run, title: 'Cruise', sub: 'Thu 26 Nov', value: '8 km' },
        { session: session(FARTLEK), run, title: 'Fartlek', sub: 'Sat 28 Nov', value: '7 km' },
      ]}
      onLink={onLink}
      onClose={onClose}
    />,
  );
  return { onLink, onClose };
};

const sheet = () => screen.getByRole('dialog', { name: 'Link to a planned run' });
const pick = (name: string) => fireEvent.click(within(sheet()).getByRole('button', { name }));
const speedsSheet = () =>
  screen.getByRole('dialog', { name: text.runName(session(CRUISE).nameId) });
const press = (name: string) =>
  fireEvent.click(within(speedsSheet()).getByRole('button', { name }));

describe('LinkSheet', () => {
  it('lists the rows with their name, day and distance', () => {
    open(outdoor);
    within(sheet()).getByRole('heading', { level: 2, name: 'Link to a planned run' });
    expect(
      within(within(sheet()).getByRole('list'))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cruise Thu 26 Nov 8\u00a0km', 'Fartlek Sat 28 Nov 7\u00a0km']);
  });

  it('links the tapped row and closes', () => {
    const { onLink, onClose } = open(outdoor);
    pick('Fartlek Sat 28 Nov 7\u00a0km');
    expect(onLink).toHaveBeenCalledExactlyOnceWith({ runId: 'w1', sessionId: FARTLEK });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays open and says why when the link is refused', () => {
    const { onClose } = open(outdoor, () => {
      throw new InvalidRequestError('sessionId', 'is skipped or already has a recorded run', {
        code: 'link-session-taken',
      });
    });
    pick('Cruise Thu 26 Nov 8\u00a0km');
    expect(within(sheet()).getByRole('alert').textContent).toBe(
      'This session is skipped or already has a recorded run.',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('for an indoor run and a session with paced reps', () => {
    it('asks for the speeds and links nothing until they are saved', () => {
      const { onLink, onClose } = open(indoor);
      pick('Cruise Thu 26 Nov 8\u00a0km');
      expect(onLink).not.toHaveBeenCalled();
      expect(within(speedsSheet()).queryByRole('group', { name: 'Outcome' })).toBeNull();
      expect(within(speedsSheet()).queryByRole('group', { name: 'Where you ran' })).toBeNull();
      press('Save');
      expect(onLink).toHaveBeenCalledExactlyOnceWith({
        runId: 'w1',
        sessionId: CRUISE,
        treadmill: {
          effort: 7,
          repKph: pacedReps(session(CRUISE), 'km').map((r) => r.plannedKph),
        },
      });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('names the session and the day of the run while it asks for the speeds', () => {
      open({ ...indoor, date: '2026-11-24' });
      pick('Cruise Thu 26 Nov 8\u00a0km');
      within(speedsSheet()).getByRole('heading', {
        level: 2,
        name: text.runName(session(CRUISE).nameId),
      });
      within(speedsSheet()).getByText('Tue 24 Nov');
    });

    it('links nothing when the speeds are cancelled', () => {
      const { onLink, onClose } = open(indoor);
      pick('Cruise Thu 26 Nov 8\u00a0km');
      press('Cancel');
      expect(onLink).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('says why in the speeds sheet when the link is refused', () => {
      const { onClose } = open(indoor, () => {
        throw new InvalidRequestError('run.id', 'is already linked to a session', {
          code: 'link-run-taken',
        });
      });
      pick('Cruise Thu 26 Nov 8\u00a0km');
      press('Save');
      expect(within(speedsSheet()).getByRole('alert').textContent).toBe(
        'This run is already linked to a session.',
      );
      expect(onClose).not.toHaveBeenCalled();
    });

    it('links a session logged by hand at once', () => {
      const cruise = session(CRUISE);
      const plan = logSession(
        benchmark,
        { sessionId: CRUISE, date: cruise.date, status: 'done', where: 'outdoors' },
        '2026-12-11',
      );
      const { onLink } = open(indoor, vi.fn(), plan);
      pick('Cruise Thu 26 Nov 8\u00a0km');
      expect(onLink).toHaveBeenCalledExactlyOnceWith({ runId: 'w1', sessionId: CRUISE });
    });
  });
});
