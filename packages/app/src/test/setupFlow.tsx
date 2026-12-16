import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { DistanceUnit, IsoDate } from '@openrun/engine';
import { vi } from 'vitest';
import type { Loaded } from '../lib/planSource';
import { emptyDraft } from '../lib/setup/draft';
import type { SetupDraft, SetupStep } from '../lib/setup/draft';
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
    unit = 'km',
    onUnit,
    dataActions,
  }: {
    confirmReplace?: boolean;
    fixedStart?: IsoDate;
    unit?: DistanceUnit;
    onUnit?: (unit: DistanceUnit) => void;
    dataActions?: ReactNode;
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
        onCreate={onCreate}
        onUnit={onUnit}
        dataActions={dataActions}
      />
    );
  };
  const inUnit = (value: DistanceUnit) => (
    <UnitContext.Provider value={value}>
      <Harness />
    </UnitContext.Provider>
  );
  const { rerender } = render(inUnit(unit));
  const setUnit = (value: DistanceUnit) => rerender(inUnit(value));
  return { clear, onCreate, draft: () => current, setUnit };
}

export const continueButton = () => screen.getByRole('button', { name: 'Continue' });

export const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled;
