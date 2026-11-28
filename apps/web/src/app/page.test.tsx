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

  it('renders values resolved through workspace package exports', () => {
    render(<HomePage />);

    expect(screen.getByText('@caselens/contracts')).toBeInTheDocument();
    expect(screen.getByText('@caselens/renderer')).toBeInTheDocument();
  });
});
