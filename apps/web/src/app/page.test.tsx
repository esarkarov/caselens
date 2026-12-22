import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import HomePage from './page';

describe('HomePage', () => {
  it('identifies the product and its operating principle', () => {
    render(<HomePage />);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Agentic case resolution for support teams',
    );
    expect(
      screen.getByText('The agent proposes. A human approves. The server executes.'),
    ).toBeInTheDocument();
  });

  it('no longer shows the Phase 1 package wiring footer (D-21)', () => {
    render(<HomePage />);

    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(screen.queryByText(/@caselens\//)).not.toBeInTheDocument();
  });
});
