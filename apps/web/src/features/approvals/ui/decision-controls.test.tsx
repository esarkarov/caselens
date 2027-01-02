import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { DecisionControls } from './decision-controls';

describe('DecisionControls', () => {
  it.each([
    ['Refund 57.00 USD on order ORD-91C0D4', true],
    [null, false],
  ])('with the summary %s can approve: %s', (summary, canBeApproved) => {
    render(
      <DecisionControls
        approvalRequest={createApprovalRequest({ action: { summary } })}
        standing={{ kind: 'open' }}
        decisionInFlight={null}
        onStartDecision={() => undefined}
      />,
    );

    const approveButton = screen.getByRole<HTMLButtonElement>('button', { name: /^Approve/ });
    expect(approveButton.disabled).toBe(!canBeApproved);
  });
});
