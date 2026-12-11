import { render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it("renders the benchmark plan's first week by default", () => {
    render(<App />);
    expect(screen.getByText(/openRun/)).toBeTruthy();
    expect(screen.getAllByText(/Long run/).length).toBeGreaterThan(0);
  });
});
