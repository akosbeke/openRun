import { render, screen } from '@testing-library/react';
import { textFor } from '@plansays/text';
import { useState } from 'react';
import type { DistanceUnit, IsoDate, Plan } from '@plansays/engine';
import { vi } from 'vitest';
import type { Loaded } from '../lib/planSource';
import { emptyDraft } from '../lib/setup/draft';
import type { SetupDraft } from '../lib/setup/draft';
import type { SetupStep } from '@plansays/text';
import { TextContext } from '../lib/text';
import { UnitContext } from '../lib/unit';
import { SetupFlow } from '../screens/setup/SetupFlow';
import { applyPatch } from '../screens/setup/useSetupDraft';
import type { DraftPatch } from '../screens/setup/useSetupDraft';

// Renders one setup step with a live draft so answers enable Continue as in the app
export function renderStep(
  step: SetupStep,
  initial: Partial<SetupDraft> = {},
  {
    confirmReplace = false,
    fixedStart,
    follows,
    unit = 'km',
    region,
  }: {
    confirmReplace?: boolean;
    fixedStart?: IsoDate;
    follows?: Plan;
    unit?: DistanceUnit;
    region?: string;
  } = {},
) {
  const clear = vi.fn();
  const onCreate = vi.fn<(loaded: Loaded) => boolean>(() => true);
  let current: SetupDraft = { ...emptyDraft('first'), ...initial };
  const Harness = () => {
    const [draft, setDraft] = useState(current);
    current = draft;
    const update = (patch: DraftPatch) => setDraft((d) => applyPatch(d, patch));
    return (
      <SetupFlow
        draft={draft}
        update={update}
        clear={clear}
        step={step}
        confirmReplace={confirmReplace}
        fixedStart={fixedStart}
        follows={follows}
        onCreate={onCreate}
      />
    );
  };
  const text = textFor('en', region);
  const inUnit = (value: DistanceUnit) => (
    <TextContext.Provider value={text}>
      <UnitContext.Provider value={value}>
        <Harness />
      </UnitContext.Provider>
    </TextContext.Provider>
  );
  const { rerender } = render(inUnit(unit));
  const setUnit = (value: DistanceUnit) => rerender(inUnit(value));
  return { clear, onCreate, draft: () => current, setUnit };
}

export const continueButton = () => screen.getByRole('button', { name: 'Continue' });

// The label of a group that repeats the page's title: only for screen readers
export const expectHiddenLabel = (name: string) => {
  const id = screen.getByRole('group', { name }).getAttribute('aria-labelledby') ?? '';
  expect(document.getElementById(id)?.className).toBe('visually-hidden');
};

export const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled;

// For a button that keeps the focus while it is off
export const isOff = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true';
