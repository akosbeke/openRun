import { render, screen } from '@testing-library/react';
import { StatBlock } from './StatBlock';

const valueOf = (label: string) => screen.getByText(label).nextElementSibling;

describe('StatBlock', () => {
  it('keeps the value copy unchanged', () => {
    render(<StatBlock label="Pace" value="no faster than 5:27 /km" />);
    expect(valueOf('Pace')?.textContent).toBe('no faster than 5:27 /km');
  });

  it('sets the numbers apart from the units and the qualifier', () => {
    const { container } = render(<StatBlock label="Time" value="about 1 h 05 min" />);
    const nums = [...container.querySelectorAll('.measure-num')].map((n) => n.textContent);
    const units = [...container.querySelectorAll('.measure-unit')].map((n) => n.textContent);
    expect(nums).toEqual(['1', '05']);
    expect(units).toEqual(['h', 'min']);
    expect(container.querySelector('.stat-prefix')?.textContent?.trim()).toBe('about');
  });

  it('has no qualifier line when the value starts with a number', () => {
    const { container } = render(<StatBlock label="Distance" value="10 km" />);
    expect(container.querySelector('.stat-prefix')).toBeNull();
    expect(valueOf('Distance')?.textContent).toBe('10 km');
  });
});
