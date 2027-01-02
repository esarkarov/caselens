import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { CaseExcerpt } from './case-excerpt';

describe('CaseExcerpt', () => {
  it('says that its data is invented', () => {
    render(<CaseExcerpt />);

    expect(screen.getByRole('figure').querySelector('figcaption')).toHaveTextContent(
      'Example with invented data: part of a case view.',
    );
  });

  it('has nothing to use or to focus', async () => {
    const { container } = render(<CaseExcerpt />);

    expect(
      container.querySelectorAll('a, button, input, select, textarea, summary, [tabindex], [role]'),
    ).toHaveLength(0);
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });
});
