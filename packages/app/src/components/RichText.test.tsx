import { render, screen } from '@testing-library/react';
import type { Rich } from '@plansays/text';
import { RichText } from './RichText';

const value: Rich<'bold' | 'link'> = [
  { mark: 'bold', text: 'No start date' },
  ' fits this race. ',
  { mark: 'link', text: 'Change the race date' },
  '.',
];

describe('RichText', () => {
  it('draws the marked parts in the order of the sentence and adds nothing between them', () => {
    const { container } = render(
      <p>
        <RichText
          value={value}
          marks={{ bold: (t) => <strong>{t}</strong>, link: (t) => <a href="#/setup/race">{t}</a> }}
        />
      </p>,
    );
    expect(container.innerHTML).toBe(
      '<p><strong>No start date</strong> fits this race. <a href="#/setup/race">Change the race date</a>.</p>',
    );
  });

  it('is read as one sentence', () => {
    render(
      <button type="button">
        <RichText value={value} marks={{ bold: (t) => <strong>{t}</strong>, link: (t) => t }} />
      </button>,
    );
    expect(
      screen.getByRole('button', { name: 'No start date fits this race. Change the race date.' }),
    ).toBeTruthy();
  });

  it('shows markup in a text as text', () => {
    const { container } = render(<RichText value={['<b>5</b> runs']} marks={{}} />);
    expect(container.textContent).toBe('<b>5</b> runs');
    expect(container.querySelector('b')).toBeNull();
  });

  it('needs a way to draw every mark', () => {
    // @ts-expect-error: link is missing
    const element = <RichText value={value} marks={{ bold: (t) => <strong>{t}</strong> }} />;
    expect(() => render(element)).toThrow();
  });
});
