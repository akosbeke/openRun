import { render } from '@testing-library/react';
import { textFor } from '@plansays/text';
import type { ReactElement } from 'react';
import { TextContext } from '../lib/text';

export const renderInRegion = (region: string, ui: ReactElement) =>
  render(ui, {
    wrapper: ({ children }) => (
      <TextContext.Provider value={textFor('en', region)}>{children}</TextContext.Provider>
    ),
  });
