import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { UnitContext } from '../lib/unit';

export const renderInMiles = (ui: ReactElement) =>
  render(ui, {
    wrapper: ({ children }) => <UnitContext.Provider value="mi">{children}</UnitContext.Provider>,
  });

// Text and screen-reader labels, sheets included
export const expectNoKm = () => expect(document.body.innerHTML).not.toMatch(/\bkm\b/);
