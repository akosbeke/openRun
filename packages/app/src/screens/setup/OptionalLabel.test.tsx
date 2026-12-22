import { render } from '@testing-library/react';
import { OptionalLabel } from './OptionalLabel';

it('sets the note apart from the name of the field, with the space between them', () => {
  const { container } = render(
    <OptionalLabel value={['Name ', { mark: 'optional', text: '(optional)' }]} />,
  );
  expect(container.innerHTML).toBe(
    '<span class="setup-label">Name <span class="setup-optional">(optional)</span></span>',
  );
});
